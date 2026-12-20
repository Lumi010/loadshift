import { parseScenario } from '../engine/scenario.js'

const MAX_SAVED = 20
const DB_NAME = 'loadshift'
const STORE = 'scenarios'

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('Scenario storage is unavailable in this browser.'))
      return
    }
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function transaction(mode, action) {
  const database = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const pending = database.transaction(STORE, mode)
      const store = pending.objectStore(STORE)
      let result
      let issue
      pending.oncomplete = () => resolve(result)
      pending.onabort = () => reject(issue ?? pending.error ?? new Error('Storage transaction did not finish.'))
      pending.onerror = () => reject(issue ?? pending.error ?? new Error('Could not access local storage.'))
      action(store, value => { result = value }, error => {
        issue = error
        pending.abort()
      })
    })
  } finally {
    database.close()
  }
}

export async function listScenarios() {
  const values = await transaction('readonly', (store, done) => {
    const request = store.getAll()
    request.onsuccess = () => done(request.result)
  })
  return values.sort((left, right) => right.updated - left.updated)
}

export async function saveScenario(input, id = undefined) {
  const scenario = parseScenario(input)
  const key = id ?? crypto.randomUUID()
  await transaction('readwrite', (store, done, fail) => {
    const request = id ? store.get(id) : store.count()
    request.onsuccess = () => {
      if (id && !request.result) {
        fail(new Error('This scenario was removed in another tab. Save a new copy to keep your edits.'))
        return
      }
      if (!id && request.result >= MAX_SAVED) {
        fail(new Error(`You can keep ${MAX_SAVED} saved scenarios. Export or remove one before saving a new one.`))
        return
      }
      store.put({ id: key, scenario, updated: Date.now() })
      done()
    }
  })
  return key
}

export function removeScenario(id) {
  return transaction('readwrite', (store, done) => {
    store.delete(id)
    done()
  })
}
