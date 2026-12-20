import { SLOT_COUNT, SLOT_MINUTES, outageWindows } from './scenario.js'

const TIME_TOKEN = '(\\d{1,2}:\\d{2}|\\d{3,4})'
const WINDOW = new RegExp(`^${TIME_TOKEN}\\s*[-–—~]\\s*${TIME_TOKEN}$`)

function readTime(token, allowMidnightEnd) {
  const compact = token.replace(':', '')
  const hour = Number(compact.slice(0, -2))
  const minute = Number(compact.slice(-2))
  if (hour === 24 && minute === 0 && allowMidnightEnd) return 1440
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`Invalid time “${token}”. Use a 24-hour time such as 18:30.`)
  }
  return hour * 60 + minute
}

export function parseOutageText(text) {
  if (typeof text !== 'string' || text.length > 4096) throw new Error('Paste outage windows under 4 KB.')
  const parts = text.split(/[\n,;]+/).map(part => part.trim()).filter(Boolean)
  if (!parts.length) throw new Error('Enter at least one time range.')
  if (parts.length > 64) throw new Error('Paste at most 64 outage windows.')
  const minutes = new Uint8Array(1440)

  for (const part of parts) {
    const match = WINDOW.exec(part)
    if (!match) throw new Error(`Invalid range “${part}”. Use 18:30–20:00 or 1830~2000.`)
    const start = readTime(match[1], false)
    const end = readTime(match[2], true)
    if (start === end) throw new Error(`“${part}” has the same start and end.`)
    if (end > start) minutes.fill(1, start, end)
    else {
      minutes.fill(1, start)
      minutes.fill(1, 0, end)
    }
  }

  const slots = Array.from({ length: SLOT_COUNT }, (_, index) => ({
    gridAvailable: !minutes.subarray(index * SLOT_MINUTES, (index + 1) * SLOT_MINUTES).includes(1),
  }))
  const windows = outageWindows(slots)
  const actualMinutes = minutes.reduce((sum, minute) => sum + minute, 0)
  const modeledMinutes = windows.reduce((sum, window) => sum + (window.end - window.start) * SLOT_MINUTES, 0)
  return { windows, actualMinutes, modeledMinutes }
}
