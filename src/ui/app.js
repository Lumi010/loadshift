import { dispatchCsv } from '../engine/export.js'
import { PRESETS } from '../engine/presets.js'
import { parseScenario } from '../engine/scenario.js'
import { element, make, openDialog, setError } from './dom.js'
import { download } from './download.js'
import { enableOffline } from './offline.js'
import { installResults } from './results.js'
import { installScenarioForm } from './scenario-form.js'
import { listScenarios, removeScenario, saveScenario } from './storage.js'

const results = installResults()
const exportButton = element('open-export')
const runButton = element('run')
const saveButton = element('save-scenario')
const savedDialog = element('saved-dialog')
const savedList = element('saved-list')
const savedError = element('saved-error')
const savedCount = element('saved-count')
let activeWorker
let latest
let dirty = true
let revision = 0
let savedId
let selectionRevision = 0
let saving = false

function change() {
  dirty = true
  revision += 1
  exportButton.disabled = true
  results.status('Inputs changed · run to update')
}

function selection(id) {
  selectionRevision += 1
  savedId = id
  saveButton.textContent = id ? 'Update saved scenario' : 'Save scenario'
  element('save-copy').hidden = !id
}

function simulate(scenario, options = {}) {
  if (!scenario) return
  if (options.selectionChanged) selection()
  if (activeWorker) activeWorker.terminate()
  change()
  const version = revision
  results.status('Running comparison…')
  runButton.disabled = true
  let worker
  try {
    worker = new Worker(new URL('./simulation-worker.js', import.meta.url), { type: 'module' })
  } catch {
    results.status('The simulator could not start. Open this app through its local server.', 'error')
    runButton.disabled = false
    return
  }
  activeWorker = worker

  function finish() {
    worker.terminate()
    if (activeWorker === worker) {
      activeWorker = undefined
      runButton.disabled = false
    }
  }
  function fail(message) {
    results.status(message, 'error')
    finish()
  }

  worker.addEventListener('error', () => {
    if (activeWorker === worker) fail('The simulator could not finish. Reload to try again.')
  })
  worker.addEventListener('message', event => {
    if (activeWorker !== worker) return
    const { type, value, message } = event.data
    if (type === 'error') {
      fail(message)
      return
    }
    if (type === 'analysis') {
      results.showAnalysis(value)
      finish()
      return
    }
    if (type === 'result') {
      latest = value
      results.display(value)
      dirty = version !== revision
      results.status(dirty ? 'Inputs changed · run to update' : 'Comparison ready')
      exportButton.disabled = dirty
      runButton.disabled = false
    }
  })
  worker.postMessage({ request: 'comparison', scenario })
}

function cloneIntoForm(input, id) {
  const scenario = parseScenario(input)
  selection(id)
  form.load(scenario)
  simulate(scenario)
}

function exportFile(kind) {
  if (!latest || dirty) return
  const stem = latest.scenario.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'loadshift'
  if (kind === 'json') {
    download(`${JSON.stringify(latest.scenario, null, 2)}\n`, 'application/json', `${stem}-scenario.json`)
  } else {
    download(dispatchCsv(latest), 'text/csv;charset=utf-8', `${stem}-dispatch.csv`)
  }
}

async function populateSaved() {
  const entries = await listScenarios()
  savedCount.textContent = entries.length
  savedCount.hidden = entries.length === 0
  savedList.replaceChildren()
  if (entries.length === 0) savedList.append(make('p', 'There are no saved scenarios yet.', 'saved-empty'))
  for (const { id, scenario } of entries) {
    const row = make('div', undefined, 'saved-item')
    const actions = make('div', undefined, 'saved-actions')
    const load = make('button', 'Load', 'button button-outline compact')
    const remove = make('button', 'Remove', 'button button-outline compact')
    load.type = remove.type = 'button'
    load.setAttribute('aria-label', `Load ${scenario.name}`)
    remove.setAttribute('aria-label', `Remove ${scenario.name}`)
    load.addEventListener('click', () => {
      try {
        cloneIntoForm(scenario, id)
        savedDialog.close()
      } catch (error) {
        setError(savedError, error.message)
      }
    })
    remove.addEventListener('click', async () => {
      if (remove.dataset.confirm !== 'yes') {
        remove.dataset.confirm = 'yes'
        remove.textContent = 'Confirm removal'
        remove.setAttribute('aria-label', `Confirm removal of ${scenario.name}`)
        return
      }
      try {
        await removeScenario(id)
        if (savedId === id) selection()
        await populateSaved()
        savedDialog.querySelector('.dialog-close').focus()
      } catch {
        setError(savedError, 'Could not remove this scenario from browser storage.')
      }
    })
    actions.append(load, remove)
    row.append(make('span', scenario.name), actions)
    savedList.append(row)
  }
}

async function save(input, asCopy = false) {
  if (saving) return
  saving = true
  const savedSelection = selectionRevision
  const saveCopy = element('save-copy')
  saveButton.disabled = saveCopy.disabled = true
  try {
    const id = await saveScenario(input, asCopy ? undefined : savedId)
    if (savedSelection === selectionRevision) selection(id)
    form.setError('')
    await populateSaved()
    results.status(dirty ? 'Scenario saved · run to update' : 'Scenario saved')
  } catch (error) {
    form.setError(error.message || 'Could not save to browser storage.')
  } finally {
    saving = false
    saveButton.disabled = saveCopy.disabled = false
  }
}

const form = installScenarioForm({
  onChange: change,
  onRun: simulate,
  onSave: save,
  async onImport(file, errorNode) {
    try {
      if (file.size > 256000) throw new Error('Choose a scenario JSON file under 256 KB.')
      let input
      try { input = JSON.parse(await file.text()) }
      catch { throw new Error('This file does not contain valid JSON.') }
      cloneIntoForm(input)
    } catch (error) {
      setError(errorNode, error.message)
    }
  },
})
element('save-copy').addEventListener('click', () => {
  const input = form.value()
  if (input) save(input, true)
})

element('nav-planner').addEventListener('click', () => element('main').scrollIntoView({ block: 'start' }))
element('nav-method').addEventListener('click', () => openDialog(element('method-dialog')))
element('nav-saved').addEventListener('click', async () => {
  savedList.replaceChildren(make('p', 'Loading saved scenarios…', 'saved-empty'))
  setError(savedError)
  openDialog(savedDialog)
  try { await populateSaved() }
  catch {
    savedList.replaceChildren()
    setError(savedError, 'Saved scenarios are unavailable in this browser.')
  }
})
document.querySelectorAll('[data-close]').forEach(button => {
  button.addEventListener('click', () => element(button.dataset.close).close())
})
exportButton.addEventListener('click', () => openDialog(element('export-dialog')))
element('export-json').addEventListener('click', () => exportFile('json'))
element('export-csv').addEventListener('click', () => exportFile('csv'))

const presetKey = new URLSearchParams(location.search).get('preset')
const initialPreset = PRESETS.find(preset => preset.key === presetKey) ?? PRESETS[0]
form.load(initialPreset.create(), initialPreset.key)
simulate(form.value())
populateSaved().catch(() => {})
enableOffline()
