import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { ROOT, publicPath } from '../scripts/site-paths.mjs'

test('server accepts only allowed static assets', () => {
  assert.equal(publicPath('/'), path.join(ROOT, 'index.html'))
  assert.equal(publicPath('/src/engine/scenario.js?x=1'), path.join(ROOT, 'src', 'engine', 'scenario.js'))
  assert.equal(publicPath('/web/styles.css'), path.join(ROOT, 'web', 'styles.css'))
  for (const input of [
    '/package.json', '/docs/notes.md', '/.git/config', '/web/../../package.json',
    '/src/%2e%2e%2fnotes.js', '/src/%5c..%5cnotes.js', '/src/.token.txt',
  ]) assert.equal(publicPath(input), null)
  assert.throws(() => publicPath('/src/%E0%A4%A.js'), URIError)
})
