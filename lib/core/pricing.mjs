// List prices (USD per million tokens) for the model families a preset can name, used only for the
// savings estimate in /model-orchestrator:status. Update these when Anthropic's prices change.
// Source: Anthropic first-party API list prices as of 2026-11 (Claude Haiku 5.5, Sonnet 5.5, Opus 5.5,
// Fable 5.2), https://platform.claude.com/docs/en/about-claude/pricing.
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

/** USD for one token bundle ({ input, output, cache_read, cache_write }) on a family; null when unpriced. */
export function costOf(family, t) {
  const p = PRICES[family]
  if (!p || !t) return null
  return ((t.input || 0) * p.input + (t.output || 0) * p.output + (t.cache_read || 0) * p.cache_read + (t.cache_write || 0) * p.cache_write) / 1e6
}

/**
 * Compare what subagents cost with what the same tokens would cost on one baseline family.
 * `stops` are subagent_stop log events ({ models: { <model id>: tokens } }).
 * Returns null when nothing priceable was logged.
 */
export function savingsEstimate(stops, baseline = 'opus') {
  const byFamily = {}
  const baselines = new Set()
  let actual = 0
  let wouldBe = 0
  let unpriced = 0
  for (const e of stops) {
    for (const [model, t] of Object.entries(e.models || {})) {
      if (!t || !(t.input || t.output || t.cache_read || t.cache_write)) continue // e.g. a zero-usage '<synthetic>' entry
      const fam = familyOf(model)
      const c = costOf(fam, t)
      if (c === null) { unpriced++; continue }
      // The session model recorded on the event wins; older events (no session_model) use the fallback.
      const base = familyOf(e.session_model) || baseline
      baselines.add(base)
      byFamily[fam] = (byFamily[fam] || 0) + c
      actual += c
      wouldBe += costOf(base, t)
    }
  }
  if (!Object.keys(byFamily).length) return null
  const saved = wouldBe - actual
  return { baseline: baselines.size === 1 ? [...baselines][0] : 'session model', actual, wouldBe, saved, pct: wouldBe > 0 ? Math.round((saved / wouldBe) * 100) : 0, byFamily, unpriced }
}

export const usd = n => (n >= 0.01 || n < 0.00005 ? `$${n.toFixed(2)}` : `$${n.toFixed(4)}`)
