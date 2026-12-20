import test from 'node:test'
import assert from 'node:assert/strict'
import { flexibleTradeOff, simulate } from '../src/engine/analysis.js'
import { parseOutageText } from '../src/engine/outage-import.js'
import { PRESETS } from '../src/engine/presets.js'
import { parseProfileCsv, profileCsv } from '../src/engine/profile-csv.js'
import { minimumModeledCapacity } from '../src/engine/sizing.js'

test('outage import unions overlaps and correctly rounds midnight crossings outward', () => {
  const parsed = parseOutageText('1035~1205\n11:45–13:00, 23:55-00:20')
  assert.deepEqual(parsed.windows, [{ start: 0, end: 1 }, { start: 21, end: 26 }, { start: 47, end: 48 }])
  assert.equal(parsed.actualMinutes, 170)
  assert.equal(parsed.modeledMinutes, 210)
  assert.throws(() => parseOutageText('00:00–00:00'), /same start and end/)
  assert.throws(() => parseOutageText('24:00-01:00'), /Invalid time/)
  assert.throws(() => parseOutageText('1230~1263'), /Invalid time/)
  assert.throws(() => parseOutageText('noon through five'), /Invalid range/)
  assert.deepEqual(parseOutageText('00:00–24:00').windows, [{ start: 0, end: 48 }])
})

test('profile CSV round-trips units including a quoted BOM-prefixed reorder', () => {
  const scenario = PRESETS[0].create()
  const expected = scenario.slots.map(({ gridAvailable, ...row }) => row)
  const csv = profileCsv(scenario.slots)
  assert.deepEqual(parseProfileCsv(csv), expected)
  const reversed = csv.trim().split('\r\n').map(line =>
    line.split(',').reverse().map(cell => `"${cell}"`).join(',')).join('\n')
  assert.deepEqual(parseProfileCsv(`\uFEFF${reversed}`), expected)
})

test('profile parser rejects duplicate, missing, out-of-bounds and formula-like cells', () => {
  const csv = profileCsv(PRESETS[0].create().slots)
  assert.throws(() => parseProfileCsv(csv.replace('00:30,', '00:00,')), /Duplicate slot/)
  assert.throws(() => parseProfileCsv(csv.replace(/12:00,[^\r]+\r\n/, '')), /48 data rows/)
  assert.throws(() => parseProfileCsv(csv.replace('solar_wh', 'power_w')), /headers/)
  assert.throws(() => parseProfileCsv(csv.replace(/00:00,[^,]+,/, '00:00,=2+3,')), /essential Wh/)
  assert.throws(() => parseProfileCsv(csv.replace(/00:00,[^,]+,/, '00:00,10001,')), /essential Wh/)
})

test('sizing search finds the first successful capacity and retains fixed start and reserve', () => {
  const scenario = PRESETS[0].create()
  const result = minimumModeledCapacity(scenario)
  assert.equal(result.capacityWh, 1800)
  assert.equal(result.summary.essentialUnservedWh, 0)
  assert.ok(result.evaluations < 15)
  const lower = simulate({ ...scenario, battery: { ...scenario.battery, capacityWh: 1750 } })
  assert.ok(lower.optimized.summary.essentialUnservedWh > 0)
})

test('sizing flags an unreachable target when discharge power is the bottleneck', () => {
  const scenario = PRESETS[0].create()
  scenario.battery.dischargeLimitW = 0
  const max = minimumModeledCapacity(scenario)
  assert.equal(max.capacityWh, null)
  assert.ok(max.summary.essentialUnservedWh > 0)
  assert.equal(max.evaluations, 1)
  assert.throws(() => minimumModeledCapacity(scenario, { maxCapacityWh: 1000 }), /starting charge/)
})

test('flexible energy valuation retains the essential optimum and exposes the modeled cost trade-off', () => {
  const scenario = PRESETS[0].create()
  const rows = flexibleTradeOff(scenario, [0, 2500, 5000, 10000, 20000])
  for (const row of rows) assert.equal(row.summary.essentialUnservedWh, 0)
  for (let index = 1; index < rows.length; index += 1) {
    const previous = rows[index - 1].summary
    const current = rows[index].summary
    assert.ok(current.flexibleUnservedWh <= previous.flexibleUnservedWh)
    assert.ok(current.adjustedCostMilliPaisa >= previous.adjustedCostMilliPaisa)
  }
  assert.ok(rows[0].summary.adjustedCostMilliPaisa < rows.at(-1).summary.adjustedCostMilliPaisa)
  assert.deepEqual(rows.at(-1).summary, simulate(scenario).optimized.summary)
  assert.throws(() => flexibleTradeOff(scenario, [-1]), /flexible-load values/)
})
