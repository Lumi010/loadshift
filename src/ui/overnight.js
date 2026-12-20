import { dispatchCsv } from '../engine/export.js'
import { SLOT_COUNT } from '../engine/scenario.js'
import { element, kwh, pkr } from './dom.js'
import { download } from './download.js'
import { drawOvernight } from './plots.js'

export function installOvernight(renderTable) {
  const settings = element('overnight-settings')
  const duration = element('overnight-length')
  const output = element('overnight-output')
  const chart = element('overnight-chart')
  const hint = element('analysis-hint')
  const table = element('analysis-table')
  let scenario
  let job
  let completed

  function cancel() {
    if (!job) return
    job.worker.terminate()
    job = undefined
  }

  function draw() {
    if (!output.hidden && completed?.value) drawOvernight(chart, completed.value)
  }

  function render(result) {
    output.hidden = !result.value
    if (result.error) {
      hint.textContent = result.error
      table.replaceChildren()
      return
    }
    hint.textContent = 'Day 2 repeats the latest run’s demand, solar, prices and outages, with an added outage from midnight. Both plans carry charge across days.'
    const { rolling, optimized } = result.value
    const metrics = [
      ['Battery at midnight', strategy => kwh(strategy.trace[SLOT_COUNT].startWh)],
      ['Essential energy unserved', strategy => kwh(strategy.summary.essentialUnservedWh)],
      ['Flexible energy unserved', strategy => kwh(strategy.summary.flexibleUnservedWh)],
      ['Adjusted grid cost', strategy => pkr(strategy.summary.adjustedCostMilliPaisa)],
    ]
    renderTable(table, ['Two-day comparison', 'Day-ahead only', 'Two-day forecast'],
      metrics.map(([label, format]) => [label, format(rolling), format(optimized)]))
    draw()
  }

  function run() {
    if (!scenario) return
    settings.hidden = false
    const slotsOff = Number(duration.value)
    if (completed?.scenario === scenario && completed.slotsOff === slotsOff) {
      render(completed)
      return
    }
    if (job?.scenario === scenario && job.slotsOff === slotsOff) return
    cancel()
    completed = undefined
    output.hidden = true
    table.replaceChildren()
    hint.textContent = 'Comparing two days…'

    const source = scenario
    let worker
    function finish(result) {
      if (worker && job?.worker !== worker) return
      cancel()
      completed = { scenario: source, slotsOff, ...result }
      render(completed)
    }
    try {
      worker = new Worker(new URL('./simulation-worker.js', import.meta.url), { type: 'module' })
      job = { scenario: source, slotsOff, worker }
      worker.addEventListener('message', ({ data }) => {
        finish(data.type === 'overnight' ? { value: data.value } : { error: data.message })
      }, { once: true })
      worker.addEventListener('error', () => finish({ error: 'Could not finish the overnight comparison. Run the comparison again to retry.' }), { once: true })
      worker.postMessage({ request: 'overnight', scenario: source, slotsOff })
    } catch {
      finish({ error: 'Could not start the overnight comparison. Run the comparison again to retry.' })
    }
  }

  duration.addEventListener('change', run)
  element('overnight-export').addEventListener('click', () => {
    if (completed?.value) download(dispatchCsv(completed.value), 'text/csv;charset=utf-8', 'loadshift-two-day-dispatch.csv')
  })
  new ResizeObserver(draw).observe(chart)

  return {
    show(nextScenario) {
      scenario = nextScenario
      run()
    },
    hide() {
      settings.hidden = true
      output.hidden = true
      cancel()
      scenario = undefined
    },
  }
}
