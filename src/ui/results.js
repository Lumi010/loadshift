import { SLOT_COUNT, slotLabel } from '../engine/scenario.js'
import { duration, element, kwh, make, percent, pkr, wh } from './dom.js'
import { installOvernight } from './overnight.js'
import { drawBattery, drawEnergy, slotAtPointer } from './plots.js'

function setTable(table, headings, rows) {
  const head = make('thead')
  const heading = make('tr')
  for (const title of headings) {
    const cell = make('th', title)
    cell.scope = 'col'
    heading.append(cell)
  }
  head.append(heading)
  table.replaceChildren(head, body(rows))
}

function body(rows) {
  const output = make('tbody')
  for (const [title, ...values] of rows) {
    const row = make('tr')
    const label = make('th', title)
    label.scope = 'row'
    row.append(label, ...values.map(value => make('td', value)))
    output.append(row)
  }
  return output
}

function metric(title, value, note, featured = false) {
  const card = make('article', undefined, `panel metric${featured ? ' featured' : ''}`)
  card.append(make('h3', title, 'metric-label'), make('p', value, 'metric-value'), make('p', note, 'metric-foot'))
  return card
}

export function installResults() {
  const resultPanel = element('results')
  const name = element('result-name')
  const status = element('result-status')
  const strategyButtons = [element('strategy-optimized'), element('strategy-baseline'), element('strategy-backup')]
  const viewButtons = [...document.querySelectorAll('[aria-label="Analysis type"] button')]
  const overnight = installOvernight(setTable)
  const energy = element('energy-chart')
  const battery = element('battery-chart')
  const slider = element('slot-slider')
  const details = element('slot-details')
  const tracePanel = element('trace-panel')
  let run
  let analysis
  let mode = 'optimized'
  let analysisMode = 'stress'
  let frameId = 0
  let selected = 37
  let scale = 0

  function statusMessage(message, state = '') {
    status.textContent = message
    status.dataset.state = state
  }

  function compare() {
    const a = run.baseline.summary
    const b = run.optimized.summary
    const c = run.backup.summary
    element('metrics').replaceChildren(
      metric('Essential energy served', percent(b.essentialServedWh, b.essentialWh),
        `Outage-aware · ${percent(a.essentialServedWh, a.essentialWh)} solar-first`, true),
      metric('Adjusted grid cost', pkr(b.adjustedCostMilliPaisa), `Outage-aware · ${pkr(a.adjustedCostMilliPaisa)} solar-first`),
      metric('Planned grid downtime', duration(b.outageSlots),
        b.interruptedOutageSlots === 0 ? 'No essential shortfall in the planned schedule' :
          `${b.interruptedOutageSlots} slots with essential shortfall`),
    )
    const rows = [
      ['Essential energy unserved', 'essentialUnservedWh', kwh],
      ['Flexible energy unserved', 'flexibleUnservedWh', kwh],
      ['Grid energy imported', 'gridWh', kwh],
      ['Grid energy cost', 'costMilliPaisa', pkr],
      ['Closing charge adjustment', 'closingAdjustmentMilliPaisa', pkr],
      ['Adjusted grid cost', 'adjustedCostMilliPaisa', pkr],
      ['Battery charge at midnight', 'closingWh', kwh],
      ['Unused energy', 'spillWh', kwh],
      ['Battery conversion losses', 'lossWh', kwh],
    ].map(([label, key, format]) => [label, ...[a, c, b].map(summary => format(summary[key]))])
    const target = element('comparison-body')
    const rowsElement = body(rows)
    target.replaceChildren(...rowsElement.children)
  }

  function chart() {
    if (!run || frameId) return
    frameId = requestAnimationFrame(() => {
      frameId = 0
      const { trace } = run[mode]
      drawEnergy(energy, trace, selected, scale)
      drawBattery(battery, trace, selected, run.scenario.battery)
    })
  }

  function slot(index) {
    if (!run) return
    selected = index
    slider.value = index
    const row = run[mode].trace[index]
    const interval = `${slotLabel(index)}–${slotLabel(index + 1)}`
    const action = row.chargeWh > 0 ? `Charge ${wh(row.chargeWh)}`
      : row.dischargeWh > 0 ? `Discharge ${wh(row.dischargeWh)}` : 'Battery idle'
    slider.setAttribute('aria-valuetext', `${interval}, grid ${row.gridAvailable ? 'on' : 'off'}, battery ${kwh(row.endWh)}, essential shortfall ${wh(row.essentialUnservedWh)}`)
    details.replaceChildren(
      make('strong', interval), make('span', row.gridAvailable ? 'Grid on' : 'Grid off'),
      make('span', `Load ${wh(row.essentialWh + row.flexibleWh)}`),
      make('span', `Solar ${wh(row.solarWh)}`),
      make('span', `Grid ${wh(row.gridWh)}`),
      make('span', `Battery ${kwh(row.endWh)}`),
      make('span', action),
      make('span', `Essential shortfall ${wh(row.essentialUnservedWh)}`),
    )
    chart()
  }

  function trace() {
    if (!tracePanel.open || !run) return
    setTable(element('trace-table'), ['Time (PKT)', 'Grid', 'Load', 'Solar', 'Import', 'Battery end', 'Unserved essential'],
      run[mode].trace.map(row => [
        slotLabel(row.index), row.gridAvailable ? 'On' : 'Off',
        wh(row.essentialWh + row.flexibleWh), wh(row.solarWh), wh(row.gridWh), wh(row.endWh), wh(row.essentialUnservedWh),
      ]))
  }

  function showAnalysis() {
    const hint = element('analysis-hint')
    const table = element('analysis-table')
    const sizing = element('sizing-result')
    sizing.hidden = true
    if (analysisMode === 'overnight') {
      overnight.show(run.scenario)
      return
    }
    overnight.hide()
    if (!analysis) {
      hint.textContent = 'Evaluating scenarios…'
      table.replaceChildren()
      return
    }
    if (analysis.error) {
      hint.textContent = analysis.error
      table.replaceChildren()
      return
    }
    if (analysisMode === 'stress') {
      hint.textContent = 'Unserved essential energy under three assumptions about what the controller knows.'
      setTable(table, ['Forecast change', 'Fixed schedule', 'React each slot', 'Perfect foresight'],
        analysis.stress.map(row => [row.label, kwh(row.fixed.essentialUnservedWh),
          kwh(row.adaptive.essentialUnservedWh), kwh(row.replanned.essentialUnservedWh)]))
    } else if (analysisMode === 'sizes') {
      hint.textContent = 'Outage-aware results at each size. Starting-charge and reserve percentages stay fixed.'
      const { capacityWh, maxCapacityWh, summary } = analysis.minimum
      sizing.hidden = false
      sizing.textContent = capacityWh === null
        ? `With the entered starting charge, reserve and power limits, even ${kwh(maxCapacityWh)} leaves ${kwh(summary.essentialUnservedWh)} of essential demand unserved.`
        : `Minimum modeled capacity for zero essential shortfall: ${kwh(capacityWh)}. This search keeps starting charge, reserve and power limits fixed.`
      setTable(table, ['Battery size', 'Essential unserved', 'Adjusted grid cost', 'Grid import'],
        analysis.sizes.map(row => [kwh(row.capacityWh), kwh(row.optimized.essentialUnservedWh),
          pkr(row.optimized.adjustedCostMilliPaisa), kwh(row.optimized.gridWh)]))
    } else {
      hint.textContent = 'Essential energy stays first. Compare grid cost when serving flexible demand is given different values.'
      setTable(table, ['Value of flexible energy', 'Essential unserved', 'Flexible unserved', 'Adjusted grid cost'],
        analysis.tradeOff.map(row => [row.flexibleValue === null ? 'Serve all possible' : `Rs ${row.flexibleValue / 100}/kWh`,
          kwh(row.summary.essentialUnservedWh), kwh(row.summary.flexibleUnservedWh), pkr(row.summary.adjustedCostMilliPaisa)]))
    }
  }

  function strategy(next) {
    mode = next
    for (const button of strategyButtons) button.setAttribute('aria-pressed', String(button.dataset.strategy === next))
    slot(selected)
    trace()
  }

  for (const button of strategyButtons) button.addEventListener('click', () => strategy(button.dataset.strategy))
  for (const button of viewButtons) button.addEventListener('click', () => {
    analysisMode = button.id.slice('analysis-'.length)
    for (const other of viewButtons) other.setAttribute('aria-pressed', String(button === other))
    showAnalysis()
  })
  for (const canvas of [energy, battery]) {
    canvas.addEventListener('pointermove', event => {
      if (event.pointerType === 'mouse' && run) slot(slotAtPointer(canvas, event, SLOT_COUNT))
    })
    canvas.addEventListener('pointerdown', event => {
      if (run) slot(slotAtPointer(canvas, event, SLOT_COUNT))
    })
  }
  slider.addEventListener('input', () => slot(slider.valueAsNumber))
  tracePanel.addEventListener('toggle', trace)
  const resize = new ResizeObserver(chart)
  resize.observe(energy)
  resize.observe(battery)

  return {
    status: statusMessage,
    display(comparison) {
      run = comparison
      analysis = undefined
      name.textContent = run.scenario.name
      const all = [...run.baseline.trace, ...run.backup.trace, ...run.optimized.trace]
      scale = Math.max(...all.map(row => Math.max(row.essentialWh + row.flexibleWh, row.solarWh, row.gridWh)))
      resultPanel.hidden = false
      compare()
      strategy(mode)
      showAnalysis()
    },
    showAnalysis(data) {
      analysis = data
      showAnalysis()
    },
  }
}
