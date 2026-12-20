import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { publicPath, ROOT } from './site-paths.mjs'

const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
}
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
}
const portArgument = process.argv.indexOf('--port')
const port = portArgument < 0 ? 4173 : Number(process.argv[portArgument + 1])
const baseArgument = process.argv.indexOf('--base')
const base = baseArgument < 0 ? '/' : process.argv[baseArgument + 1]
const siteRoot = process.argv.includes('--dist') ? join(ROOT, 'dist') : ROOT
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('--port needs an integer from 1 to 65535.')
if (!base || !/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(base)) throw new Error('--base must end in a slash, for example /loadshift/.')

createServer(async (request, response) => {
  const send = (status, body, type = 'text/plain; charset=utf-8') => {
    response.writeHead(status, { ...headers, 'Content-Type': type })
    response.end(request.method === 'HEAD' ? undefined : body)
  }
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.setHeader('Allow', 'GET, HEAD')
    send(405, 'Method not allowed.')
    return
  }
  let file
  try {
    const url = new URL(request.url, 'http://localhost')
    file = url.pathname.startsWith(base) ? publicPath(`/${url.pathname.slice(base.length)}`, siteRoot) : null
  }
  catch { send(400, 'Invalid path.'); return }
  if (!file) { send(404, 'Not found.'); return }
  try {
    const contents = await readFile(file)
    send(200, contents, types[extname(file).toLowerCase()])
  } catch (error) {
    send(['ENOENT', 'EISDIR'].includes(error.code) ? 404 : 500, 'File unavailable.')
  }
}).listen(port, '127.0.0.1', () => console.log(`LoadShift is running at http://127.0.0.1:${port}${base}`))
