import { bounds, replacementCost, slotFlows } from './dispatch.js'
import { SOC_STEP_WH } from './scenario.js'

function solarChargingSteps(slot, model, ceiling) {
  const surplus = Math.max(0, slot.solarWh - slot.demand)
  return Math.min(ceiling, Math.floor(surplus * model.chargeEfficiency / 1000 / SOC_STEP_WH))
}

export function solarFirst(slots, model) {
  let state = model.initialState
  return slots.map(slot => {
    const [low, high] = bounds(slot, model, state)
    const delta = slot.solarWh > slot.demand ? solarChargingSteps(slot, model, high) : low
    state += delta
    return delta
  })
}

/** Preserve charge for outages. When allowed, try to refill to the initial charge as soon as the grid returns. */
export function backupFirst(slots, model) {
  let state = model.initialState
  return slots.map(slot => {
    const [low, high] = bounds(slot, model, state)
    const solarSteps = solarChargingSteps(slot, model, high)
    const refill = slot.gridAvailable && model.allowGridCharge
      ? Math.max(0, Math.min(high, model.initialState - state))
      : 0
    const delta = slot.gridAvailable ? Math.max(solarSteps, refill) : slot.solarWh >= slot.demand ? solarSteps : low
    state += delta
    return delta
  })
}

function isBetter(essential, secondary, tertiary, movement, best) {
  if (essential !== best[0]) return essential < best[0]
  if (secondary !== best[1]) return secondary < best[1]
  if (tertiary !== best[2]) return tertiary < best[2]
  return movement < best[3]
}

function flowTable(slot, model) {
  const origin = slot.maxDischargeSteps
  return Array.from({ length: origin + slot.maxChargeSteps + 1 },
    (_, index) => slotFlows(slot, model, index - origin))
}

function choose(slot, model, state, next, flows, flexibleValue) {
  const [low, high] = bounds(slot, model, state)
  const offset = slot.maxDischargeSteps
  let best = [Infinity, Infinity, Infinity, Infinity]
  let choice = 0
  for (let delta = low; delta <= high; delta += 1) {
    const future = state + delta
    const flow = flows[delta + offset]
    const essential = flow.essentialUnservedWh + next[0][future]
    const secondary = (flexibleValue === undefined ? flow.flexibleUnservedWh :
      flow.costMilliPaisa + flow.flexibleUnservedWh * flexibleValue) + next[1][future]
    const tertiary = (flexibleValue === undefined ? flow.costMilliPaisa : flow.flexibleUnservedWh) + next[2][future]
    const movement = Math.abs(delta) + next[3][future]
    if (isBetter(essential, secondary, tertiary, movement, best)) {
      best = [essential, secondary, tertiary, movement]
      choice = delta
    }
  }
  return { choice, best, evaluated: high - low + 1 }
}

function values(count) {
  // Cost totals exceed the Int32 range for valid scenarios. Float64 still
  // represents every integer exactly at the supported input bounds.
  return [new Int32Array(count), new Float64Array(count), new Float64Array(count), new Int32Array(count)]
}

export function planAhead(slots, model, { retainValues = false, flexibleValue } = {}) {
  const count = model.states
  let next = values(count)
  let current = values(count)
  const costColumn = flexibleValue === undefined ? 2 : 1
  for (let state = 0; state < count; state += 1) next[costColumn][state] = replacementCost(model, state)
  const policy = slots.map(() => new Int16Array(count))
  const valueToGo = retainValues ? new Array(slots.length + 1) : undefined
  if (valueToGo) valueToGo[slots.length] = next
  let evaluated = 0

  for (let i = slots.length - 1; i >= 0; i -= 1) {
    const slot = slots[i]
    const flows = flowTable(slot, model)
    for (let state = 0; state < count; state += 1) {
      const { choice, best, evaluated: countAtState } = choose(slot, model, state, next, flows, flexibleValue)
      evaluated += countAtState
      for (let j = 0; j < best.length; j += 1) current[j][state] = best[j]
      policy[i][state] = choice
    }
    if (valueToGo) {
      valueToGo[i] = current
      next = current
      if (i > 0) current = values(count)
    } else {
      ;[next, current] = [current, next]
    }
  }

  let state = model.initialState
  const steps = policy.map(row => {
    const delta = row[state]
    state += delta
    return delta
  })
  return { steps, evaluated, valueToGo }
}

/**
 * At each decision, use only the current observation and the original forecast
 * for all future slots. The tail values already represent that forecast for
 * every possible next charge level.
 */
export function respondToObservations(observedSlots, model, valueToGo) {
  let state = model.initialState
  return observedSlots.map((slot, index) => {
    const { choice } = choose(slot, model, state, valueToGo[index + 1], flowTable(slot, model))
    state += choice
    return choice
  })
}
