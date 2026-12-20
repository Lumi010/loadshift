import { makeBatteryModel, prepareSlot, traceSchedule } from './dispatch.js'
import { summarize } from './analysis.js'
import { parseScenario, SOC_STEP_WH } from './scenario.js'
import { planAhead } from './strategies.js'

/**
 * With absolute starting energy, reserve and limits held fixed, increasing
 * capacity adds states and never deletes a feasible action sequence. This
 * makes a feasibility search over the capacity lattice monotone.
 */
export function minimumModeledCapacity(input, { maxCapacityWh = 20000, toleratedWh = 0 } = {}) {
  const scenario = parseScenario(input)
  if (!Number.isInteger(maxCapacityWh) || maxCapacityWh > 20000 ||
      maxCapacityWh % SOC_STEP_WH !== 0 || maxCapacityWh < scenario.battery.initialWh) {
    throw new Error('Maximum capacity must be on the battery grid and fit the starting charge.')
  }
  if (!Number.isInteger(toleratedWh) || toleratedWh < 0) throw new Error('The shortfall limit must be a nonnegative Wh integer.')
  let evaluations = 0
  function evaluate(capacityWh) {
    evaluations += 1
    const model = makeBatteryModel({ ...scenario.battery, capacityWh })
    const slots = scenario.slots.map(slot => prepareSlot(slot, model))
    const { steps } = planAhead(slots, model)
    return summarize(traceSchedule(slots, model, steps), model)
  }

  const maximum = evaluate(maxCapacityWh)
  if (maximum.essentialUnservedWh > toleratedWh) {
    return { capacityWh: null, summary: maximum, maxCapacityWh, toleratedWh, evaluations }
  }

  let low = scenario.battery.initialWh / SOC_STEP_WH
  let high = maxCapacityWh / SOC_STEP_WH
  let summary = maximum
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    const candidate = evaluate(mid * SOC_STEP_WH)
    if (candidate.essentialUnservedWh <= toleratedWh) {
      high = mid
      summary = candidate
    } else low = mid + 1
  }
  return { capacityWh: high * SOC_STEP_WH, summary, maxCapacityWh, toleratedWh, evaluations }
}
