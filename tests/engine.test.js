import test from 'node:test'
import assert from 'node:assert/strict'
import { compareCapacities, replay, simulate, stressTest } from '../src/engine/analysis.js'
import { makeBatteryModel, prepareSlot, traceSchedule } from '../src/engine/dispatch.js'
import { dispatchCsv } from '../src/engine/export.js'
import { PRESETS } from '../src/engine/presets.js'
import { outageWindows, parseScenario, ScenarioError, SLOT_COUNT, slotLabel, withOutages } from '../src/engine/scenario.js'
import { planAhead, respondToObservations } from '../src/engine/strategies.js'

const base = () => PRESETS[0].create()
const policies = run => [run.baseline, run.backup, run.optimized]

function lexicographic(a, b) {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return 0
}

function objective(summary) {
  return [summary.essentialUnservedWh, summary.flexibleUnservedWh,
    summary.adjustedCostMilliPaisa, summary.batteryThroughputWh]
}

function assertTrace(trace, config) {
  let previous = config.initialWh
  for (const row of trace) {
    assert.equal(row.startWh, previous)
    assert.ok(row.endWh >= config.reserveWh && row.endWh <= config.capacityWh)
    assert.ok(row.chargeWh >= 0 && row.chargeWh * 2 <= config.chargeLimitW)
    assert.ok(row.dischargeWh >= 0 && row.dischargeWh * 2 <= config.dischargeLimitW)
    assert.ok(row.chargeWh === 0 || row.dischargeWh === 0)
    if (!row.gridAvailable) assert.equal(row.gridWh, 0)
    if (!row.gridAvailable || !config.allowGridCharge) {
      assert.ok(row.chargeWh <= Math.max(0, row.solarWh - row.essentialWh - row.flexibleWh))
    }
    const served = row.essentialWh + row.flexibleWh - row.essentialUnservedWh - row.flexibleUnservedWh
    assert.equal(row.solarWh + row.gridWh + row.dischargeWh, served + row.chargeWh + row.spillWh)
    assert.equal(row.chargeWh - row.dischargeWh - (row.endWh - row.startWh), row.lossWh)
    assert.ok(row.lossWh >= 0)
    assert.ok(row.flexibleUnservedWh <= row.flexibleWh)
    assert.ok(row.essentialUnservedWh <= row.essentialWh)
    if (row.essentialUnservedWh > 0) assert.equal(row.flexibleUnservedWh, row.flexibleWh)
    previous = row.endWh
  }
}

test('validates quantization, slot count, rate type and date-free scenario shape', () => {
  assert.deepEqual(parseScenario(base()), base())
  assert.throws(() => parseScenario({ ...base(), version: 2 }), /version 1/)
  const scenario = base()
  scenario.battery.initialWh = 503
  scenario.battery.allowGridCharge = 'true'
  scenario.slots[2].solarWh = Infinity
  assert.throws(() => parseScenario(scenario), error =>
    error instanceof ScenarioError && error.errors.length === 3 &&
    /Initial charge/.test(error.message) && /01:00/.test(error.message))
  assert.throws(() => parseScenario({ ...base(), slots: [] }), /48 half-hour/)
})

test('merges touching or overlapping outage windows, including a window ending at midnight', () => {
  const windows = [{ start: 37, end: 43 }, { start: 41, end: 46 }, { start: 46, end: 48 }, { start: 0, end: 2 }]
  const slots = withOutages(base().slots, windows)
  assert.deepEqual(outageWindows(slots), [{ start: 0, end: 2 }, { start: 37, end: 48 }])
  assert.equal(slotLabel(48), '24:00')
  assert.throws(() => withOutages(slots, [{ start: 44, end: 44 }]), /start before/)
  assert.throws(() => withOutages(slots, [{ start: -1, end: 3 }]), /fit within/)
})

test('default experiment protects essential energy with an observable cost trade-off', () => {
  const run = simulate(base())
  assert.equal(run.baseline.summary.essentialUnservedWh, 920)
  assert.equal(run.optimized.summary.essentialUnservedWh, 0)
  assert.ok(run.optimized.summary.adjustedCostMilliPaisa > run.baseline.summary.adjustedCostMilliPaisa)
  assert.equal(run.optimized.summary.outageSlots, 10)
  assert.equal(run.optimized.trace.length, SLOT_COUNT)
  assert.ok(run.evaluated > 0)
})

