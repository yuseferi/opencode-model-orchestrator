// Prices (USD per million tokens) for the savings estimate in /mo-status and the HUD.
//
// Where a model's price comes from, first match wins:
//   1. the `prices` config key: { "<provider>/<model>": { input, output, cache_read?, cache_write? } }
//      (the only way to price a model OpenCode lists at $0, e.g. a local Ollama model you want to count as free)
//   2. OpenCode's model catalog (each model's `cost`, from models.dev), captured by the server plugin
//   3. the built-in Claude family table below, matched by name ('claude-haiku-5-5' → haiku)
// A catalog entry that is all zeros is treated as unknown, not free: custom and local providers report
// $0 when they simply have no price.
//
// Built-in table source: Anthropic first-party API list prices as of 2026-11 (Claude Haiku 5.5,
// Sonnet 5.5, Opus 5.5, Fable 5.2), https://platform.claude.com/docs/en/about-claude/pricing.
// - cache_read for sonnet / opus / fable is the published price (0.05× / 0.05× / 0.025× of input).
// - cache_write is the 5-minute TTL write (1.25× input); the 1-hour TTL (2×) is not distinguished in the log.
// - Haiku's cache prices are not listed; they follow the general rule (read ≈ 0.1×, write 1.25× input).
//   Haiku 5.5's higher rate above 100K-token prompts is ignored: subagent prompts are almost always below it.
export const PRICES = {
  haiku: { input: 0.10, output: 0.50, cache_read: 0.01, cache_write: 0.125 },
  sonnet: { input: 2, output: 10, cache_read: 0.10, cache_write: 2.50 },
  opus: { input: 4, output: 20, cache_read: 0.20, cache_write: 5 },
  fable: { input: 8, output: 40, cache_read: 0.20, cache_write: 10 },
}

export const PRICES_AS_OF = '2026-11'

/** Model id or alias → family name ('claude-haiku-5-5' → 'haiku'); null when unknown. */
export function familyOf(model) {
  const m = String(model || '').toLowerCase()
  return Object.keys(PRICES).find(f => m.includes(f)) || null
}

const num = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)

/**
 * Normalise a rate object to { input, output, cache_read, cache_write }. Accepts the config shape
 * ({ cache_read, cache_write }) and OpenCode's catalog shape ({ cache: { read, write } }), alone or as a
 * list with one entry per context tier (the entry without a `tier` is the base price).
 * Missing cache rates fall back to input (read) and input (write), which never understates cost.
 * Null when input or output is missing or invalid.
 */
export function normaliseRates(r) {
  if (Array.isArray(r)) r = r.find(x => x && !x.tier) ?? r[0]
  if (!r || typeof r !== 'object') return null
  const input = num(r.input)
  const output = num(r.output)
  if (input === null || output === null) return null
  const read = num(r.cache_read) ?? num(r.cache?.read)
  const write = num(r.cache_write) ?? num(r.cache?.write)
  return { input, output, cache_read: read ?? input, cache_write: write ?? input }
}

const isZero = r => !r.input && !r.output && !r.cache_read && !r.cache_write
// '#high' variants and '[1m]' context suffixes do not change which model is billed.
export const baseRef = model => String(model || '').replace(/#.*$/, '').replace(/\[[^\]]*\]$/, '').trim()

/**
 * A price book ({ "<provider>/<model>": rates }) from OpenCode's model list and the `prices` config.
 * Catalog entries with no usable or all-zero cost are skipped; overrides always win, zeros included.
 */
export function priceBook(models = [], overrides = {}) {
  const book = {}
  for (const m of Array.isArray(models) ? models : []) {
    if (!m || typeof m !== 'object' || !m.providerID || !m.id) continue
    const rates = normaliseRates(m.cost)
    if (rates && !isZero(rates)) book[baseRef(`${m.providerID}/${m.id}`)] = rates
  }
  for (const [model, r] of Object.entries(overrides && typeof overrides === 'object' ? overrides : {})) {
    const rates = normaliseRates(r)
    if (rates) book[baseRef(model)] = rates
  }
  return book
}

/** Rates for a `provider/model[#variant]` id or a bare id: the book first, then the Claude table. */
export function priceFor(model, book = {}) {
  const id = baseRef(model)
  if (!id) return null
  if (book && Object.hasOwn(book, id)) return book[id]
  const fam = familyOf(id)
  return fam ? PRICES[fam] : null
}

/** USD for one token bundle ({ input, output, cache_read, cache_write }) at the given rates; null when unpriced. */
export function costAt(rates, t) {
  if (!rates || !t) return null
  return ((t.input || 0) * rates.input + (t.output || 0) * rates.output +
    (t.cache_read || 0) * rates.cache_read + (t.cache_write || 0) * rates.cache_write) / 1e6
}

/** USD for one token bundle on a Claude family; null when unpriced. */
export const costOf = (family, t) => costAt(PRICES[family], t)

/** A short, readable model name for reports: the Claude family when known, otherwise the model id. */
export function modelName(model) {
  const id = baseRef(model)
  if (!id) return 'unknown'
  const fam = familyOf(id)
  if (fam) return fam
  const tail = id.split('/').pop()
  return tail.length > 24 ? `${tail.slice(0, 23)}…` : tail
}

export const usd = n => (n >= 0.01 || n < 0.00005 ? `$${n.toFixed(2)}` : `$${n.toFixed(4)}`)
