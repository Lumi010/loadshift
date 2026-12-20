import { MAX_LOAD_WH, SLOT_COUNT, SLOT_MINUTES, slotLabel } from './scenario.js'

const DAY_MINUTES = SLOT_COUNT * SLOT_MINUTES
export const MAX_APPLIANCES = 24

export function buildApplianceProfile(appliances) {
  if (!Array.isArray(appliances) || appliances.length < 1 || appliances.length > MAX_APPLIANCES) {
    throw new Error(`Add between 1 and ${MAX_APPLIANCES} appliances.`)
  }
  const essential = Array(SLOT_COUNT).fill(0)
  const flexible = Array(SLOT_COUNT).fill(0)
  for (const [index, appliance] of appliances.entries()) {
    const { watts, startMinute, minutes, priority } = appliance ?? {}
    if (!Number.isInteger(watts) || watts < 1 || watts > MAX_LOAD_WH * 2 ||
        !Number.isInteger(startMinute) || startMinute < 0 || startMinute >= DAY_MINUTES ||
        !Number.isInteger(minutes) || minutes < 1 || minutes > DAY_MINUTES ||
        !['essential', 'flexible'].includes(priority)) {
      throw new Error(`Check the watts, start time, run time and priority for appliance ${index + 1}.`)
    }
    addEnergy(priority === 'essential' ? essential : flexible, watts, startMinute, minutes)
  }
  const essentialWh = roundProfile(essential)
  const flexibleWh = roundProfile(flexible)
  return essentialWh.map((value, index) => {
    if (value > MAX_LOAD_WH || flexibleWh[index] > MAX_LOAD_WH) {
      throw new Error(`Appliance demand exceeds ${MAX_LOAD_WH / 1000} kWh in one load category at ${slotLabel(index)}.`)
    }
    return { essentialWh: value, flexibleWh: flexibleWh[index] }
  })
}

function addEnergy(target, watts, start, minutes) {
  let minute = start
  let remaining = minutes
  while (remaining > 0) {
    const slot = Math.floor(minute / SLOT_MINUTES)
    const overlap = Math.min(remaining, SLOT_MINUTES - minute % SLOT_MINUTES)
    target[slot] += watts * overlap
    remaining -= overlap
    minute = (minute + overlap) % DAY_MINUTES
  }
}

// Round accumulated watt-minutes so rounding at interval boundaries preserves the daily total.
function roundProfile(wattMinutes) {
  let cumulative = 0
  let rounded = 0
  return wattMinutes.map(energy => {
    cumulative += energy
    const next = Math.round(cumulative / 60)
    const interval = next - rounded
    rounded = next
    return interval
  })
}
