import { readFile, writeFile } from 'node:fs/promises'
import { simulate, stressTest } from '../src/engine/analysis.js'
import { dispatchCsv } from '../src/engine/export.js'
import { PRESETS } from '../src/engine/presets.js'

const args = process.argv.slice(2)
const usage = 'Usage: npm run simulate -- [--preset evening|cloudy|shop|karachi | --file scenario.json] [--csv results.csv] [--stress]'
try {
  if (args.includes('--help')) {
    console.log(usage)
  } else {
    const options = parseArgs(args)
    const scenario = options.file ? JSON.parse(await readFile(options.file, 'utf8'))
      : PRESETS.find(item => item.key === (options.preset ?? 'evening'))?.create()
    if (!scenario) throw new Error(`Unknown preset: ${options.preset}`)
    const result = simulate(scenario)
    if (options.csv) await writeFile(options.csv, dispatchCsv(result), { flag: 'wx' })
    console.log(JSON.stringify({
      scenario: result.scenario.name, evaluated: result.evaluated,
      solarFirst: result.baseline.summary, backupFirst: result.backup.summary, outageAware: result.optimized.summary,
      ...(options.stress ? { stress: stressTest(result) } : {}),
    }, null, 2))
  }
} catch (error) {
  console.error(error.message)
  console.error(usage)
  process.exitCode = 1
}

function parseArgs(raw) {
  const options = {}
  for (let i = 0; i < raw.length; i += 1) {
    const arg = raw[i]
    if (arg === '--stress') options.stress = true
    else if (['--preset', '--file', '--csv'].includes(arg) && raw[i + 1] && !raw[i + 1].startsWith('--')) {
      const key = arg.slice(2)
      if (key in options) throw new Error(`Duplicate option: ${arg}`)
      options[key] = raw[++i]
    } else {
      throw new Error(`Unknown or incomplete option: ${arg}`)
    }
  }
  if (options.file && options.preset) throw new Error('Choose either a preset or a file.')
  return options
}
