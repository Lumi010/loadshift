import assert from 'node:assert/strict'
import test from 'node:test'
import { buildApplianceProfile } from '../src/engine/appliances.js'

const appliance = { watts: 60, startMinute: 23 * 60 + 45, minutes: 50, priority: 'essential' }

test('appliance energy follows minute overlap across midnight and remains in its priority series', () => {
  const profile = buildApplianceProfile([
    appliance,
    { watts: 120, startMinute: 0, minutes: 15, priority: 'flexible' },
  ])
  assert.equal(profile.length, 48)
  assert.deepEqual(profile[0], { essentialWh: 30, flexibleWh: 30 })
  assert.deepEqual(profile[1], { essentialWh: 5, flexibleWh: 0 })
  assert.deepEqual(profile[2], { essentialWh: 0, flexibleWh: 0 })
  assert.deepEqual(profile[47], { essentialWh: 15, flexibleWh: 0 })
})

test('cumulative rounding preserves all-day energy for odd wattages and a non-midnight start', () => {
  const profile = buildApplianceProfile([{ ...appliance, watts: 11, minutes: 1440 }])
  assert.equal(profile.reduce((total, slot) => total + slot.essentialWh, 0), 264)
  assert.ok(profile.every(slot => [5, 6].includes(slot.essentialWh)))
})

test('invalid timing, missing entries and overloaded intervals are rejected', () => {
  assert.throws(() => buildApplianceProfile([]), /between 1 and 24/)
  assert.throws(() => buildApplianceProfile([{ ...appliance, minutes: 1441 }]), /appliance 1/)
  const large = { ...appliance, watts: 14000 }
  assert.throws(() => buildApplianceProfile([large, large]), /exceeds 10 kWh.*00:00/)
})
