import { compareDispatch, summarize } from './analysis.js'
import { makeBatteryModel, prepareSlot, traceSchedule } from './dispatch.js'
import { parseScenario, SLOT_COUNT, SOC_STEP_WH } from './scenario.js'
import { planAhead } from './strategies.js'

export function modelOvernightOutage(input, slotsOff) {
  if (!Number.isInteger(slotsOff) || slotsOff < 1 || slotsOff > SLOT_COUNT) {
    throw new Error('The overnight outage must fit within the second day.')
  }
  const today = parseScenario(input)
  const tomorrow = {
    ...today,
    name: 'Next day with midnight outage',
    slots: today.slots.map((slot, index) => index < slotsOff ? { ...slot, gridAvailable: false } : slot),
  }
  return simulateSequence([today, tomorrow])
}

export function simulateSequence(input) {
  if (!Array.isArray(input) || input.length < 2 || input.length > 7) {
    throw new Error('A sequence needs two to seven daily scenarios.')
  }
  const days = input.map(parseScenario)
  const battery = days[0].battery
  if (days.some(day => !sameSystem(day.battery, battery))) {
    throw new Error('Every day must have the same battery settings. Energy carries forward after the first day.')
  }
  const model = makeBatteryModel(battery)
  const dailySlots = days.map(day => day.slots.map(slot => prepareSlot(slot, model)))
  const full = compareDispatch(dailySlots.flat(), model)
  const rolling = rollingDayAhead(dailySlots, model)
  return { days: days.map(day => day.name), battery, ...full, rolling }
}

function sameSystem(candidate, reference) {
  return Object.keys(reference).every(key => key === 'initialWh' || candidate[key] === reference[key])
}

function rollingDayAhead(dailySlots, model) {
  const trace = []
  let initialState = model.initialState
  let evaluated = 0
  for (const [day, slots] of dailySlots.entries()) {
    const dayModel = {
      ...model, initialState, initialWh: model.reserveWh + initialState * SOC_STEP_WH,
    }
    const plan = planAhead(slots, dayModel)
    evaluated += plan.evaluated
    const rows = traceSchedule(slots, dayModel, plan.steps)
    trace.push(...rows.map(row => ({ ...row, index: row.index + day * SLOT_COUNT })))
    initialState = (rows.at(-1).endWh - model.reserveWh) / SOC_STEP_WH
  }
  return { trace, summary: summarize(trace, model), evaluated }
}
