// OpenCode model refs. OpenCode names a model `provider/model#variant`; a preset may instead use a
// family alias (haiku/sonnet/opus/fable), mapped explicitly or auto-detected from the installed models.
import { activePreset, ROLES } from '../core/config.mjs'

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
  return parseModelRef(modelMap[value])
}

/** Pick an installed model whose id or name contains the family, preferring `preferredProviderID`. */
export function pickFamily(models, family, preferredProviderID) {
  const needle = String(family || '').toLowerCase()
  if (!needle) return null
  const hits = (Array.isArray(models) ? models : []).filter(m =>
    m && typeof m === 'object' && `${m.id || ''} ${m.name || ''}`.toLowerCase().includes(needle))
  if (!hits.length) return null
  const m = preferredProviderID ? hits.find(x => x.providerID === preferredProviderID) : hits[0]
  return m ? { providerID: m.providerID, id: m.id } : null
}

/**
 * The model every role should run on for the active preset.
 * Returns { name, roles: { <role>: ref|null }, unresolved: [<role>: <value>] }.
 */
export function resolveRoleModels(cfg, models = [], preferredProviderID) {
  const { name, preset } = activePreset(cfg)
  const modelMap = cfg.model_map || {}
  const roles = {}
  const unresolved = []
  for (const role of ROLES) {
    const value = preset[role]
    if (!value || value === 'off') { roles[role] = null; continue }
    const ref = resolveModel(value, modelMap)
    if (!ref) {
      // An alias with no map entry: fall back to an installed model that matches the family name.
      // A bad explicit provider/model id has no fallback: report it instead of inheriting silently.
      const picked = !String(value).includes('/') ? pickFamily(models, value, preferredProviderID) : null
      roles[role] = picked
      if (!picked) unresolved.push(`${role}: ${value}`)
    } else {
      roles[role] = ref
    }
  }
  return { name, roles, unresolved }
}
