import { buildApplianceProfile, MAX_APPLIANCES } from '../engine/appliances.js'
import { element, kwh, openDialog, setError } from './dom.js'

const examples = [
  { name: 'Wi-Fi router', watts: '12', start: '00:00', hours: '24', priority: 'essential' },
  { name: 'Room fan', watts: '55', start: '18:00', hours: '5', priority: 'essential' },
  { name: 'Laptop', watts: '50', start: '19:00', hours: '3', priority: 'flexible' },
]

export function installApplianceForm(apply) {
  const form = element('appliance-form')
  const dialog = element('appliance-dialog')
  const list = element('appliance-list')
  const error = element('appliance-error')
  const preview = element('appliance-preview')
  const newButton = element('add-appliance')
  const exampleButton = element('example-appliances')
  const commit = element('apply-appliances')

  function describe() {
    for (const [index, row] of [...list.children].entries()) {
      row.querySelector('legend').textContent = `Appliance ${index + 1}`
      row.querySelector('.remove-appliance').setAttribute('aria-label', `Remove appliance ${index + 1}`)
    }
    newButton.disabled = list.childElementCount >= MAX_APPLIANCES
    exampleButton.disabled = list.childElementCount > 0
  }

  function add(values = {}) {
    const row = element('appliance-template').content.firstElementChild.cloneNode(true)
    for (const input of row.querySelectorAll('[data-field]')) {
      if (values[input.dataset.field] !== undefined) input.value = values[input.dataset.field]
    }
    row.querySelector('.remove-appliance').addEventListener('click', () => {
      row.remove()
      describe()
      refresh()
      newButton.focus()
    })
    list.append(row)
    return row
  }

  function refresh() {
    commit.disabled = true
    setError(error)
    preview.textContent = ''
    if (!list.childElementCount) {
      preview.textContent = 'Add an appliance or load the example list.'
      return null
    }
    if (!form.checkValidity()) return null
    try {
      const appliances = [...list.children].map(row => {
        const value = field => row.querySelector(`[data-field="${field}"]`).value
        const [hour, minute] = value('start').split(':').map(Number)
        return {
          watts: Number(value('watts')), startMinute: hour * 60 + minute,
          minutes: Math.round(Number(value('hours')) * 60), priority: value('priority'),
        }
      })
      const profile = buildApplianceProfile(appliances)
      const essential = profile.reduce((total, slot) => total + slot.essentialWh, 0)
      const flexible = profile.reduce((total, slot) => total + slot.flexibleWh, 0)
      preview.textContent = `Daily demand: ${kwh(essential)} essential · ${kwh(flexible)} flexible.`
      commit.disabled = false
      return profile
    } catch (issue) {
      setError(error, issue.message)
      return null
    }
  }

  element('build-load').addEventListener('click', () => {
    refresh()
    openDialog(dialog)
  })
  newButton.addEventListener('click', () => {
    const row = add()
    describe()
    refresh()
    row.querySelector('[data-field="name"]').focus()
  })
  exampleButton.addEventListener('click', () => {
    for (const example of examples) add(example)
    describe()
    refresh()
  })
  form.addEventListener('input', refresh)
  form.addEventListener('submit', event => {
    event.preventDefault()
    const profile = refresh()
    if (!profile) return
    apply(profile)
    dialog.close()
  })

  return {
    reset() {
      list.replaceChildren()
      describe()
      refresh()
    },
  }
}
