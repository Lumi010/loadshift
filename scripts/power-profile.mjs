import { writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { hourlySolarToSlots, POWER_PARAMETER, readPowerDay, utcBoundsForPakistanDay } from '../src/engine/irradiance.js'
import { PRESETS } from '../src/engine/presets.js'
import { profileCsv } from '../src/engine/profile-csv.js'

try {
  const { values } = parseArgs({
    options: {
      date: { type: 'string', default: '2025-06-12' },
      lat: { type: 'string', default: '24.86' },
      lon: { type: 'string', default: '67.01' },
      watts: { type: 'string', default: '2000' },
      performance: { type: 'string', default: '78' },
      out: { type: 'string' },
      raw: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  })
  if (values.help) {
    console.log('Usage: npm run power-profile -- [--date YYYY-MM-DD] [--lat 24.86 --lon 67.01] [--watts 2000 --performance 78] [--raw] [--out path]')
  } else {
    const query = queryFor(values)
    const response = await fetch(query, { signal: AbortSignal.timeout(20000) })
    if (!response.ok) throw new Error(`NASA POWER returned HTTP ${response.status}.`)
    const hourly = readPowerDay(await response.json(), values.date)
    const arrayWatts = Number(values.watts)
    const performancePercent = Number(values.performance)
    const solar = hourlySolarToSlots(hourly, { arrayWatts, performancePercent })
    const result = values.raw
      ? JSON.stringify({
        localDate: values.date, latitude: Number(values.lat), longitude: Number(values.lon),
        source: query.href, parameter: POWER_PARAMETER, hourlyWhM2: hourly,
      }, null, 2) + '\n'
      : profileCsv(PRESETS[0].create().slots.map((slot, index) => ({ ...slot, solarWh: solar[index] })))
    if (values.out) await writeFile(values.out, result, { flag: 'wx' })
    else process.stdout.write(result)
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}

function queryFor(values) {
  const lat = coordinate(values.lat, 90)
  const lon = coordinate(values.lon, 180)
  const { apiStart, apiEnd } = utcBoundsForPakistanDay(values.date)
  const uri = new URL('https://power.larc.nasa.gov/api/temporal/hourly/point')
  uri.search = new URLSearchParams({
    parameters: POWER_PARAMETER, community: 'RE', latitude: String(lat), longitude: String(lon),
    start: apiStart, end: apiEnd, format: 'JSON', 'time-standard': 'UTC',
  }).toString()
  return uri
}

function coordinate(raw, limit) {
  if (!/^-?\d+(?:\.\d+)?$/.test(raw) || Math.abs(Number(raw)) > limit) throw new Error(`Invalid coordinate: ${raw}`)
  return Number(raw)
}
