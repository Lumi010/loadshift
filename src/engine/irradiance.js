const HOUR = 3600000
export const POWER_PARAMETER = 'ALLSKY_SFC_SW_DWN'
export const PKT_OFFSET_HOURS = 5

export function utcBoundsForPakistanDay(date) {
  const localStart = Date.parse(`${date}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(localStart) ||
      new Date(localStart).toISOString().slice(0, 10) !== date) {
    throw new Error('Use an actual Pakistan calendar date in YYYY-MM-DD format.')
  }
  const start = localStart - PKT_OFFSET_HOURS * HOUR
  const end = start + 23 * HOUR
  const compactDate = instant => new Date(instant).toISOString().slice(0, 10).replaceAll('-', '')
  return { start, end, apiStart: compactDate(start), apiEnd: compactDate(end) }
}

export function readPowerDay(response, date) {
  const { start } = utcBoundsForPakistanDay(date)
  const values = response?.properties?.parameter?.[POWER_PARAMETER]
  const units = response?.parameters?.[POWER_PARAMETER]?.units
  if (response?.header?.time_standard !== 'UTC' || units !== 'Wh/m^2' || !values) {
    throw new Error('Expected hourly NASA POWER irradiance in UTC with units Wh/m².')
  }
  return Array.from({ length: 24 }, (_, hour) => {
    const stamp = new Date(start + hour * HOUR).toISOString().slice(0, 13).replace(/[-T]/g, '')
    const value = values[stamp]
    if (!Number.isFinite(value) || value < 0 || value > 1800) {
      throw new Error(`NASA POWER is missing a valid irradiance value for UTC hour ${stamp}.`)
    }
    return value
  })
}

/**
 * Approximate PV output from horizontal irradiance and a constant performance
 * factor. The two half-hour values add to the modeled integer Wh for the hour.
 */
export function hourlySolarToSlots(irradianceWhM2, { arrayWatts, performancePercent }) {
  if (!Array.isArray(irradianceWhM2) || irradianceWhM2.length !== 24 ||
      irradianceWhM2.some(value => !Number.isFinite(value) || value < 0 || value > 1800)) {
    throw new Error('Supply 24 nonnegative hourly irradiance values in Wh/m².')
  }
  if (!Number.isInteger(arrayWatts) || arrayWatts < 0 || arrayWatts > 15000 ||
      !Number.isInteger(performancePercent) || performancePercent < 1 || performancePercent > 100) {
    throw new Error('Array power must be 0–15,000 W and performance must be 1–100%.')
  }
  return irradianceWhM2.flatMap(energy => {
    const estimated = Math.round(energy * arrayWatts * performancePercent / 100000)
    const firstHalf = Math.floor(estimated / 2)
    return [firstHalf, estimated - firstHalf]
  })
}