test('backup-first keeps charge for an outage and uses it when the grid goes down', () => {
  const scenario = base()
  scenario.slots = scenario.slots.map((slot, i) => ({
    gridAvailable: i !== 1, essentialWh: 100, flexibleWh: 0, solarWh: 0, ratePaisa: 4500,
  }))
  const trace = simulate(scenario).backup.trace
  assert.equal(trace[0].endWh, scenario.battery.initialWh)
  assert.equal(trace[1].essentialUnservedWh, 0)
  assert.ok(trace[1].endWh < trace[0].endWh)
  assert.equal(trace[2].endWh, scenario.battery.initialWh)
})

test('zero battery remains feasible across full outages and zero demand', () => {
  const scenario = base()
  scenario.battery.capacityWh = scenario.battery.initialWh = scenario.battery.reserveWh = 0
  scenario.slots = scenario.slots.map((slot, i) => ({
    gridAvailable: false, essentialWh: i % 2 === 0 ? 100 : 0, solarWh: i < 12 ? 75 : 0,
    flexibleWh: 40, ratePaisa: 25000,
  }))
  const run = simulate(scenario)
  for (const { trace, summary } of policies(run)) {
    assertTrace(trace, scenario.battery)
    assert.equal(summary.closingWh, 0)
    assert.equal(summary.gridWh, 0)
    assert.ok(summary.essentialUnservedWh > 0)
    assert.deepEqual(summary, run.optimized.summary)
  }
})

test('energy, reserve and power invariants hold on all preset and generated cases', () => {
  let state = 941
  const next = max => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state % max
  }
  const examples = PRESETS.map(preset => preset.create())
  for (let i = 0; i < 26; i += 1) {
    const scenario = base()
    const capacitySteps = 10 + next(75)
    const reserveSteps = next(capacitySteps + 1)
    const initialSteps = reserveSteps + next(capacitySteps - reserveSteps + 1)
    scenario.battery = {
      capacityWh: capacitySteps * 50, reserveWh: reserveSteps * 50, initialWh: initialSteps * 50,
      chargeLimitW: next(950) * 2, dischargeLimitW: next(950) * 2,
      chargeEfficiency: 500 + next(501), dischargeEfficiency: 500 + next(501),
      allowGridCharge: next(31) > 12, closingRatePaisa: 1020 + next(2500),
    }
    scenario.slots = scenario.slots.map(() => ({
      essentialWh: next(450), flexibleWh: next(350), solarWh: next(750),
      ratePaisa: 100 + next(6000), gridAvailable: next(31) > 8,
    }))
    examples.push(scenario)
  }
  for (const scenario of examples) {
    const run = simulate(scenario)
    for (const result of policies(run)) assertTrace(result.trace, scenario.battery)
    assert.ok(lexicographic(objective(run.optimized.summary), objective(run.baseline.summary)) <= 0)
    assert.ok(lexicographic(objective(run.optimized.summary), objective(run.backup.summary)) <= 0)
  }
})

function bruteForce(slots, config) {
  const candidates = []
  function walk(index, charge, totals) {
    if (index === slots.length) {
      const replacement = Math.ceil(Math.max(0, config.initialWh - charge) * 1000 / config.chargeEfficiency)
      candidates.push([totals[0], totals[1], totals[2] + replacement * config.closingRatePaisa, totals[3]])
      return
    }
    const slot = slots[index]
    const demand = slot.essentialWh + slot.flexibleWh
    const solarExcess = Math.max(0, slot.solarWh - demand)
    for (let target = config.reserveWh; target <= config.capacityWh; target += 50) {
      const change = target - charge
      const input = change > 0 ? Math.ceil(change * 1000 / config.chargeEfficiency) : 0
      const output = change < 0 ? Math.floor(-change * config.dischargeEfficiency / 1000) : 0
      if (input > config.chargeLimitW / 2 || output > config.dischargeLimitW / 2) continue
      if (input > solarExcess && !(slot.gridAvailable && config.allowGridCharge)) continue
      if (output > 0 && slot.solarWh >= demand) continue
      const ac = slot.solarWh + output - input
      const importWh = slot.gridAvailable ? Math.max(0, demand - ac) : 0
      const missed = Math.max(0, demand - ac - importWh)
      const essentialMissed = Math.max(0, missed - slot.flexibleWh)
      walk(index + 1, target, [
        totals[0] + essentialMissed, totals[1] + missed - essentialMissed,
        totals[2] + importWh * slot.ratePaisa, totals[3] + Math.abs(change),
      ])
    }
  }
  walk(0, config.initialWh, [0, 0, 0, 0])
  return candidates.sort(lexicographic)[0]
}

