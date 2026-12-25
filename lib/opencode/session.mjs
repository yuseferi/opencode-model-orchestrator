// OpenCode session state and the private local log. The plugin runs inside the OpenCode server, so
// per-session state can stay in memory; the log is a JSONL file under the project's .opencode dir.
import fs from 'node:fs'
import path from 'node:path'
import { withLock } from '../core/lock.mjs'
import { normaliseRates } from '../core/pricing.mjs'

const STATES_MAX = 500
const STATE_TTL_MS = 2 * 864e5
const PRUNE_INTERVAL_MS = 3600e3
const LOG_MAX_BYTES = 5 * 1024 * 1024

const states = new Map()
const lastPrune = new Map()

export function getState(sessionID) {
  const key = String(sessionID || 'unknown')
  let s = states.get(key)
  if (!s) {
    // Only evict when a new session arrives: an existing session must never evict itself.
    const now = Date.now()
    if (states.size >= STATES_MAX) {
      for (const [k, v] of states) if (now - (v.lastActive || 0) > STATE_TTL_MS) states.delete(k)
      if (states.size >= STATES_MAX) {
        const oldest = [...states.entries()]
          .sort((a, b) => (a[1].lastActive || 0) - (b[1].lastActive || 0))
          .slice(0, states.size - STATES_MAX + 1)
        for (const [k] of oldest) states.delete(k)
      }
    }
    s = { calls: 0 }
    states.set(key, s)
  }
  s.lastActive = Date.now()
  return s
}

export function resetState(sessionID) {
  states.delete(String(sessionID || 'unknown'))
}

/** Test/cleanup helper: drop every in-memory session. */
export function clearStates() { states.clear() }

export function stateCount() { return states.size }

export function logPath(dir) {
  return path.join(dir, '.opencode', 'model-orchestrator', 'log.jsonl')
}

/**
 * Drop log lines older than maxAgeMs (30-day retention), then keep the
 * newest lines if the file is still over the size cap. Runs under the same lock as append, so a
 * concurrent writer cannot lose a line to the rewrite.
 */
export function pruneLog(dir, maxAgeMs = 30 * 864e5) {
  try {
    const file = logPath(dir)
    withLock(`${file}.lock`, () => {
      const raw = fs.readFileSync(file, 'utf8')
      const cutoff = new Date(Date.now() - maxAgeMs).toISOString()
      const lines = raw.split('\n').filter(Boolean)
      let keep = lines.filter(l => { try { return (JSON.parse(l).ts || '') >= cutoff } catch { return false } })
      let text = keep.length ? keep.join('\n') + '\n' : ''
      if (Buffer.byteLength(text) > LOG_MAX_BYTES) {
        let bytes = 0
        const tail = []
        for (let i = keep.length - 1; i >= 0; i--) {
          const b = Buffer.byteLength(keep[i]) + 1
          if (bytes + b > LOG_MAX_BYTES) break
          bytes += b
          tail.push(keep[i])
        }
        keep = tail.reverse()
        text = keep.length ? keep.join('\n') + '\n' : ''
      }
      if (text === raw) return
      const tmp = `${file}.${process.pid}.tmp`
      fs.writeFileSync(tmp, text)
      fs.renameSync(tmp, file)
    }, { required: true }) // without the lock a concurrent append could be lost: skip, the next prune retries
  } catch { /* no log yet */ }
}

export function logEvent(dir, record) {
  try {
    const file = logPath(dir)
    const logDir = path.dirname(file)
    fs.mkdirSync(logDir, { recursive: true })
    // Keep the private log and lock out of the user's commits without requiring an init step.
    try {
      const gi = path.join(logDir, '.gitignore')
      if (!fs.existsSync(gi)) fs.writeFileSync(gi, '*\n')
    } catch { /* ignore */ }
    const line = JSON.stringify({ ts: new Date().toISOString(), ...record }) + '\n'
    // Never block the OpenCode server: if another writer holds the lock, skip this log line.
    withLock(`${file}.lock`, () => fs.appendFileSync(file, line), { required: true, nonBlocking: true })
    // Prune at most hourly, and only when large: a busy log can stay over the cap after age pruning.
    const now = Date.now()
    if (now - (lastPrune.get(dir) || 0) > PRUNE_INTERVAL_MS) {
      try {
        if (fs.statSync(file).size > LOG_MAX_BYTES) { lastPrune.set(dir, now); pruneLog(dir) }
      } catch { /* ignore */ }
    }
  } catch { /* logging must never break a session */ }
}

export function rolesPath(dir) {
  return path.join(dir, '.opencode', 'model-orchestrator', 'roles.json')
}

/** Tell the TUI which roles have no usable model: it cannot see the server's model catalog. Never throws. */
export function writeRoleStatus(dir, unresolved = []) {
  writePrivate(rolesPath(dir), JSON.stringify({ unresolved }) + '\n')
}

/** The roles the server plugin could not resolve; [] when unknown. */
export function readRoleStatus(dir) {
  try {
    const list = JSON.parse(fs.readFileSync(rolesPath(dir), 'utf8'))?.unresolved
    return Array.isArray(list) ? list : []
  } catch { return [] }
}

/** Atomic write next to the log, in the same git-ignored directory. Skips an unchanged file; never throws. */
function writePrivate(file, text) {
  try {
    const base = path.dirname(file)
    fs.mkdirSync(base, { recursive: true })
    try {
      const gi = path.join(base, '.gitignore')
      if (!fs.existsSync(gi)) fs.writeFileSync(gi, '*\n')
    } catch { /* ignore */ }
    try { if (fs.readFileSync(file, 'utf8') === text) return } catch { /* not written yet */ }
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, text)
    fs.renameSync(tmp, file)
  } catch { /* the HUD then works without it */ }
}

export function pricesPath(dir) {
  return path.join(dir, '.opencode', 'model-orchestrator', 'prices.json')
}

/**
 * Write the price book (see core/pricing.mjs) for the TUI, which cannot read OpenCode's model catalog
 * itself. Written atomically next to the log, in the same git-ignored directory. Never throws.
 */
export function writePriceBook(dir, book) {
  writePrivate(pricesPath(dir), JSON.stringify({ source: 'opencode', models: book || {} }) + '\n')
}

const priceCache = new Map()

/** The price book the server plugin wrote, cached by mtime; {} when missing or unreadable. */
export function readPriceBook(dir) {
  const file = pricesPath(dir)
  let stamp
  try { const st = fs.statSync(file); stamp = `${st.mtimeMs}:${st.size}` } catch { return {} }
  const hit = priceCache.get(file)
  if (hit && hit.stamp === stamp) return hit.book
  let book = {}
  try {
    const models = JSON.parse(fs.readFileSync(file, 'utf8'))?.models
    if (models && typeof models === 'object' && !Array.isArray(models)) {
      for (const [id, r] of Object.entries(models)) {
        const rates = normaliseRates(r)
        if (rates) book[id] = rates
      }
    }
  } catch { /* keep {} */ }
  priceCache.set(file, { stamp, book })
  return book
}
