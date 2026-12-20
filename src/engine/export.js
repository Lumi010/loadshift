import { SLOT_COUNT, slotLabel } from './scenario.js'

const fields = [
  ['slot', row => slotLabel(row.index % SLOT_COUNT)],
  ['grid_available', row => row.gridAvailable ? 'yes' : 'no'],
  ['rate_pkr_kwh', row => (row.ratePaisa / 100).toFixed(2)],
  ['essential_wh', row => row.essentialWh],
  ['flexible_wh', row => row.flexibleWh],
  ['solar_wh', row => row.solarWh],
  ['grid_import_wh', row => row.gridWh],
  ['battery_start_wh', row => row.startWh],
  ['battery_end_wh', row => row.endWh],
  ['battery_charge_bus_wh', row => row.chargeWh],
  ['battery_discharge_bus_wh', row => row.dischargeWh],
  ['battery_conversion_loss_wh', row => row.lossWh],
  ['unserved_essential_wh', row => row.essentialUnservedWh],
  ['unserved_flexible_wh', row => row.flexibleUnservedWh],
  ['spill_wh', row => row.spillWh],
  ['grid_cost_pkr', row => (row.costMilliPaisa / 100000).toFixed(5)],
]

export function dispatchCsv(comparison) {
  const sequence = comparison.rolling !== undefined
  const columns = sequence ? [['day', row => Math.floor(row.index / SLOT_COUNT) + 1], ...fields] : fields
  const header = ['strategy', ...columns.map(([column]) => column)].join(',')
  const strategies = [['solar-first', comparison.baseline], ['backup-first', comparison.backup], ['outage-aware', comparison.optimized]]
  if (sequence) strategies.push(['rolling-day-ahead', comparison.rolling])
  const rows = strategies.flatMap(([name, result]) =>
    result.trace.map(row => [name, ...columns.map(([, get]) => get(row))].join(',')))
  return [header, ...rows, ''].join('\r\n')
}
