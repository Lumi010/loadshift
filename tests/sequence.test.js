import test from 'node:test'
import assert from 'node:assert/strict'
import { dispatchCsv } from '../src/engine/export.js'
import { PRESETS } from '../src/engine/presets.js'
import { modelOvernightOutage, simulateSequence } from '../src/engine/sequence.js'

test('full-horizon optimization can prepare for the next day without resetting charge', () => {
  const first = PRESETS[0].create()
  first.battery = {
    capacityWh: 500, reserveWh: 0, initialWh: 0, chargeLimitW: 500, dischargeLimitW: 500,
    chargeEfficiency: 1000, dischargeEfficiency: 1000, allowGridCharge: true, closingRatePaisa: 0,
  }
  first.slots = first.slots.map(() => ({
    essentialWh: 0, flexibleWh: 0, solarWh: 0, gridAvailable: true, ratePaisa: 3800,
  }))
  const second = structuredClone(first)
  second.name = 'Tomorrow'
  second.battery.initialWh = 500 // The sequence must ignore a subsequent day's initial value.
  second.slots.slice(0, 3).forEach(slot => {
    slot.gridAvailable = false
    slot.essentialWh = 100
  })
  const sequence = simulateSequence([first, second])
  assert.equal(sequence.optimized.summary.essentialUnservedWh, 0)
  assert.equal(sequence.rolling.summary.essentialUnservedWh, 300)
  assert.equal(sequence.rolling.trace[48].startWh, 0)
  assert.equal(sequence.optimized.trace[47].endWh, sequence.optimized.trace[48].startWh)
  assert.equal(sequence.optimized.trace[48].startWh, 300)
  assert.equal(sequence.optimized.summary.gridWh, 300)
})

test('sequence CSV includes day indices and rolls the clock over at midnight', () => {
  const sequence = simulateSequence([PRESETS[0].create(), PRESETS.at(-1).create()])
  const rows = dispatchCsv(sequence).trimEnd().split('\r\n')
  assert.equal(rows.length, 1 + 4 * 96)
  assert.ok(rows[0].startsWith('strategy,day,slot,'))
  assert.ok(rows.some(row => row.startsWith('outage-aware,2,00:00,')))
  assert.ok(rows.some(row => row.startsWith('rolling-day-ahead,2,23:30,')))
})

test('sequence rejects mixed hardware configurations and oversized runs', () => {
  const home = PRESETS[0].create()
  assert.throws(() => simulateSequence([home, PRESETS[2].create()]), /same battery settings/)
  assert.throws(() => simulateSequence(Array(8).fill(home)), /two to seven/)
})

test('overnight analysis preserves the source and all existing outages on both days', () => {
  const home = PRESETS[0].create()
  const original = structuredClone(home)
  const run = modelOvernightOutage(home, 6)
  assert.deepEqual(home, original)
  assert.equal(run.rolling.summary.essentialUnservedWh, 540)
  assert.equal(run.optimized.summary.essentialUnservedWh, 0)
  assert.deepEqual(run.optimized.trace.slice(0, 48).map(row => row.gridAvailable), home.slots.map(slot => slot.gridAvailable))
  assert.deepEqual(run.optimized.trace.slice(48, 54).map(row => row.gridAvailable), Array(6).fill(false))
  assert.deepEqual(run.optimized.trace.slice(54).map(row => row.gridAvailable), home.slots.slice(6).map(slot => slot.gridAvailable))
  assert.throws(() => modelOvernightOutage(home, 0), /fit within the second day/)
})
