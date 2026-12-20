import { makeBatteryModel, prepareSlot, replacementCost, traceSchedule } from './dispatch.js'
import { MAX_LOAD_WH, outageWindows, parseScenario, SOC_STEP_WH, withOutages } from './scenario.js'
import { backupFirst, planAhead, respondToObservations, solarFirst } from './strategies.js'

export function summarize(trace, model) {
  const totals = {
    essentialWh: 0, flexibleWh: 0, solarWh: 0, gridWh: 0, spillWh: 0,
    essentialUnservedWh: 0, flexibleUnservedWh: 0, lossWh: 0, costMilliPaisa: 0,
    batteryThroughputWh: 0, outageSlots: 0, interruptedOutageSlots: 0, clippedSlots: 0,
  }
  for (const row of trace) {
    for (const key of ['essentialWh', 'flexibleWh', 'solarWh', 'gridWh', 'spillWh',
      'essentialUnservedWh', 'flexibleUnservedWh', 'lossWh', 'costMilliPaisa']) {
      totals[key] += row[key]
    }
    totals.batteryThroughputWh += Math.abs(row.delta * SOC_STEP_WH)
    if (!row.gridAvailable) totals.outageSlots += 1
    if (!row.gridAvailable && row.essentialUnservedWh > 0) totals.interruptedOutageSlots += 1
    if (row.delta !== row.requestedDelta) totals.clippedSlots += 1
  }
  const closingWh = trace.at(-1)?.endWh ?? model.initialWh
  const closingAdjustmentMilliPaisa = replacementCost(model, (closingWh - model.reserveWh) / SOC_STEP_WH)
  return {
    ...totals, closingWh, closingAdjustmentMilliPaisa,
    adjustedCostMilliPaisa: totals.costMilliPaisa + closingAdjustmentMilliPaisa,
    essentialServedWh: totals.essentialWh - totals.essentialUnservedWh,
  }
}

export function simulate(input) {
  const scenario = parseScenario(input)
  const model = makeBatteryModel(scenario.battery)
  const slots = scenario.slots.map(slot => prepareSlot(slot, model))
  return { scenario, ...compareDispatch(slots, model) }
}

export function compareDispatch(slots, model) {
  const greedySteps = solarFirst(slots, model)
  const optimized = planAhead(slots, model)
  const baselineTrace = traceSchedule(slots, model, greedySteps)
  const backupTrace = traceSchedule(slots, model, backupFirst(slots, model))
  const optimizedTrace = traceSchedule(slots, model, optimized.steps)
  return {
    baseline: { trace: baselineTrace, summary: summarize(baselineTrace, model) },
    backup: { trace: backupTrace, summary: summarize(backupTrace, model) },
    optimized: { trace: optimizedTrace, summary: summarize(optimizedTrace, model), steps: optimized.steps },
    evaluated: optimized.evaluated,
  }
}

export function replay(input, steps) {
  const scenario = parseScenario(input)
  if (!Array.isArray(steps) || steps.length !== scenario.slots.length ||
      steps.some(step => !Number.isInteger(step) || Math.abs(step) > 400)) {
    throw new Error('Replay requires one valid battery action per slot.')
  }
  const model = makeBatteryModel(scenario.battery)
  const slots = scenario.slots.map(slot => prepareSlot(slot, model))
  const trace = traceSchedule(slots, model, steps, 'clip')
  return { trace, summary: summarize(trace, model) }
}

/** Evaluate observed conditions using the original battery configuration and starting charge. */
export function createForecastEvaluator({ scenario, optimized }) {
  const model = makeBatteryModel(scenario.battery)
  const forecast = scenario.slots.map(slot => prepareSlot(slot, model))
  const { valueToGo } = planAhead(forecast, model, { retainValues: true })
  return observed => {
    const actual = parseScenario({ ...scenario, slots: observed })
    const slots = actual.slots.map(slot => prepareSlot(slot, model))
    const fixed = traceSchedule(slots, model, optimized.steps, 'clip')
    const adaptive = traceSchedule(slots, model, respondToObservations(slots, model, valueToGo))
    return {
      ...compareDispatch(slots, model),
      fixed: { trace: fixed, summary: summarize(fixed, model) },
      adaptive: { trace: adaptive, summary: summarize(adaptive, model) },
    }
  }
}

export function stressTest(comparison) {
  const { scenario } = comparison
  const evaluate = createForecastEvaluator(comparison)
  const windows = outageWindows(scenario.slots)
  const shifted = slots => {
    if (windows.length === 0 || windows.at(-1).end + 2 > slots.length) return null
    return withOutages(slots, windows.map(({ start, end }) => ({ start: start + 2, end: end + 2 })))
  }
  const variants = [
    { key: 'clouds', label: 'Solar output drops by 35%', modify: slots =>
      slots.map(slot => ({ ...slot, solarWh: Math.round(slot.solarWh * 0.65) })) },
    { key: 'late', label: 'Outages begin 1 hour later', modify: shifted },
    { key: 'demand', label: 'Essential demand rises by 25%', modify: slots =>
      slots.map(slot => ({ ...slot, essentialWh: Math.min(MAX_LOAD_WH, Math.round(slot.essentialWh * 1.25)) })) },
  ]

  return variants.flatMap(({ key, label, modify }) => {
    const slots = modify(scenario.slots)
    if (!slots) return []
    const { fixed, adaptive, optimized } = evaluate(slots)
    return [{ key, label, fixed: fixed.summary, adaptive: adaptive.summary, replanned: optimized.summary }]
  })
}

/** Keep configured percentages when comparing battery sizes. */
export function compareCapacities(input, capacitiesWh) {
  const scenario = parseScenario(input)
  const { battery } = scenario
  const initialRatio = battery.capacityWh ? battery.initialWh / battery.capacityWh : 0.5
  const reserveRatio = battery.capacityWh ? battery.reserveWh / battery.capacityWh : 0
  const snap = energy => Math.round(energy / SOC_STEP_WH) * SOC_STEP_WH
  return capacitiesWh.map(capacityWh => {
    const variant = {
      ...scenario,
      battery: {
        ...battery, capacityWh,
        initialWh: snap(capacityWh * initialRatio), reserveWh: snap(capacityWh * reserveRatio),
      },
    }
    const { baseline, optimized } = simulate(variant)
    return { capacityWh, baseline: baseline.summary, optimized: optimized.summary }
  })
}

export function flexibleTradeOff(input, valuesPaisa = [0, 2500, 5000, 10000, 20000]) {
  const scenario = parseScenario(input)
  if (!Array.isArray(valuesPaisa) || valuesPaisa.length > 10 ||
      valuesPaisa.some(value => !Number.isInteger(value) || value < 0 || value > 100000)) {
    throw new Error('Use up to ten flexible-load values from 0 to 100,000 paisa per kWh.')
  }
  const model = makeBatteryModel(scenario.battery)
  const slots = scenario.slots.map(slot => prepareSlot(slot, model))
  return [...new Set([...valuesPaisa, undefined])].map(flexibleValue => {
    const { steps } = planAhead(slots, model, { flexibleValue })
    const summary = summarize(traceSchedule(slots, model, steps), model)
    return { flexibleValue: flexibleValue ?? null, summary }
  })
}
