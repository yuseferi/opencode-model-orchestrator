// Host-neutral configuration model: defaults, deep merge, preset resolution and validation.
// Paths, file loading and environment are the adapter's job (see lib/opencode/config.mjs).

export const ROLES = ['scout', 'builder', 'architect', 'reviewer']
// Presets name a tier. The Claude family names are the original aliases and keep working: each one is
// the twin of a tier, so a `model_map` written with either name applies to both.
export const TIER_FAMILY = Object.freeze({ fast: 'haiku', balanced: 'sonnet', deep: 'opus' })
export const MODEL_ALIASES = [...Object.keys(TIER_FAMILY), 'haiku', 'sonnet', 'opus', 'fable']

/** The other name of a tier: 'fast' ↔ 'haiku', 'balanced' ↔ 'sonnet', 'deep' ↔ 'opus'; undefined otherwise. */
export function twinAlias(alias) {
  if (Object.hasOwn(TIER_FAMILY, alias)) return TIER_FAMILY[alias]
  return Object.keys(TIER_FAMILY).find(t => TIER_FAMILY[t] === alias)
}

export const DEFAULTS = Object.freeze({
  preset: 'standard',
  presets: {
    eco: { scout: 'fast', builder: 'fast', architect: 'balanced', reviewer: 'off' },
    standard: { scout: 'fast', builder: 'balanced', architect: 'deep', reviewer: 'fast' },
    max: { scout: 'balanced', builder: 'balanced', architect: 'deep', reviewer: 'balanced' },
  },
  disabled_agents: [],
  playbook: 'short',
  memory_dir: 'agent-memory',
  route_builtin_explore: true,
  route_general_purpose: 'builder',
  router: { explicit_allow: false, upgrade_roles: ['architect'] },
  guards: {
    loop: true,
    deny_generated: [],
    narrow_tests: { block: ['go test ./...'] },
    large_read_shunt: false,
  },
  handoff: { calls_threshold: 200 },
  escalation: { enabled: true, after_failures: 2 },
  hud: true,
})

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v) }

export function deepMerge(base, over) {
  if (!isObj(over)) return base
  const out = { ...base }
  for (const [k, v] of Object.entries(over)) {
    if (k.startsWith('$')) continue
    out[k] = isObj(v) && isObj(base[k]) ? deepMerge(base[k], v) : v
  }
  return out
}

/** The file the active value of `preset` comes from, for messages. */
export function configSource(sources) {
  return sources.local || sources.project || sources.user || 'plugin defaults'
}

export function activePreset(cfg) {
  const name = cfg.presets && Object.hasOwn(cfg.presets, cfg.preset) ? cfg.preset : 'standard'
  const preset = { ...DEFAULTS.presets.standard, ...(cfg.presets?.[name] || {}) }
  for (const r of Array.isArray(cfg.disabled_agents) ? cfg.disabled_agents : []) preset[r] = 'off'
  return { name, preset }
}

export function validateConfig(cfg) {
  const errors = []
  if (!cfg.presets || !Object.hasOwn(cfg.presets, cfg.preset)) errors.push(`preset "${cfg.preset}" is not defined in presets`)
  for (const [name, p] of Object.entries(cfg.presets || {})) {
    for (const [role, model] of Object.entries(p)) {
      if (!ROLES.includes(role)) errors.push(`presets.${name}: unknown role "${role}"`)
      else if (model !== 'off' && !MODEL_ALIASES.includes(model)) {
        errors.push(`presets.${name}.${role}: "${model}" must be one of the model aliases ${MODEL_ALIASES.join(', ')} or "off"`)
      }
    }
  }
  return errors
}
