// models.dev prices from OpenCode's own cache, for models OpenCode lists without a price (custom
// providers, LiteLLM / OpenRouter-style proxies, local gateways). OpenCode downloads the models.dev
// catalog to `$XDG_CACHE_HOME/opencode/models.json` (default `~/.cache/opencode/models.json`) and keeps
// it fresh; this module only reads that file, so pricing never makes a network call.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { normaliseRates, baseRef } from '../core/pricing.mjs'

// Where a bare model id ('claude-sonnet-5-5', 'gpt-6-luna') is looked up when the provider in the ref
// is a proxy or unknown: the vendors that publish first-party list prices, in this order.
export const FIRST_PARTY = [
  'anthropic', 'openai', 'google', 'deepseek', 'mistral', 'xai', 'moonshotai', 'zai', 'zhipuai',
  'alibaba', 'minimax', 'meta', 'cohere',
]

// Providers that run models on your own machine. A local `mistral` or `llama` is not billed at the
// vendor's API price, so these are never priced from models.dev: declare them under `prices` instead.
export const LOCAL_PROVIDERS = new Set(['ollama', 'lmstudio', 'llama.cpp', 'llamacpp', 'local', 'vllm', 'localai', 'jan'])

export function modelsDevPath(env = process.env) {
  const base = env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache')
  return path.join(base, 'opencode', 'models.json')
}

const priced = r => r && (r.input || r.output || r.cache_read || r.cache_write) ? r : null

/** models.dev JSON → { "<provider>/<model>": rates } for every model with a non-zero price. */
export function indexModelsDev(data) {
  const index = new Map()
  if (!data || typeof data !== 'object') return index
  for (const [provider, p] of Object.entries(data)) {
    for (const [id, m] of Object.entries(p?.models || {})) {
      const rates = priced(normaliseRates(m?.cost))
      if (rates) index.set(`${provider}/${id}`, rates)
    }
  }
  return index
}

let cached = { file: null, stamp: null, index: new Map() }

/** The models.dev index from OpenCode's cache, re-read only when the file changes; empty when missing. */
export function loadModelsDev(file = modelsDevPath()) {
  let stamp
  try { const st = fs.statSync(file); stamp = `${st.mtimeMs}:${st.size}` } catch { return new Map() }
  if (cached.file === file && cached.stamp === stamp) return cached.index
  let index = new Map()
  try { index = indexModelsDev(JSON.parse(fs.readFileSync(file, 'utf8'))) } catch { /* unreadable: no fallback */ }
  cached = { file, stamp, index }
  return index
}

/**
 * Rates for an OpenCode model ref from models.dev, trying in order:
 *   1. the exact `provider/model` (e.g. `openrouter/anthropic/claude-sonnet-5.5`, `amazon-bedrock/…`)
 *   2. a vendor-qualified id inside a proxy ref: `litellm/anthropic/claude-sonnet-5-5` → `anthropic/claude-sonnet-5-5`
 *   3. the bare model id under each first-party vendor: `litellm/claude-sonnet-5-5` → `anthropic/claude-sonnet-5-5`
 * Variants (`#high`) and context suffixes (`[1m]`) are ignored. Local providers (LOCAL_PROVIDERS) are
 * never matched. Null when nothing matches.
 */
export function lookupModelsDev(ref, index) {
  if (!index?.size) return null
  const clean = baseRef(ref)
  const slash = clean.indexOf('/')
  if (slash <= 0) return firstParty(clean, index)
  if (LOCAL_PROVIDERS.has(clean.slice(0, slash).toLowerCase())) return null
  const exact = index.get(clean)
  if (exact) return exact
  const rest = clean.slice(slash + 1)
  if (rest.includes('/')) {
    const vendored = index.get(rest)
    if (vendored) return vendored
  }
  return firstParty(rest.split('/').pop(), index)
}

// Gateway spellings of a first-party id: Bedrock / Vertex-style region and vendor prefixes
// ('global.anthropic.claude-sonnet-5-5', 'us.meta.llama-…') and version suffixes ('…-v1:0').
const bareIds = id => {
  const out = [id]
  const stripped = id.replace(/^(?:[a-z]{2,8}\.)?(?:anthropic|openai|meta|mistral|cohere|deepseek|google|xai)\./, '')
    .replace(/-v\d+(?::\d+)?$/, '')
  if (stripped !== id) out.push(stripped)
  return out
}

function firstParty(id, index) {
  if (!id) return null
  for (const candidate of bareIds(id)) {
    for (const vendor of FIRST_PARTY) {
      const hit = index.get(`${vendor}/${candidate}`)
      if (hit) return hit
    }
  }
  return null
}

/**
 * Fill the price book with models.dev rates for `refs` it does not price yet (installed models that
 * OpenCode lists at $0, role models, parent session models). Mutates and returns `book`.
 */
export function fillFromModelsDev(book, refs, index = loadModelsDev()) {
  if (!index.size) return book
  for (const ref of refs) {
    const id = baseRef(ref)
    if (!id || Object.hasOwn(book, id)) continue
    const rates = lookupModelsDev(id, index)
    if (rates) book[id] = rates
  }
  return book
}
