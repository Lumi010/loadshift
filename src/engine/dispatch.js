import { SOC_STEP_WH } from './scenario.js'

/**
 * Positive delta moves energy into the battery. All flows at the AC bus are
 * whole watt-hours. Rounding consumes a fraction of a Wh rather than
 * permitting a schedule to create energy.
 */
export function makeBatteryModel(config) {
  const states = Math.round((config.capacityWh - config.reserveWh) / SOC_STEP_WH) + 1
  const chargeInputs = new Int32Array(states)
  const dischargeOutputs = new Int32Array(states)
  for (let n = 0; n < states; n += 1) {
    chargeInputs[n] = Math.ceil(n * SOC_STEP_WH * 1000 / config.chargeEfficiency)
    dischargeOutputs[n] = Math.floor(n * SOC_STEP_WH * config.dischargeEfficiency / 1000)
  }
  return {
    ...config,
    states,
    initialState: (config.initialWh - config.reserveWh) / SOC_STEP_WH,
    chargeInputs,
    dischargeOutputs,
    chargeSteps: Math.min(states - 1,
      Math.floor(config.chargeLimitW / 2 * config.chargeEfficiency / 1000 / SOC_STEP_WH)),
    dischargeSteps: Math.min(states - 1,
      Math.ceil((config.dischargeLimitW / 2 + 1) * 1000 / config.dischargeEfficiency / SOC_STEP_WH) - 1),
  }
}

export function prepareSlot(slot, model) {
  const demand = slot.essentialWh + slot.flexibleWh
  const surplus = Math.max(0, slot.solarWh - demand)
  const maxChargeSteps = slot.gridAvailable && model.allowGridCharge
    ? model.chargeSteps
    : Math.min(model.chargeSteps, Math.floor(surplus * model.chargeEfficiency / 1000 / SOC_STEP_WH))

  const deficit = Math.max(0, demand - slot.solarWh)
  const maxDischargeSteps = deficit === 0 ? 0 : Math.min(model.dischargeSteps,
    Math.ceil(deficit * 1000 / model.dischargeEfficiency / SOC_STEP_WH))
  return { ...slot, demand, maxChargeSteps, maxDischargeSteps }
}

export function slotFlows(slot, model, delta) {
  const charge = delta > 0 ? model.chargeInputs[delta] : 0
  const discharge = delta < 0 ? model.dischargeOutputs[-delta] : 0
  const balance = slot.solarWh + discharge - charge - slot.demand
  const grid = slot.gridAvailable ? Math.max(0, -balance) : 0
  const availableForLoad = slot.demand + Math.min(0, balance + grid)
  const essentialUnserved = Math.max(0, slot.essentialWh - availableForLoad)
  const flexibleUnserved = slot.demand - availableForLoad - essentialUnserved
  return {
    chargeWh: charge, dischargeWh: discharge, gridWh: grid, essentialUnservedWh: essentialUnserved,
    flexibleUnservedWh: flexibleUnserved, spillWh: Math.max(0, balance),
    lossWh: charge - discharge - delta * SOC_STEP_WH,
    costMilliPaisa: grid * slot.ratePaisa,
  }
}

export function bounds(slot, model, state) {
  return [
    0 - Math.min(slot.maxDischargeSteps, state),
    Math.min(slot.maxChargeSteps, model.states - 1 - state),
  ]
}

export function traceSchedule(slots, model, steps, mode) {
  let state = model.initialState
  const trace = slots.map((slot, index) => {
    const [low, high] = bounds(slot, model, state)
    const requested = steps[index]
    if (mode !== 'clip' && (requested < low || requested > high)) {
      throw new Error(`Infeasible schedule at slot ${index}.`)
    }
    const delta = Math.max(low, Math.min(high, requested))
    const startWh = model.reserveWh + state * SOC_STEP_WH
    state += delta
    return {
      index, gridAvailable: slot.gridAvailable, ratePaisa: slot.ratePaisa,
      essentialWh: slot.essentialWh, flexibleWh: slot.flexibleWh, solarWh: slot.solarWh,
      ...slotFlows(slot, model, delta), startWh, endWh: model.reserveWh + state * SOC_STEP_WH,
      delta, requestedDelta: requested,
    }
  })
  return trace
}

/** Day-end depletion is priced as the grid energy needed to replace it. */
export function replacementCost(model, state) {
  const missing = Math.max(0, model.initialState - state)
  return model.chargeInputs[missing] * model.closingRatePaisa
}
