export const SLOT_COUNT = 48
export const SLOT_MINUTES = 30
export const SOC_STEP_WH = 50
export const MAX_LOAD_WH = 10000

export class ScenarioError extends Error {
  constructor(errors) {
    super(errors.join(' '))
    this.name = 'ScenarioError'
    this.errors = errors
  }
}

const integer = (value, low, high) => Number.isInteger(value) && value >= low && value <= high
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export function parseScenario(input) {
  const errors = []
  if (!isObject(input)) throw new ScenarioError(['Expected a scenario object.'])
  const { name, battery, slots } = input
  if (input.version !== 1) errors.push('Expected scenario version 1.')
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
    errors.push('Scenario name must be 1 to 80 characters.')
  }
  if (!isObject(battery)) {
    errors.push('A battery configuration is required.')
  } else {
    const fields = [
      ['capacityWh', 0, 20000, SOC_STEP_WH, 'Battery capacity'],
      ['initialWh', 0, 20000, SOC_STEP_WH, 'Initial charge'],
      ['reserveWh', 0, 20000, SOC_STEP_WH, 'Minimum reserve'],
      ['chargeLimitW', 0, 8000, 2, 'Charge limit'],
      ['dischargeLimitW', 0, 8000, 2, 'Discharge limit'],
      ['chargeEfficiency', 500, 1000, 1, 'Charge efficiency'],
      ['dischargeEfficiency', 500, 1000, 1, 'Discharge efficiency'],
      ['closingRatePaisa', 0, 25000, 1, 'Closing replacement price'],
    ]
    for (const [key, min, max, multiple, label] of fields) {
      const value = battery[key]
      if (!integer(value, min, max) || value % multiple !== 0) {
        errors.push(`${label} must be an integer between ${min} and ${max}${multiple > 1 ? `, in increments of ${multiple}` : ''}.`)
      }
    }
    if (!(battery.reserveWh <= battery.initialWh && battery.initialWh <= battery.capacityWh)) {
      errors.push('Minimum reserve must be no greater than initial charge, which must fit in the battery.')
    }
    if (typeof battery.allowGridCharge !== 'boolean') errors.push('Grid charging must be on or off.')
  }
  if (!Array.isArray(slots) || slots.length !== SLOT_COUNT) {
    errors.push('A scenario must contain 48 half-hour slots.')
  } else {
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i]
      if (!isObject(slot) ||
          !integer(slot.essentialWh, 0, MAX_LOAD_WH) ||
          !integer(slot.flexibleWh, 0, MAX_LOAD_WH) ||
          !integer(slot.solarWh, 0, 15000) ||
          !integer(slot.ratePaisa, 0, 25000) ||
          typeof slot.gridAvailable !== 'boolean') {
        errors.push(`Invalid slot at ${slotLabel(i)}. Check energy, rate and grid availability.`)
      }
    }
  }
  if (errors.length) throw new ScenarioError(errors)
  return {
    version: 1,
    name: name.trim(),
    battery: {
      capacityWh: battery.capacityWh, initialWh: battery.initialWh, reserveWh: battery.reserveWh,
      chargeLimitW: battery.chargeLimitW, dischargeLimitW: battery.dischargeLimitW,
      chargeEfficiency: battery.chargeEfficiency, dischargeEfficiency: battery.dischargeEfficiency,
      allowGridCharge: battery.allowGridCharge, closingRatePaisa: battery.closingRatePaisa,
    },
    slots: slots.map(({ essentialWh, flexibleWh, solarWh, gridAvailable, ratePaisa }) => ({
      essentialWh, flexibleWh, solarWh, gridAvailable, ratePaisa,
    })),
  }
}

export function slotLabel(index) {
  const minutes = index * SLOT_MINUTES
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

export function outageWindows(slots) {
  const windows = []
  for (let i = 0; i < slots.length; i += 1) {
    if (slots[i].gridAvailable) continue
    const last = windows.at(-1)
    if (last?.end === i) last.end += 1
    else windows.push({ start: i, end: i + 1 })
  }
  return windows
}

export function withOutages(slots, windows) {
  if (!Array.isArray(windows) || windows.some(window => !isObject(window) ||
      !integer(window.start, 0, SLOT_COUNT - 1) ||
      !integer(window.end, 1, SLOT_COUNT) || window.end <= window.start)) {
    throw new ScenarioError(['Outage windows must start before they end and fit within the day.'])
  }
  return slots.map((slot, i) => ({
    ...slot,
    gridAvailable: !windows.some(window => window.start <= i && i < window.end),
  }))
}