test('dynamic programming matches an independent exhaustive search on a tiny asymmetric case', () => {
  const config = {
    capacityWh: 250, initialWh: 100, reserveWh: 50,
    chargeLimitW: 260, dischargeLimitW: 250, chargeEfficiency: 840, dischargeEfficiency: 880,
    allowGridCharge: true, closingRatePaisa: 2400,
  }
  const raw = [
    { essentialWh: 52, flexibleWh: 30, solarWh: 16, gridAvailable: true, ratePaisa: 1800 },
    { essentialWh: 81, flexibleWh: 55, solarWh: 23, gridAvailable: false, ratePaisa: 3000 },
    { essentialWh: 65, flexibleWh: 72, solarWh: 31, gridAvailable: false, ratePaisa: 4900 },
    { essentialWh: 15, flexibleWh: 24, solarWh: 79, gridAvailable: true, ratePaisa: 6900 },
  ]
  const model = makeBatteryModel(config)
  const slots = raw.map(slot => prepareSlot(slot, model))
  const { steps } = planAhead(slots, model)
  const trace = traceSchedule(slots, model, steps)
  const expected = bruteForce(raw, config)
  const sums = trace.reduce((result, row) => [
    result[0] + row.essentialUnservedWh, result[1] + row.flexibleUnservedWh,
    result[2] + row.costMilliPaisa, result[3] + Math.abs(row.endWh - row.startWh),
  ], [0, 0, 0, 0])
  sums[2] += Math.ceil(Math.max(0, config.initialWh - trace.at(-1).endWh) * 1000 / config.chargeEfficiency)
    * config.closingRatePaisa
  assert.deepEqual(sums, expected)
})

test('reactive policy reproduces its forecast plan when observations match', () => {
  const scenario = base()
  const model = makeBatteryModel(scenario.battery)
  const slots = scenario.slots.map(slot => prepareSlot(slot, model))
  const { steps, valueToGo } = planAhead(slots, model, { retainValues: true })
  assert.deepEqual(respondToObservations(slots, model, valueToGo), steps)
  const differingFutures = slots.map((slot, index) => index > 9
    ? prepareSlot({ ...slot, gridAvailable: false, solarWh: 0 }, model)
    : slot)
  // Identical observations so far cannot expose future changes to the controller.
  assert.deepEqual(respondToObservations(differingFutures, model, valueToGo).slice(0, 10), steps.slice(0, 10))
})

test('fixed schedule clips infeasible actions under a changed forecast', () => {
  const run = simulate(base())
  assert.deepEqual(replay(run.scenario, run.optimized.steps).summary, run.optimized.summary)
  const variant = { ...run.scenario, slots: run.scenario.slots.map(slot =>
    ({ ...slot, solarWh: 0, gridAvailable: false })) }
  const observed = replay(variant, run.optimized.steps)
  assert.ok(observed.summary.clippedSlots > 0)
  assertTrace(observed.trace, variant.battery)
  assert.throws(() => replay(variant, [1]), /one valid battery action/)
})

test('stress reports a feasible oracle and robustly skips a shift that would cross midnight', () => {
  const scenario = base()
  const result = stressTest(simulate(scenario))
  assert.equal(result.length, 3)
  for (const item of result) {
    assert.ok(lexicographic(objective(item.replanned), objective(item.adaptive)) <= 0)
    assert.ok(lexicographic(objective(item.replanned), objective(item.fixed)) <= 0)
  }
  const midnight = { ...scenario, slots: withOutages(scenario.slots, [{ start: 46, end: 48 }]) }
  assert.equal(stressTest(simulate(midnight)).some(item => item.key === 'late'), false)
})

test('CSV exports exactly three 48-slot traces and retains unrounded energy costs', () => {
  const trial = simulate(base())
  const rows = dispatchCsv(trial).trimEnd().split('\r\n')
  assert.equal(rows.length, 1 + 3 * SLOT_COUNT)
  for (const name of ['solar-first', 'backup-first', 'outage-aware']) {
    assert.equal(rows.filter(row => row.startsWith(`${name},`)).length, SLOT_COUNT)
  }
  assert.equal(rows.at(-1).split(',').at(-1),
    (trial.optimized.trace.at(-1).costMilliPaisa / 100000).toFixed(5))
})

test('capacity sweep uses the same scenario and does not mutate the input', () => {
  const scenario = base()
  const reference = structuredClone(scenario)
  const runs = compareCapacities(scenario, [0, 3000, 5500])
  assert.deepEqual(scenario, reference)
  assert.equal(runs[0].optimized.closingWh, 0)
  assert.deepEqual(runs[1].optimized, simulate(reference).optimized.summary)
})
