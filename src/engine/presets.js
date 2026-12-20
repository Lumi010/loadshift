import { SLOT_COUNT, withOutages } from './scenario.js'
import { hourlySolarToSlots } from './irradiance.js'
import { KARACHI_SOLAR_SAMPLE } from './karachi-solar.js'

function demand(index, morning, evening, overnight) {
  const hour = index / 2
  if (hour < 6) return overnight
  if (hour < 9) return morning
  if (hour < 17) return Math.round(morning * 0.8)
  if (hour < 23) return evening
  return overnight
}

function sun(index, peakWh) {
  const hour = index / 2 + 0.25
  if (hour < 6 || hour >= 18) return 0
  return Math.round(Math.sin((hour - 6) * Math.PI / 12) ** 1.4 * peakWh)
}

function create({ name, battery, windows, peakSolar, load, flexible, gridRate = 3800, peakRate = 5400 }) {
  const slots = Array.from({ length: SLOT_COUNT }, (_, index) => ({
    essentialWh: demand(index, ...load),
    flexibleWh: demand(index, ...flexible),
    solarWh: sun(index, peakSolar),
    ratePaisa: index >= 36 && index < 44 ? peakRate : gridRate,
    gridAvailable: true,
  }))
  return { version: 1, name, battery, slots: withOutages(slots, windows) }
}

const home = {
  capacityWh: 3000, initialWh: 1500, reserveWh: 300,
  chargeLimitW: 1800, dischargeLimitW: 1600, chargeEfficiency: 930, dischargeEfficiency: 930,
  allowGridCharge: true, closingRatePaisa: 3800,
}

export const SYNTHETIC_PRESETS = [
  {
    key: 'evening',
    label: 'Home · evening cuts',
    description: 'Two outages, rooftop solar and a small battery.',
    create: () => create({
      name: 'Home · evening cuts', battery: { ...home },
      windows: [{ start: 25, end: 29 }, { start: 37, end: 43 }],
      peakSolar: 775, load: [155, 230, 90], flexible: [100, 325, 35],
    }),
  },
  {
    key: 'cloudy',
    label: 'Home · low solar',
    description: 'Less daytime generation and a long evening outage.',
    create: () => create({
      name: 'Home · low solar', battery: { ...home, capacityWh: 2500, initialWh: 1250 },
      windows: [{ start: 20, end: 23 }, { start: 36, end: 44 }],
      peakSolar: 305, load: [175, 250, 95], flexible: [120, 320, 25],
    }),
  },
  {
    key: 'shop',
    label: 'Small shop · daytime cuts',
    description: 'A heavier daytime load and no grid charging.',
    create: () => create({
      name: 'Small shop · daytime cuts', battery: {
        ...home, capacityWh: 5000, initialWh: 2500, reserveWh: 600,
        allowGridCharge: false, chargeLimitW: 3200, dischargeLimitW: 2800,
      },
      windows: [{ start: 18, end: 24 }, { start: 28, end: 32 }],
      peakSolar: 1000, load: [450, 180, 105], flexible: [275, 120, 15],
    }),
  },
]

export const PRESETS = [
  ...SYNTHETIC_PRESETS,
  {
    key: 'karachi',
    label: 'Karachi · historical solar',
    description: 'NASA POWER irradiance, 12 June 2025. Demand, outages and prices are illustrative.',
    source: KARACHI_SOLAR_SAMPLE.source,
    create() {
      const scenario = SYNTHETIC_PRESETS[0].create()
      const solar = hourlySolarToSlots(KARACHI_SOLAR_SAMPLE.hourlyWhM2, { arrayWatts: 2000, performancePercent: 78 })
      return {
        ...scenario,
        name: 'Karachi · historical solar',
        slots: scenario.slots.map((slot, index) => ({ ...slot, solarWh: solar[index] })),
      }
    },
  },
]
