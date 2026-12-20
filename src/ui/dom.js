export function element(id) {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing interface element: ${id}`)
  return node
}

export function make(tag, text, className) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (className) node.className = className
  return node
}

export function setError(node, message = '') {
  node.textContent = message
  node.hidden = !message
}

const decimal = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 2 })
const energy = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 3 })
const currency = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 2, minimumFractionDigits: 2 })

export const kwh = amount => `${energy.format(amount / 1000)} kWh`
export const wh = amount => `${decimal.format(amount)} Wh`
export const pkr = milliPaisa => `Rs ${currency.format(milliPaisa / 100000)}`

export function duration(slots) {
  const hours = Math.floor(slots / 2)
  return slots % 2 === 0 ? `${hours} h` : hours === 0 ? '30 min' : `${hours} h 30 min`
}

export function percent(part, total) {
  if (total === 0) return '—'
  const rounded = Number((part / total * 100).toFixed(1))
  if (rounded === 100 && part < total) return '>99.9%'
  if (rounded === 0 && part > 0) return '<0.1%'
  return `${rounded}%`
}

export function openDialog(dialog) {
  if (!dialog.open) dialog.showModal()
}
