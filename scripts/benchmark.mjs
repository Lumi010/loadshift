import { performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'
import { createForecastEvaluator, simulate } from '../src/engine/analysis.js'
import { SYNTHETIC_PRESETS } from '../src/engine/presets.js'
import { outageWindows, SLOT_COUNT, withOutages } from '../src/engine/scenario.js'

const { values } = parseArgs({ options: {
  seed: { type: 'string', default: '42891' },
  'per-preset': { type: 'string', default: '40' },
  forecast: { type: 'boolean', default: false },
} })
const seed = Number(values.seed)
const perPreset = Number(values['per-preset'])
if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295 ||
    !Number.isInteger(perPreset) || perPreset < 1 || perPreset > 500) {
  throw new Error('Use an unsigned 32-bit --seed and --per-preset between 1 and 500.')
}
let state = seed
function random() {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0
  return state / 4294967296
}

function sample(preset) {
  const scenario = preset.create()
  const solarFactor = 0.35 + random() * 0.7
  const loadFactor = 0.85 + random() * 0.5
  const shift = Math.floor(random() * 5) - 2
  const windows = outageWindows(scenario.slots).map(({ start, end }) => ({
    start: Math.max(0, start + shift), end: Math.min(SLOT_COUNT, end + shift),
  })).filter(window => window.start < window.end)
  const slots = scenario.slots.map(slot => ({
    ...slot,
    solarWh: Math.round(slot.solarWh * solarFactor),
    essentialWh: Math.round(slot.essentialWh * loadFactor),
    flexibleWh: Math.round(slot.flexibleWh * loadFactor),
  }))
  return { ...scenario, slots: withOutages(slots, windows) }
}

function quantile(values, probability) {
  const ordered = [...values].sort((a, b) => a - b)
  return ordered[Math.min(ordered.length - 1, Math.ceil(ordered.length * probability) - 1)]
}

function mean(values) {
  return values.reduce((sum, amount) => sum + amount, 0) / values.length
}

function summarize(runs, key) {
  const rows = runs.map(run => run.result[key].summary)
  const rounded = (value, digits) => Number(value.toFixed(digits))
  return {
    daysWithoutEssentialShortfall: rows.filter(row => row.essentialUnservedWh === 0).length,
    meanEssentialShortfallKWh: rounded(mean(rows.map(row => row.essentialUnservedWh)) / 1000, 3),
    p95EssentialShortfallKWh: rounded(quantile(rows.map(row => row.essentialUnservedWh), .95) / 1000, 3),
    meanAdjustedCostPKR: rounded(mean(rows.map(row => row.adjustedCostMilliPaisa)) / 100000, 2),
  }
}

function runBatch(scenarios, forecast) {
  return scenarios.map(scenario => {
    const started = performance.now()
    const result = forecast ? forecast(scenario.slots) : simulate(scenario)
    return { result, milliseconds: performance.now() - started }
  })
}

for (let i = 0; i < 6; i += 1) simulate(SYNTHETIC_PRESETS[i % SYNTHETIC_PRESETS.length].create())
const grouped = SYNTHETIC_PRESETS.map(preset => {
  const forecast = values.forecast ? createForecastEvaluator(simulate(preset.create())) : undefined
  return { preset: preset.key, runs: runBatch(Array.from({ length: perPreset }, () => sample(preset)), forecast) }
})
const all = grouped.flatMap(group => group.runs)

function report(runs) {
  const summary = {
    numberOfDays: runs.length,
    solarFirst: summarize(runs, 'baseline'),
    backupFirst: summarize(runs, 'backup'),
    outageAware: summarize(runs, 'optimized'),
  }
  if (values.forecast) {
    summary.fixedSchedule = summarize(runs, 'fixed')
    summary.reactiveSchedule = summarize(runs, 'adaptive')
  }
  return summary
}

console.log(JSON.stringify({
  seed, perPreset, runtime: { node: process.version, platform: process.platform, arch: process.arch },
  ...(values.forecast ? { forecast: 'Unperturbed preset. Observe modified inputs one interval at a time.' } : {}),
  suite: report(all),
  byPreset: Object.fromEntries(grouped.map(({ preset, runs }) => [preset, report(runs)])),
  p50ComputeMs: Number(quantile(all.map(run => run.milliseconds), .50).toFixed(3)),
  p95ComputeMs: Number(quantile(all.map(run => run.milliseconds), .95).toFixed(3)),
}, null, 2))
