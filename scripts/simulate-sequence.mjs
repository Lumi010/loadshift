import { readFile, writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { dispatchCsv } from '../src/engine/export.js'
import { PRESETS } from '../src/engine/presets.js'
import { simulateSequence } from '../src/engine/sequence.js'

try {
  const { values, tokens } = parseArgs({
    options: {
      preset: { type: 'string', multiple: true }, file: { type: 'string', multiple: true },
      csv: { type: 'string' }, help: { type: 'boolean' },
    },
    tokens: true,
  })
  if (values.help) {
    console.log('Usage: npm run simulate-sequence -- [--preset evening | --file day.json] ... [--csv results.csv]')
  } else {
    const days = []
    for (const item of tokens) {
      if (item.name === 'file') days.push(JSON.parse(await readFile(item.value, 'utf8')))
      if (item.name === 'preset') {
        const preset = PRESETS.find(candidate => candidate.key === item.value)
        if (!preset) throw new Error(`Unknown preset: ${item.value}`)
        days.push(preset.create())
      }
    }
    const result = simulateSequence(days)
    if (values.csv) await writeFile(values.csv, dispatchCsv(result), { flag: 'wx' })
    console.log(JSON.stringify({
      days: result.days, startingBatteryWh: result.battery.initialWh,
      solarFirst: result.baseline.summary, backupFirst: result.backup.summary,
      rollingDayAhead: result.rolling.summary, fullHorizon: result.optimized.summary,
      actionsEvaluated: { rollingDayAhead: result.rolling.evaluated, fullHorizon: result.evaluated },
    }, null, 2))
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
