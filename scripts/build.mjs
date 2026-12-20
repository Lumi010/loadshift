import { createHash } from 'node:crypto'
import { cp, lstat, mkdtemp, open, readFile, readdir, realpath, rename, rm, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { ENTRY, MANIFEST, ROOT, SITE_DIRECTORIES } from './site-paths.mjs'

const root = await realpath(ROOT)
const dist = path.join(root, 'dist')
const lockFile = path.join(root, '.loadshift-build.lock')
const markerName = '.loadshift-build'
const markerData = 'LoadShift build\n'
const lock = await open(lockFile, 'wx').catch(error => {
  if (error.code === 'EEXIST') throw new Error('Another build holds the LoadShift output lock.')
  throw error
})
let staging
let backup

try {
  await lock.writeFile(String(process.pid))
  const previous = await lstat(dist).catch(error => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (previous) {
    const marker = previous.isDirectory() && !previous.isSymbolicLink()
      ? await readFile(path.join(dist, markerName), 'utf8').catch(() => '')
      : ''
    if (marker !== markerData || await realpath(dist) !== dist) {
      throw new Error('The dist folder is not a LoadShift build. Move it before running npm run build.')
    }
  }

  staging = await mkdtemp(path.join(root, '.loadshift-stage-'))
  await compile(staging)

  if (previous) {
    backup = await mkdtemp(path.join(root, '.loadshift-backup-'))
    await rename(dist, path.join(backup, 'dist'))
  }

  try {
    await rename(staging, dist)
    staging = undefined
  } catch (error) {
    if (backup) {
      try { await rename(path.join(backup, 'dist'), dist) }
      catch (restoreError) {
        const preserved = path.join(backup, 'dist')
        backup = undefined
        throw new Error(`Publish failed. Previous build preserved at ${preserved}.`, { cause: restoreError })
      }
    }
    throw error
  }

  console.log(`Static site generated at ${dist}`)
} finally {
  try {
    if (staging) await removeTemporary(staging, '.loadshift-stage-')
    if (backup) await removeTemporary(backup, '.loadshift-backup-')
  } finally {
    await lock.close()
    await unlink(lockFile)
  }
}

async function compile(folder) {
  await writeFile(path.join(folder, markerName), markerData)
  for (const file of [MANIFEST, ...SITE_DIRECTORIES]) {
    await cp(path.join(root, file), path.join(folder, file), { recursive: true })
  }
  const html = await readFile(path.join(root, ENTRY), 'utf8')
  await writeFile(path.join(folder, ENTRY), html.replace('name="loadshift-offline" content="off"', 'name="loadshift-offline" content="on"'))
  const template = await readFile(path.join(root, 'scripts', 'service-worker.template.js'), 'utf8')
  const files = [ENTRY, MANIFEST, ...await filesIn(folder, SITE_DIRECTORIES)].sort()
  const digest = createHash('sha256').update(template)
  for (const filename of files) digest.update(filename).update(await readFile(path.join(folder, filename)))
  const version = digest.digest('hex').slice(0, 14)
  const source = template.replace('__BUILD_ID__', version)
    .replace('__ASSET_URLS__', JSON.stringify(['./', ...files.map(file => `./${file}`)]))
  await writeFile(path.join(folder, 'service-worker.js'), source)
  await writeFile(path.join(folder, '.nojekyll'), '')
}

async function removeTemporary(folder, prefix) {
  if (await realpath(folder) !== folder || path.dirname(folder) !== root || !path.basename(folder).startsWith(prefix)) {
    throw new Error(`Safety check failed for build directory: ${folder}`)
  }
  await rm(folder, { recursive: true })
}

async function filesIn(folder, directories) {
  const files = []
  for (const directory of directories) {
    const entries = await readdir(path.join(folder, directory), { withFileTypes: true })
    for (const entry of entries) {
      const relative = `${directory}/${entry.name}`
      if (entry.isDirectory()) files.push(...await filesIn(folder, [relative]))
      else if (entry.isFile()) files.push(relative)
    }
  }
  return files
}
