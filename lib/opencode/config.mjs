// OpenCode adapter: where config lives and how it loads. The policy is shared with the other hosts
// (../core/config.mjs); OpenCode only adds its paths and an empty model map to be filled by the user.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DEFAULTS, deepMerge, ROLES, MODEL_ALIASES, twinAlias } from '../core/config.mjs'
import { parseModelRef } from './models.mjs'
import { normaliseRates } from '../core/pricing.mjs'

export { DEFAULTS, ROLES, MODEL_ALIASES, deepMerge, configSource, activePreset } from '../core/config.mjs'

// Defaults that only make sense on OpenCode. `model_map` maps a preset alias (fast/balanced/deep,
// or haiku/sonnet/opus/fable) to an OpenCode `provider/model` id. It is empty by default: the adapter
// picks a matching model from the installed list (see models.mjs). `prices` overrides per-million-token prices for the savings
// estimate (see core/pricing.mjs); empty by default because OpenCode's catalog and models.dev cover most models.
export const OPENCODE_DEFAULTS = { model_map: {}, prices: {}, playbook_append: '.opencode/model-orchestrator/playbook.md' }

function readJson(p, invalid) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'))
  } catch (err) {
    // A missing file is normal. An existing file that does not parse must be reported, not swallowed.
    try { fs.statSync(p); invalid.push({ path: p, message: err.message }) } catch { /* absent */ }
    return undefined
  }
}

export function configHome() {
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'opencode')
}

export function configPaths(dir) {
  return {
    user: path.join(configHome(), 'model-orchestrator.json'),
    project: path.join(dir, '.opencode', 'model-orchestrator.json'),
    local: path.join(dir, '.opencode', 'model-orchestrator.local.json'),
  }
}

// `fast` and `haiku` name the same tier: a layer that sets one must also beat a lower layer that set the other.
function mergeLayer(cfg, layer) {
  const map = layer?.model_map
  if (!map || typeof map !== 'object' || Array.isArray(map)) return deepMerge(cfg, layer)
  const lower = { ...cfg.model_map }
  for (const alias of Object.keys(map)) {
    const twin = twinAlias(alias)
    if (twin && !Object.hasOwn(map, twin)) delete lower[twin]
  }
  return deepMerge({ ...cfg, model_map: lower }, layer)
}

// Precedence: plugin defaults < host defaults < user < project < local.
export function loadConfig(dir, { paths } = {}) {
  const p = paths || configPaths(dir)
  const invalid = []
  const user = readJson(p.user, invalid)
  const project = readJson(p.project, invalid)
  const local = p.local ? readJson(p.local, invalid) : undefined
  let cfg = deepMerge(DEFAULTS, OPENCODE_DEFAULTS)
  cfg = mergeLayer(cfg, user)
  cfg = mergeLayer(cfg, project)
  cfg = mergeLayer(cfg, local)
  return { cfg, sources: { user: user ? p.user : null, project: project ? p.project : null, local: local ? p.local : null }, invalid }
}

// The hooks run on every tool call; re-read only when one of the files changed. The stamp includes
// size and ctime so two writes inside one mtime tick are still noticed.
const cache = new Map()

export function loadConfigCached(dir) {
  const paths = configPaths(dir)
  let stamp = ''
  for (const p of [paths.user, paths.project, paths.local]) {
    try { const st = fs.statSync(p); stamp += `${st.mtimeMs}:${st.ctimeMs}:${st.size};` } catch { stamp += '0;' }
  }
  const hit = cache.get(dir)
  if (hit && hit.stamp === stamp) return hit.value
  const value = loadConfig(dir, { paths })
  cache.set(dir, { stamp, value })
  return value
}

/**
 * OpenCode presets may name an alias (resolved through `model_map` or the installed models) or a
 * `provider/model` id directly. Core validation only knows the aliases, so validate here.
 */
export function validateConfig(cfg) {
  const errors = []
  if (cfg.playbook !== undefined && !['short', 'full', 'off'].includes(cfg.playbook)) {
    errors.push('playbook: must be "short", "full", or "off"')
  }
  const presets = cfg.presets && typeof cfg.presets === 'object' && !Array.isArray(cfg.presets) ? cfg.presets : null
  if (!presets || !Object.hasOwn(presets, cfg.preset)) errors.push(`preset "${cfg.preset}" is not defined in presets`)
  for (const [name, p] of Object.entries(presets || {})) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) {
      errors.push(`presets.${name}: must be an object mapping roles to models`)
      continue
    }
    for (const [role, model] of Object.entries(p)) {
      if (!ROLES.includes(role)) { errors.push(`presets.${name}: unknown role "${role}"`); continue }
      if (model === 'off') continue
      if (typeof model !== 'string') { errors.push(`presets.${name}.${role}: must be a string, "off", or a provider/model id`); continue }
      if (MODEL_ALIASES.includes(model)) continue
      if (model.includes('/')) {
        if (!parseModelRef(model)) errors.push(`presets.${name}.${role}: "${model}" is not a valid provider/model id`)
        continue
      }
      errors.push(`presets.${name}.${role}: "${model}" must be one of ${MODEL_ALIASES.join(', ')}, "off", or a provider/model id`)
    }
  }
  const map = cfg.model_map && typeof cfg.model_map === 'object' ? cfg.model_map : {}
  for (const [alias, ref] of Object.entries(map)) {
    if (typeof ref !== 'string' || !parseModelRef(ref)) errors.push(`model_map.${alias}: "${ref}" must be a provider/model id`)
  }
  if (cfg.prices !== undefined && (!cfg.prices || typeof cfg.prices !== 'object' || Array.isArray(cfg.prices))) {
    errors.push('prices: must be an object mapping provider/model ids to { input, output, cache_read?, cache_write? }')
  } else {
    for (const [ref, r] of Object.entries(cfg.prices || {})) {
      if (!parseModelRef(ref)) { errors.push(`prices: "${ref}" is not a provider/model id`); continue }
      if (!normaliseRates(r)) errors.push(`prices.${ref}: needs non-negative numbers for input and output (USD per million tokens)`)
    }
  }
  return errors
}
