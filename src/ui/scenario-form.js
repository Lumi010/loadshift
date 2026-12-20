import { PRESETS } from '../engine/presets.js'
import { parseOutageText } from '../engine/outage-import.js'
import { parseProfileCsv, profileCsv } from '../engine/profile-csv.js'
import { MAX_LOAD_WH, outageWindows, parseScenario, SLOT_COUNT, slotLabel, withOutages } from '../engine/scenario.js'
import { installApplianceForm } from './appliance-form.js'
import { duration, element, make, openDialog, setError } from './dom.js'
import { download } from './download.js'

const BATTERY_FIELDS = [
  ['capacity', 'capacityWh', 1000],
  ['initial', 'initialWh', 1000],
  ['reserve', 'reserveWh', 1000],
  ['charge-limit', 'chargeLimitW', 1],
  ['discharge-limit', 'dischargeLimitW', 1],
  ['charge-eff', 'chargeEfficiency', 10],
  ['discharge-eff', 'dischargeEfficiency', 10],
  ['closing-rate', 'closingRatePaisa', 100],
]
const PROFILE_FIELDS = [
  ['essentialWh', 'Essential energy in Wh', MAX_LOAD_WH, 1],
  ['flexibleWh', 'Flexible energy in Wh', MAX_LOAD_WH, 1],
  ['solarWh', 'Solar energy in Wh', 15000, 1],
  ['ratePaisa', 'Energy rate in PKR per kWh', 25000, 100],
]

function populateTimes(select, start, end, selected) {
  const options = document.createDocumentFragment()
  for (let i = start; i <= end; i += 1) {
    options.append(new Option(slotLabel(i), String(i), false, i === selected))
  }
  select.replaceChildren(options)
}

