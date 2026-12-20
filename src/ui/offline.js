import { element } from './dom.js'

export async function enableOffline() {
  if (document.querySelector('meta[name="loadshift-offline"]')?.content !== 'on' ||
      !globalThis.isSecureContext || !('serviceWorker' in navigator)) return
  try {
    const url = new URL('./service-worker.js', document.baseURI)
    await navigator.serviceWorker.register(url, { updateViaCache: 'none' })
    await navigator.serviceWorker.ready
    element('offline-state').textContent = 'Available offline'
  } catch {
    // The app remains usable as a normal static site if the browser refuses a
    // service worker or blocks its cache.
  }
}
