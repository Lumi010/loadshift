import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('../', import.meta.url))
export const ENTRY = 'index.html'
export const MANIFEST = 'manifest.webmanifest'
export const SITE_DIRECTORIES = ['src', 'web']

export function publicPath(raw, siteRoot = ROOT) {
  const input = new URL(raw, 'http://localhost')
  const filename = decodeURIComponent(input.pathname).replace(/^\/+/, '') || ENTRY
  if ([ENTRY, MANIFEST].includes(filename) ||
      (filename === 'service-worker.js' && siteRoot !== ROOT)) return path.join(siteRoot, filename)
  if (!/^(?:src|web)\/[a-z0-9_/.-]+\.(?:css|js|txt|png|webp|ico)$/i.test(filename)) return null
  if (filename.split('/').some(part => !part || part === '.' || part === '..' || part.startsWith('.'))) return null
  return path.join(siteRoot, filename)
}
