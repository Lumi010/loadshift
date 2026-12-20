import { compareCapacities, flexibleTradeOff, simulate, stressTest } from '../engine/analysis.js'
import { minimumModeledCapacity } from '../engine/sizing.js'

self.addEventListener('message', event => {
  let result
  try {
    result = simulate(event.data)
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
