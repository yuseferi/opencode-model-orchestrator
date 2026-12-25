// OpenCode model refs. OpenCode names a model `provider/model#variant`; a preset may instead use a
// tier (fast/balanced/deep) or a Claude family (haiku/sonnet/opus/fable), mapped explicitly or picked
// from the installed models.
import { activePreset, ROLES, TIER_FAMILY, twinAlias } from '../core/config.mjs'
import { normaliseRates } from '../core/pricing.mjs'

/** `provider/model#variant` → { providerID, id, variant? }; null when it is not a model ref. */
export function parseModelRef(value) {
  if (typeof value !== 'string') return null
  const raw = value.trim()
  const slash = raw.indexOf('/')
  if (slash <= 0 || slash === raw.length - 1) return null
  const providerID = raw.slice(0, slash)
  const rest = raw.slice(slash + 1)
  const hash = rest.indexOf('#')
  const id = hash === -1 ? rest : rest.slice(0, hash)
  const variant = hash === -1 ? undefined : rest.slice(hash + 1)
  if (!providerID || !id) return null
  return variant ? { providerID, id, variant } : { providerID, id }
}

/** A preset value (alias or provider/model) → a model ref, using `model_map` for aliases. */
export function resolveModel(value, modelMap = {}) {
  if (typeof value !== 'string' || !value || value === 'off') return null
  if (value.includes('/')) return parseModelRef(value)
  return parseModelRef(modelMap[value]) || parseModelRef(modelMap[twinAlias(value)])
}

const word = names => new RegExp(`(?:^|[^a-z])(?:${names})(?![a-z])`)
const LIGHT = word('haiku|luna|mini|nano|flash|flashx|lite|small|ministral')
const MID = word('sonnet|terra|medium')
// Same family name, different job (or, for free models, different data terms): never picked automatically.
const SPECIAL = word('healthcare|legal|image|audio|tts|live|realtime|vision|embed|embedding|transcribe|translate|guard|moderation|free|exp')

const idOf = m => String(m?.id || '').toLowerCase()
const refOf = m => ({ providerID: m.providerID, id: m.id })
/** 'us' for 'us.anthropic.claude-…': a Bedrock-style region must not change behind the user's back. */
const regionOf = id => String(id || '').toLowerCase().match(/^(global|us|eu|apac|jp|au|ca|us-gov)\./)?.[1] || ''
/** The vendor's model line ('gpt', 'claude', 'gemini'), from the catalog family or the id. */
const lineOf = m => {
  const name = m?.family || idOf(m).split('/').pop().split('.').find(p => /^[a-z]+\d*-/.test(p)) || idOf(m)
  return String(name).toLowerCase().match(/[a-z]+/)?.[0] || ''
}
const priceOf = m => {
  const r = normaliseRates(m?.cost)
  return r && r.input + r.output > 0 ? r.input + r.output : null
}
const usable = m => m && typeof m === 'object' && m.providerID && m.id && m.enabled !== false &&
  (!m.status || m.status === 'active') && m.capabilities?.tools !== false && (!m.type || m.type === 'chat')
// Newest first; the shorter id wins a tie ('claude-haiku-4-5' over its dated copy).
const newest = (a, b) => (b.time?.released || 0) - (a.time?.released || 0) || (a.time?.released ? a.id.length - b.id.length : 0)

/** Pick an installed model whose id or name contains the family, preferring `preferredProviderID`. */
export function pickFamily(models, family, preferredProviderID, mainID) {
  const needle = String(family || '').toLowerCase()
  if (!needle) return null
  let hits = (Array.isArray(models) ? models : []).filter(m =>
    m && typeof m === 'object' && `${m.id || ''} ${m.name || ''}`.toLowerCase().includes(needle))
  if (preferredProviderID) hits = hits.filter(m => m.providerID === preferredProviderID)
  const good = hits.filter(m => usable(m) && !SPECIAL.test(idOf(m)))
  if (good.length) hits = good
  const region = regionOf(mainID)
  if (region) {
    const same = hits.filter(m => regionOf(m.id) === region)
    hits = same.length ? same : hits.filter(m => !regionOf(m.id))
  }
  if (!hits.length) return null
  return refOf([...hits].sort(newest)[0])
}

/**
 * Pick a model for a tier from the main model's own provider and vendor line (a GPT main model gets a
 * smaller GPT, never another vendor's model). `deep` is the main model itself, so this never picks a
 * model listed at a higher price than the main one. Null when there is no confident match.
 */
