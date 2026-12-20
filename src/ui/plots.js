import { slotLabel } from '../engine/scenario.js'

const palette = {
  load: '#233c35', solar: '#a76514', grid: '#83a9a2', unserved: '#a64535',
  outage: '#f8ece4', tick: '#556a5f', line: '#e1e9df', highlight: '#47685a',
  battery: '#18755d', batteryFill: '#dceee0', reserve: '#9c6b41',
}

const gutter = { top: 8, left: 39, right: 12, bottom: 21 }

function begin(canvas) {
  const { width, height } = canvas.getBoundingClientRect()
  if (width <= 0 || height <= 0) return null
  const dpi = Math.min(3, window.devicePixelRatio || 1)
  canvas.width = Math.round(width * dpi)
  canvas.height = Math.round(height * dpi)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(dpi, dpi)
  ctx.font = '10px system-ui, sans-serif'
  ctx.lineJoin = 'round'
  return { ctx, width, height, plotWidth: width - gutter.left - gutter.right, base: height - gutter.bottom }
}

function boundsFor(values, ticks) {
  const max = Math.max(...values, 1)
  const raw = max / ticks
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const normalized = raw / magnitude
  const step = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude
  return { step, max: Math.ceil(max / step) * step }
}

function path(ctx, points, color, width) {
  if (!points.length) return
  ctx.beginPath()
  ctx.moveTo(...points[0])
  points.slice(1).forEach(point => ctx.lineTo(...point))
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
}

function axes(canvas, trace, scale, ticks, unit, selected, hideTime = false) {
  const frame = begin(canvas)
  if (!frame) return null
  const { ctx, width, height, plotWidth, base } = frame
  const dx = plotWidth / trace.length
  const left = slot => gutter.left + slot * dx
  const y = value => base - value / scale * (base - gutter.top)
  ctx.fillStyle = palette.outage
  trace.forEach((row, i) => {
    if (!row.gridAvailable) ctx.fillRect(left(i), gutter.top, dx + 0.1, base - gutter.top)
  })
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'right'
  for (const tick of ticks) {
    const top = y(tick)
    path(ctx, [[gutter.left, top], [width - gutter.right, top]], palette.line, 1)
    ctx.fillStyle = palette.tick
    ctx.fillText(unit(tick), gutter.left - 5, top)
  }
  if (!hideTime) {
    ctx.fillStyle = palette.tick
    const gap = plotWidth < 420 ? 12 : 8
    for (let t = 0; t <= trace.length; t += gap) {
      ctx.textAlign = t === 0 ? 'left' : t === trace.length ? 'right' : 'center'
      ctx.fillText(slotLabel(t), left(t), height - 8)
    }
  }
  return { ...frame, dx, left, y, selectedX: left(selected) + dx / 2 }
}

function selection(frame) {
  const { ctx, selectedX, base } = frame
  ctx.setLineDash([3, 3])
  path(ctx, [[selectedX, gutter.top], [selectedX, base]], palette.highlight, 1)
  ctx.setLineDash([])
}

function levelTicks(bounds) {
  const ticks = []
  for (let i = 0; i <= bounds.max + Number.EPSILON; i += bounds.step) ticks.push(i)
  return ticks
}

export function drawEnergy(canvas, trace, selected, comparisonMax) {
  const scale = boundsFor([comparisonMax], 4)
  const frame = axes(canvas, trace, scale.max, levelTicks(scale), value => String(Math.round(value)), selected)
  if (!frame) return
  const { ctx, left, dx, y, base } = frame
  function bars(read, color, fraction, offset) {
    ctx.fillStyle = color
    trace.forEach((row, i) => {
      const value = read(row)
      if (value > 0) ctx.fillRect(left(i) + dx * offset, y(value), Math.max(1, dx * fraction), base - y(value))
    })
  }
  bars(row => row.gridWh, palette.grid, .72, .14)
  bars(row => row.essentialUnservedWh + row.flexibleUnservedWh, palette.unserved, .46, .27)
  path(ctx, trace.map((row, i) => [left(i) + dx / 2, y(row.solarWh)]), palette.solar, 1.8)
  path(ctx, trace.map((row, i) => [left(i) + dx / 2, y(row.essentialWh + row.flexibleWh)]), palette.load, 1.7)
  selection(frame)
}

export function drawBattery(canvas, trace, selected, battery) {
  const scale = boundsFor([battery.capacityWh || 1000], 2)
  const frame = axes(canvas, trace, scale.max, levelTicks(scale),
    value => (value / 1000).toLocaleString('en-PK', { maximumFractionDigits: 2 }), selected, true)
  if (!frame) return
  const { ctx, left, y, base } = frame
  const points = chargePoints(trace, left, y)
  ctx.beginPath()
  ctx.moveTo(points[0][0], base)
  points.forEach(point => ctx.lineTo(...point))
  ctx.lineTo(left(trace.length), base)
  ctx.closePath()
  ctx.fillStyle = '#d2e7dcaa'
  ctx.fill()
  path(ctx, points, palette.battery, 2)
  ctx.setLineDash([5, 3])
  path(ctx, [[left(0), y(battery.reserveWh)], [left(trace.length), y(battery.reserveWh)]], palette.reserve, 1.5)
  ctx.setLineDash([])
  selection(frame)
}

function chargePoints(trace, left, y) {
  return [[left(0), y(trace[0].startWh)], ...trace.map((row, i) => [left(i + 1), y(row.endWh)])]
}

export function drawOvernight(canvas, comparison) {
  const { optimized, rolling, battery } = comparison
  const scale = boundsFor([battery.capacityWh || 1000], 3)
  const frame = axes(canvas, optimized.trace, scale.max, levelTicks(scale),
    value => (value / 1000).toLocaleString('en-PK', { maximumFractionDigits: 2 }), 0, true)
  if (!frame) return
  const { ctx, left, y, base, height } = frame
  const midnight = optimized.trace.length / 2
  path(ctx, [[left(midnight), gutter.top], [left(midnight), base]], palette.highlight, 1)
  path(ctx, chargePoints(optimized.trace, left, y), palette.battery, 2.5)
  ctx.setLineDash([5, 4])
  path(ctx, chargePoints(rolling.trace, left, y), '#9c581f', 2)
  ctx.setLineDash([])
  ctx.fillStyle = palette.tick
  ctx.textAlign = 'center'
  ctx.fillText('Day 1', left(midnight / 2), height - 8)
  ctx.fillText('Midnight', left(midnight), height - 8)
  ctx.fillText('Day 2', left(midnight * 1.5), height - 8)
}

export function slotAtPointer(canvas, event, length) {
  const rect = canvas.getBoundingClientRect()
  const x = event.clientX - rect.left - gutter.left
  const inner = rect.width - gutter.left - gutter.right
  return Math.max(0, Math.min(length - 1, Math.floor(x / inner * length)))
}
