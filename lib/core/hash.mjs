// Stable hashing shared by the loop guard and the local log. No host dependency.
import crypto from 'node:crypto'

export function hash(value) {
  const s = typeof value === 'string' ? value : stableStringify(value)
  return crypto.createHash('sha256').update(s).digest('hex').slice(0, 16)
}

export function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`
  return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`
}