export function installScenarioForm({ onChange, onRun, onSave, onImport }) {
  const form = element('scenario-form')
  const options = element('preset')
  const editor = element('outage-editor')
  const error = element('form-error')
  const fields = BATTERY_FIELDS.map(([id, key, unit]) => ({ input: element(id), key, unit }))
  const demand = element('demand-scale')
  const solar = element('solar-scale')
  const gridCharge = element('grid-charge')
  const name = element('scenario-name')
  const profileDialog = element('profile-dialog')
  const profileBody = element('profile-body')
  const profileError = element('profile-error')
  const profileStatus = element('profile-status')
  const addOutage = element('add-outage')
  const outageDialog = element('outage-dialog')
  const outageText = element('outage-input')
  const outageError = element('outage-import-error')
  const outagePreview = element('outage-import-preview')
  const applyOutages = element('apply-outage-import')
  let profile = []
  let resetValue
  let activeKey = ''
  const applianceForm = installApplianceForm(loadProfile => {
    profile = profile.map((slot, index) => ({ ...slot, ...loadProfile[index] }))
    demand.value = 100
    markChanged()
  })

  for (const preset of PRESETS) options.append(new Option(preset.label, preset.key))

  function readWindows() {
    return [...editor.querySelectorAll('.outage-row')].map(row => ({
      start: Number(row.querySelector('.outage-start').value),
      end: Number(row.querySelector('.outage-end').value),
    }))
  }

  function showBadge() {
    try {
      const count = withOutages(profile, readWindows()).filter(slot => !slot.gridAvailable).length
      element('outage-badge').textContent = duration(count)
    } catch {
      element('outage-badge').textContent = 'Check times'
    }
    addOutage.disabled = editor.childElementCount >= 24
  }

  function markChanged() {
    setError(error)
    showBadge()
    onChange()
  }

  function describeWindows() {
    ;[...editor.children].forEach((row, index) => {
      row.querySelector('.outage-start').setAttribute('aria-label', `Outage ${index + 1} start`)
      row.querySelector('.outage-end').setAttribute('aria-label', `Outage ${index + 1} end`)
      row.querySelector('.remove-outage').setAttribute('aria-label', `Remove outage ${index + 1}`)
    })
  }

  function addWindow({ start, end }) {
    const row = element('outage-template').content.firstElementChild.cloneNode(true)
    populateTimes(row.querySelector('.outage-start'), 0, SLOT_COUNT - 1, start)
    populateTimes(row.querySelector('.outage-end'), 1, SLOT_COUNT, end)
    row.querySelector('.remove-outage').addEventListener('click', () => {
      row.remove()
      describeWindows()
      markChanged()
      addOutage.focus()
    })
    editor.append(row)
    describeWindows()
    return row
  }

  function load(scenario, key = '') {
    resetValue = parseScenario(scenario)
    activeKey = key
    profile = resetValue.slots
    applianceForm.reset()
    options.querySelector('[value="custom"]')?.remove()
    if (!key) options.append(new Option('Loaded scenario', 'custom'))
    options.value = key || 'custom'
    const preset = PRESETS.find(item => item.key === key)
    const description = element('preset-description')
    description.textContent = preset?.description ?? 'Profile loaded from this browser or a file.'
    if (preset?.source) {
      const source = make('a', ' NASA source')
      source.href = preset.source
      source.target = '_blank'
      source.rel = 'noopener noreferrer'
      description.append(source)
    }
    name.value = resetValue.name
    gridCharge.checked = resetValue.battery.allowGridCharge
    for (const { input, key: field, unit } of fields) input.value = resetValue.battery[field] / unit
    demand.value = 100
    solar.value = 100
    editor.replaceChildren()
    for (const window of outageWindows(profile)) addWindow(window)
    setError(error)
    showBadge()
  }

  function value() {
    if (!form.checkValidity()) {
      const invalid = form.querySelector(':invalid')
      if (invalid instanceof HTMLInputElement || invalid instanceof HTMLSelectElement) {
        const details = invalid.closest('details')
        if (details) details.open = true
      }
      form.reportValidity()
      return null
    }

    const battery = { allowGridCharge: gridCharge.checked }
    for (const { input, key, unit } of fields) battery[key] = Math.round(input.valueAsNumber * unit)
    const loadScale = demand.valueAsNumber / 100
    const solarScale = solar.valueAsNumber / 100
    try {
      const slots = profile.map(slot => ({
        ...slot,
        essentialWh: Math.round(slot.essentialWh * loadScale),
        flexibleWh: Math.round(slot.flexibleWh * loadScale),
        solarWh: Math.round(slot.solarWh * solarScale),
      }))
      return parseScenario({ version: 1, name: name.value, battery, slots: withOutages(slots, readWindows()) })
    } catch (failure) {
      setError(error, failure.message)
      return null
    }
  }

  form.noValidate = true
  form.addEventListener('submit', event => {
    event.preventDefault()
    const scenario = value()
    if (scenario) onRun(scenario)
  })
  form.addEventListener('input', event => {
    if (event.target !== options && event.target !== element('import-scenario')) markChanged()
  })
  options.addEventListener('change', () => {
    const preset = PRESETS.find(item => item.key === options.value)
    if (!preset) {
      options.value = activeKey || 'custom'
      return
    }
    load(preset.create(), preset.key)
    onRun(value(), { selectionChanged: true })
  })
  element('reset-scenario').addEventListener('click', () => {
    load(resetValue, activeKey)
    onRun(value())
  })
  addOutage.addEventListener('click', () => {
    let covered
    try { covered = withOutages(profile, readWindows()) }
    catch (issue) { setError(error, issue.message); return }
    const preferred = covered.findIndex((slot, index) => index >= 12 && slot.gridAvailable)
    const first = covered.findIndex(slot => slot.gridAvailable)
    const start = preferred >= 0 ? preferred : first
    if (start < 0) {
      setError(error, 'The current outage windows already cover the full day.')
      return
    }
    const row = addWindow({ start, end: start + 1 })
    markChanged()
    row.querySelector('.outage-start').focus()
  })
  function updateOutagePreview() {
    setError(outageError)
    outagePreview.textContent = ''
    applyOutages.disabled = true
    if (!outageText.value.trim()) return null
    try {
      const parsed = parseOutageText(outageText.value)
      const windows = parsed.windows.map(window => `${slotLabel(window.start)}–${slotLabel(window.end)}`).join(', ')
      outagePreview.textContent = `Entered: ${parsed.actualMinutes} min. Modeled: ${parsed.modeledMinutes} min (${windows}).`
      applyOutages.disabled = false
      return parsed
    } catch (issue) {
      setError(outageError, issue.message)
      return null
    }
  }
  element('paste-outages').addEventListener('click', () => {
    outageText.value = ''
    updateOutagePreview()
    openDialog(outageDialog)
  })
  outageText.addEventListener('input', updateOutagePreview)
  element('outage-form').addEventListener('submit', event => {
    event.preventDefault()
    const parsed = updateOutagePreview()
    if (!parsed) return
    editor.replaceChildren()
    for (const window of parsed.windows) addWindow(window)
    outageDialog.close()
    markChanged()
  })
  element('save-scenario').addEventListener('click', () => {
    const scenario = value()
    if (scenario) onSave(scenario)
  })
  element('import-scenario').addEventListener('change', event => {
    const file = event.target.files[0]
    if (file) onImport(file, error)
    event.target.value = ''
  })

  function renderProfileRows(slots) {
    const rows = document.createDocumentFragment()
    slots.forEach((slot, index) => {
      const label = slotLabel(index)
      const row = make('tr')
      const time = make('th', label)
      time.scope = 'row'
      row.append(time)
      for (const [key, caption, limit, divisor] of PROFILE_FIELDS) {
        const cell = make('td')
        const input = make('input')
        input.type = 'number'
        input.min = 0
        input.max = limit / divisor
        input.step = 1 / divisor
        input.value = slot[key] / divisor
        input.required = true
        input.setAttribute('aria-label', `${label} ${caption}`)
        cell.append(input)
        row.append(cell)
      }
      rows.append(row)
    })
    profileBody.replaceChildren(rows)
  }

  function readProfileRows() {
    return [...profileBody.rows].map((row, index) => {
      const slot = { ...profile[index] }
      const inputs = row.querySelectorAll('input')
      PROFILE_FIELDS.forEach(([key, , , divisor], column) => {
        slot[key] = Math.round(inputs[column].valueAsNumber * divisor)
      })
      return slot
    })
  }

  element('edit-profile').addEventListener('click', () => {
    setError(profileError)
    profileStatus.textContent = ''
    renderProfileRows(profile)
    openDialog(profileDialog)
  })
  element('import-profile').addEventListener('change', async event => {
    const file = event.target.files[0]
    event.target.value = ''
    setError(profileError)
    profileStatus.textContent = ''
    if (!file) return
    try {
      if (file.size > 32000) throw new Error('Profile CSV must be under 32 KB.')
      renderProfileRows(parseProfileCsv(await file.text()))
      profileStatus.textContent = '48 intervals loaded. Apply the profile to use them.'
    } catch (issue) {
      setError(profileError, issue.message)
    }
  })
  element('export-profile').addEventListener('click', () => {
    if (!element('profile-form').reportValidity()) return
    download(profileCsv(readProfileRows()), 'text/csv;charset=utf-8', 'loadshift-profile.csv')
  })
  element('profile-form').addEventListener('submit', event => {
    event.preventDefault()
    profile = readProfileRows()
    profileDialog.close()
    markChanged()
  })
  return { load, value, setError: message => setError(error, message) }
}