export function pickTier(models, tier, main) {
  if (!main?.providerID || !main.id) return null
  if (tier === 'deep') return refOf(main)
  const line = lineOf(main)
  const limit = priceOf(main)
  const pattern = tier === 'fast' ? LIGHT : MID
  const hits = (Array.isArray(models) ? models : []).filter(m => usable(m) &&
    m.providerID === main.providerID && lineOf(m) === line && regionOf(m.id) === regionOf(main.id) &&
    pattern.test(idOf(m)) && !SPECIAL.test(idOf(m)) &&
    (limit === null || priceOf(m) === null || priceOf(m) <= limit))
  return hits.length ? refOf(hits.sort(newest)[0]) : null
}

/** The model for an alias without a `model_map` entry. */
function pickAlias(models, alias, providerID, mainID) {
  const tier = Object.hasOwn(TIER_FAMILY, alias) ? alias : twinAlias(alias) || (alias === 'fable' ? 'deep' : null)
  if (!tier) return null
  const main = providerID && mainID
    ? models.find(m => m?.providerID === providerID && m.id === mainID) || { providerID, id: mainID }
    : null
  const family = () => pickFamily(models, TIER_FAMILY[alias] || alias, providerID, mainID)
  const byTier = () => pickTier(models, tier, main)
  // Claude's tiers are its family names, so `deep` is Opus even when the main model is Sonnet. An explicit family alias also asks for that family first.
  const familyFirst = !main || lineOf(main) === 'claude' || !Object.hasOwn(TIER_FAMILY, alias)
  const picked = familyFirst ? family() || byTier() : byTier() || family()
  if (picked) return picked
  // No smaller model to pick: doing the work on the main model is right for edits, but a "fast" role on
  // the main model saves nothing and would hide the problem, unless the main model is a light one.
  if (main && (tier === 'balanced' || LIGHT.test(idOf(main)))) return refOf(main)
  return null
}

/** Whether the catalog lists this model. True when there is no catalog to check against. */
export function isInstalled(models, ref) {
  const list = (Array.isArray(models) ? models : []).filter(m => m?.providerID && m.id)
  return !list.length || list.some(m => m.providerID === ref.providerID && m.id === ref.id)
}

/** Cheaper tool-capable models from the main model's provider, cheapest first, as `model_map` suggestions. */
export function suggestModels(models, main, max = 5) {
  const list = (Array.isArray(models) ? models : []).filter(m =>
    usable(m) && !SPECIAL.test(idOf(m)) && m.providerID === main?.providerID && m.id !== main?.id)
  const limit = priceOf(list.length ? models.find(m => m?.providerID === main.providerID && m.id === main.id) : null)
  return list
    .filter(m => priceOf(m) !== null && (limit === null || priceOf(m) < limit))
    .sort((a, b) => priceOf(a) - priceOf(b))
    .slice(0, max)
    .map(m => `${m.providerID}/${m.id}`)
}

/**
 * The model every role should run on for the active preset. `mainID` is the default model's id.
 * Returns { name, roles: { <role>: ref|null }, unresolved: [<role>: <value>] }. A mapped model the
 * catalog does not list counts as unresolved: routing to it would fail the call.
 */
export function resolveRoleModels(cfg, models = [], preferredProviderID, mainID) {
  const { name, preset } = activePreset(cfg)
  const modelMap = cfg.model_map || {}
  const list = Array.isArray(models) ? models : []
  const roles = {}
  const unresolved = []
  for (const role of ROLES) {
    const value = preset[role]
    if (!value || value === 'off') { roles[role] = null; continue }
    const ref = resolveModel(value, modelMap)
    if (ref) {
      const installed = isInstalled(list, ref)
      roles[role] = installed ? ref : null
      if (!installed) unresolved.push(`${role}: ${value} (${ref.providerID}/${ref.id} is not an installed model)`)
      continue
    }
    // An alias with no map entry: pick from the installed models. A bad explicit provider/model id has
    // no fallback: report it instead of inheriting silently.
    const picked = String(value).includes('/') ? null : pickAlias(list, value, preferredProviderID, mainID)
    roles[role] = picked
    if (!picked) unresolved.push(`${role}: ${value}`)
  }
  return { name, roles, unresolved }
}
