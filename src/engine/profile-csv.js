import { SLOT_COUNT, slotLabel } from './scenario.js'

export const PROFILE_COLUMNS = ['time', 'essential_wh', 'flexible_wh', 'solar_wh', 'rate_pkr_kwh']

function splitLine(line) {
  // Profile fields have fixed numeric/time grammars. Quoting ordinary exporter
  // tokens is accepted, while multiline and embedded-separator cells are rejected.
  return line.split(',').map(cell => {
    const text = cell.trim()
    return text.startsWith('"') && text.endsWith('"') ? text.slice(1, -1).trim() : text
  })
}

function readNumber(text, max, fractional, label) {
  const pattern = fractional ? /^\d{1,3}(?:\.\d{1,2})?$/ : /^\d{1,5}$/
  if (!pattern.test(text) || Number(text) > max) throw new Error(`Invalid ${label}: “${text}”.`)
  return Number(text)
}

export function parseProfileCsv(contents) {
  if (typeof contents !== 'string' || contents.length > 32000) throw new Error('Profile CSV must be under 32 KB.')
  const lines = contents.replace(/^\uFEFF/, '').trim().split(/\r?\n/)
  const columns = splitLine(lines.shift())
  if (columns.length !== PROFILE_COLUMNS.length || new Set(columns).size !== PROFILE_COLUMNS.length ||
      PROFILE_COLUMNS.some(column => !columns.includes(column))) {
    throw new Error(`CSV headers must be ${PROFILE_COLUMNS.join(', ')}.`)
  }
  if (lines.length !== SLOT_COUNT) throw new Error('The CSV needs exactly 48 data rows.')
  const ordered = Array.from({ length: SLOT_COUNT }, (_, i) => slotLabel(i))
  const rows = new Map()
  for (const line of lines) {
    const cells = splitLine(line)
    if (cells.length !== columns.length) throw new Error('Each CSV row must have five comma-separated fields.')
    const read = key => cells[columns.indexOf(key)]
    const time = read('time')
    if (!ordered.includes(time)) throw new Error(`Invalid slot “${time}”. Use 00:00 through 23:30 in half-hour steps.`)
    if (rows.has(time)) throw new Error(`Duplicate slot ${time}.`)
    const essentialWh = readNumber(read('essential_wh'), 10000, false, `essential Wh at ${time}`)
    const flexibleWh = readNumber(read('flexible_wh'), 10000, false, `flexible Wh at ${time}`)
    const solarWh = readNumber(read('solar_wh'), 15000, false, `solar Wh at ${time}`)
    const ratePaisa = Math.round(readNumber(read('rate_pkr_kwh'), 250, true, `rate at ${time}`) * 100)
    rows.set(time, { essentialWh, flexibleWh, solarWh, ratePaisa })
  }
  return ordered.map(time => rows.get(time))
}

export function profileCsv(slots) {
  return [
    PROFILE_COLUMNS.join(','),
    ...slots.map((slot, i) => [
      slotLabel(i), slot.essentialWh, slot.flexibleWh, slot.solarWh, (slot.ratePaisa / 100).toFixed(2),
    ].join(',')),
    '',
  ].join('\r\n')
}
