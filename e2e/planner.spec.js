import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PRESETS } from '../src/engine/presets.js'
import { profileCsv } from '../src/engine/profile-csv.js'

async function start(page) {
  await page.goto('/')
  await expect(page.locator('#result-status')).toHaveText('Comparison ready')
}

test('inspect all strategies, view the trace and read the stress analysis', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await start(page)
  await expect(page.locator('#metrics')).toContainText('100%')
  await page.getByRole('button', { name: 'Backup-first' }).click()
  await expect(page.getByRole('button', { name: 'Backup-first' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('slider', { name: 'Inspect a slot' }).fill('20')
  await expect(page.locator('#slot-details')).toContainText('10:00–10:30')
  await page.getByText('View all 48 slots').click()
  await expect(page.locator('#trace-table tbody tr')).toHaveCount(48)
  await expect(page.locator('#analysis-table')).toContainText('Perfect foresight')
  await page.getByRole('button', { name: 'Battery sizes' }).click()
  await expect(page.locator('#sizing-result')).toContainText('1.8 kWh')
  await page.getByRole('button', { name: 'Flexible load', exact: true }).click()
  await expect(page.locator('#analysis-table')).toContainText('Value of flexible energy')
  expect(errors).toEqual([])
})

test('pasted outage windows show the rounded model before replacement', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: 'Paste schedule' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Outage time ranges in PKT').fill('1035~1205\n23:50–00:10')
  await expect(dialog.locator('#outage-import-preview')).toContainText('Entered: 110 min. Modeled: 180 min')
  await dialog.getByRole('button', { name: 'Replace outage windows' }).click()
  await expect(page.locator('#outage-badge')).toHaveText('3 h')
  await expect(page.getByRole('button', { name: 'Export results' })).toBeDisabled()
  await page.getByRole('button', { name: 'Run comparison' }).click()
  await expect(page.locator('#result-status')).toHaveText('Comparison ready')
  await expect(page.locator('#metrics')).toContainText('3 h')
})

test('profile CSV import replaces edited data and export includes three strategies', async ({ page }) => {
  await start(page)
  await page.getByText('Load, solar and advanced inputs').click()
  await page.getByRole('button', { name: 'Edit 48-slot profile' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Import 48-slot CSV').setInputFiles({
    name: 'sample-profile.csv', mimeType: 'text/csv',
    buffer: Buffer.from(profileCsv(PRESETS[0].create().slots.map(slot => ({ ...slot, solarWh: 40 })))),
  })
  await expect(dialog.locator('#profile-status')).toContainText('48 intervals loaded')
  await expect(dialog.getByLabel('00:00 Solar energy in Wh')).toHaveValue('40')
  await dialog.getByRole('button', { name: 'Apply profile' }).click()
  await page.getByRole('button', { name: 'Run comparison' }).click()
  await expect(page.locator('#result-status')).toHaveText('Comparison ready')
  await page.getByRole('button', { name: 'Export results' }).click()
  const waitForDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download dispatch CSV' }).click()
  const download = await waitForDownload
  const csv = await readFile(await download.path(), 'utf8')
  expect(csv.trimEnd().split('\r\n')).toHaveLength(145)
  expect(csv).toMatch(/backup-first,00:00/)
  expect(csv).toMatch(/outage-aware,00:00/)
})

test('saved scenarios survive reload and support independent edits and copies', async ({ page }) => {
  await start(page)
  await page.getByLabel('Scenario name').fill('Saved evening test')
  await page.getByRole('button', { name: 'Save scenario', exact: true }).click()
  await expect(page.locator('#result-status')).toContainText('Scenario saved')
  await page.reload()
  await page.getByRole('button', { name: 'Saved scenarios' }).click()
  await page.getByRole('button', { name: 'Load Saved evening test' }).click()
  await expect(page.locator('#result-name')).toHaveText('Saved evening test')
  await page.getByLabel('Scenario name').fill('Copy with alternative settings')
  await page.getByRole('button', { name: 'Save as a new scenario' }).click()
  await expect(page.locator('#saved-count')).toHaveText('2')
  await page.getByRole('button', { name: 'Saved scenarios' }).click()
  await page.getByRole('button', { name: 'Remove Saved evening test' }).click()
  await page.getByRole('button', { name: 'Confirm removal of Saved evening test' }).click()
  await expect(page.getByRole('button', { name: 'Load Saved evening test' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Load Copy with alternative settings' })).toBeVisible()
})

test('editing in another tab cannot restore a removed scenario by accident', async ({ page, context }) => {
  await start(page)
  await page.getByLabel('Scenario name').fill('Shared saved scenario')
  await page.getByRole('button', { name: 'Save scenario', exact: true }).click()
  await expect(page.locator('#result-status')).toContainText('Scenario saved')
  const otherTab = await context.newPage()
  await start(otherTab)
  await otherTab.getByRole('button', { name: 'Saved scenarios' }).click()
  await otherTab.getByRole('button', { name: 'Remove Shared saved scenario' }).click()
  await otherTab.getByRole('button', { name: 'Confirm removal of Shared saved scenario' }).click()
  await expect(otherTab.getByText('There are no saved scenarios yet.')).toBeVisible()
  await page.getByLabel('Scenario name').fill('Edits from the first tab')
  await page.getByRole('button', { name: 'Update saved scenario' }).click()
  await expect(page.locator('#form-error')).toContainText('removed in another tab')
  await page.getByRole('button', { name: 'Save as a new scenario' }).click()
  await expect(page.locator('#result-status')).toContainText('Scenario saved')
  await page.getByRole('button', { name: 'Saved scenarios' }).click()
  await expect(page.getByRole('button', { name: 'Load Edits from the first tab' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Load Shared saved scenario' })).toHaveCount(0)
})

test('invalid scenario and stale result cannot be exported', async ({ page }) => {
  await start(page)
  await page.getByLabel('Starting charge').fill('7')
  await page.getByRole('button', { name: 'Run comparison' }).click()
  await expect(page.locator('#form-error')).toContainText(/initial charge/i)
  await expect(page.getByRole('button', { name: 'Export results' })).toBeDisabled()
  await page.getByText('Load, solar and advanced inputs').click()
  await page.getByLabel('Import JSON').setInputFiles({
    name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{ invalid'),
  })
  await expect(page.locator('#form-error')).toContainText('valid JSON')
  await page.getByLabel('Import JSON').setInputFiles({
    name: 'shop.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(PRESETS[2].create())),
  })
  await expect(page.locator('#result-name')).toHaveText('Small shop · daytime cuts')
  await expect(page.getByRole('button', { name: 'Export results' })).toBeEnabled()
})

test('compact layout has no document-wide horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 })
  await start(page)
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
    wideElements: [...document.querySelectorAll('body *')].filter(node => {
      const rect = node.getBoundingClientRect()
      return rect.right > document.documentElement.clientWidth && !node.closest('.table-wrap')
    }).slice(0, 6).map(node => node.id || node.className || node.tagName),
  }))
  expect(dimensions.scroll, `Elements extending past the viewport: ${dimensions.wideElements.join(', ')}`).toBe(dimensions.width)
  await page.getByRole('link', { name: 'View results' }).click()
  await expect(page.locator('#simulation-results')).toBeInViewport()
})

test('built app can reload and run a new scenario with the network disconnected', async ({ page, context }) => {
  await page.goto('http://127.0.0.1:4175/loadshift/')
  await expect(page.locator('#offline-state')).toHaveText('Available offline')
  await page.evaluate(() => navigator.serviceWorker.controller ? undefined : new Promise(resolve => {
    navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true })
  }))
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('#result-status')).toHaveText('Comparison ready')
  await page.getByLabel('Starting scenario').selectOption('cloudy')
  await expect(page.locator('#result-name')).toHaveText('Home · low solar')
  await expect(page.locator('#result-status')).toHaveText('Comparison ready')
})

test('historical solar preset exposes its source and computes locally', async ({ page }) => {
  let nasaRequests = 0
  page.on('request', request => {
    if (request.url().startsWith('https://power.larc.nasa.gov/')) nasaRequests += 1
  })
  await page.goto('/?preset=karachi')
  await expect(page.locator('#result-status')).toHaveText('Comparison ready')
  await expect(page.getByLabel('Starting scenario')).toHaveValue('karachi')
  await expect(page.locator('#result-name')).toHaveText('Karachi · historical solar')
  await expect(page.getByRole('link', { name: 'NASA source' })).toHaveAttribute('href', /https:\/\/power\.larc\.nasa\.gov/)
  expect(nasaRequests).toBe(0)
})

test('overnight analysis updates the two-day forecast and exports continuous traces', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: 'Overnight outage' }).click()
  const table = page.locator('#analysis-table')
  await expect(table.getByRole('row', { name: /Essential energy unserved/ })).toContainText('0.54 kWh')
  await expect(table.getByRole('row', { name: /Battery at midnight/ })).toContainText('1.2 kWh')
  await page.getByLabel('Added outage from midnight').selectOption('12')
  await expect(table.getByRole('row', { name: /Essential energy unserved/ })).toContainText('1.08 kWh')
  const downloaded = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download two-day dispatch CSV' }).click()
  const csv = await readFile(await (await downloaded).path(), 'utf8')
  expect(csv.trimEnd().split('\r\n')).toHaveLength(385)
  expect(csv).toContain('rolling-day-ahead,2,00:00')
  await page.getByRole('button', { name: 'Forecast stress' }).click()
  await expect(page.getByLabel('Added outage from midnight')).toBeHidden()
  await expect(table).toContainText('Perfect foresight')
})

test('appliances generate demand without changing forecast or outage inputs', async ({ page }) => {
  await start(page)
  await page.getByText('Load, solar and advanced inputs').click()
  await page.getByLabel('Load scale').fill('140')
  await page.getByRole('button', { name: 'Build load from appliances' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Load example appliances' }).click()
  await expect(dialog.getByRole('status')).toContainText('0.563 kWh essential · 0.15 kWh flexible')
  await dialog.getByRole('button', { name: 'Apply appliance loads' }).click()
  await expect(page.getByLabel('Load scale')).toHaveValue('100')
  await expect(page.locator('#outage-badge')).toHaveText('5 h')
  await page.getByRole('button', { name: 'Edit 48-slot profile' }).click()
  await expect(dialog.getByLabel('00:00 Essential energy in Wh')).toHaveValue('6')
  await expect(dialog.getByLabel('00:00 Flexible energy in Wh')).toHaveValue('0')
  await expect(dialog.getByLabel('12:00 Solar energy in Wh')).toHaveValue(String(PRESETS[0].create().slots[24].solarWh))
})
