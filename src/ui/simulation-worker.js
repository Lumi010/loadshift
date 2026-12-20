import { compareCapacities, flexibleTradeOff, simulate, stressTest } from '../engine/analysis.js'
import { modelOvernightOutage } from '../engine/sequence.js'
import { minimumModeledCapacity } from '../engine/sizing.js'

self.addEventListener('message', event => {
  const { request, scenario, slotsOff } = event.data
  if (request === 'overnight') {
    try {
      self.postMessage({ type: 'overnight', value: modelOvernightOutage(scenario, slotsOff) })
    } catch (error) {
      self.postMessage({ type: 'error', message: error.message })
    }
    return
  }
  let result
  try {
    result = simulate(scenario)
    self.postMessage({ type: 'result', value: result })
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message })
    return
  }
  try {
    const current = result.scenario.battery.capacityWh
    const capacities = [...new Set([0, current, Math.min(20000, current + 1000), Math.min(20000, current + 2500)])]
      .sort((left, right) => left - right)
    self.postMessage({
      type: 'analysis', value: {
        stress: stressTest(result), sizes: compareCapacities(result.scenario, capacities),
        minimum: minimumModeledCapacity(result.scenario),
        tradeOff: flexibleTradeOff(result.scenario),
      },
    })
  } catch {
    self.postMessage({ type: 'analysis', value: { error: 'The comparison is ready. The what-if analysis could not finish.' } })
  }
})
