import test from 'node:test'
import assert from 'node:assert/strict'
import { hourlySolarToSlots, POWER_PARAMETER, readPowerDay, utcBoundsForPakistanDay } from '../src/engine/irradiance.js'

test('Pakistan midnight selects 19:00 UTC of the previous date', () => {
  const window = utcBoundsForPakistanDay('2025-06-12')
  assert.equal(new Date(window.start).toISOString(), '2025-06-11T19:00:00.000Z')
  assert.equal(new Date(window.end).toISOString(), '2025-06-12T18:00:00.000Z')
  assert.equal(window.apiStart, '20250611')
  assert.equal(window.apiEnd, '20250612')
  assert.throws(() => utcBoundsForPakistanDay('2026-02-30'), /actual Pakistan calendar date/)
})

test('POWER conversion verifies units, coverage and fill values and preserves hourly totals', () => {
  const { start } = utcBoundsForPakistanDay('2025-06-12')
  const samples = Object.fromEntries(Array.from({ length: 24 }, (_, index) => [
    new Date(start + index * 3600000).toISOString().slice(0, 13).replace(/[-T]/g, ''),
    index * 25 + 0.5,
  ]))
  const response = {
    header: { time_standard: 'UTC' },
    parameters: { [POWER_PARAMETER]: { units: 'Wh/m^2' } },
    properties: { parameter: { [POWER_PARAMETER]: samples } },
  }
  const hours = readPowerDay(response, '2025-06-12')
  assert.equal(hours.length, 24)
  const arrayWatts = 2000
  const performancePercent = 78
  const slots = hourlySolarToSlots(hours, { arrayWatts, performancePercent })
  assert.equal(slots.length, 48)
  for (let i = 0; i < 24; i += 1) {
    assert.equal(slots[i * 2] + slots[i * 2 + 1], Math.round(hours[i] * 1.56))
    assert.ok(Math.abs(slots[i * 2] - slots[i * 2 + 1]) <= 1)
  }
  samples[Object.keys(samples)[5]] = -999
  assert.throws(() => readPowerDay(response, '2025-06-12'), /missing a valid irradiance/)
  assert.throws(() => readPowerDay({ ...response, header: { time_standard: 'LST' } }, '2025-06-12'), /in UTC/)
})
