// The OpenCode TUI HUD, as pure data: the plugin's TUI part turns these segments into styled spans.
// It reads the session graph OpenCode already keeps (subagent sessions carry their agent and model),
// so the line stays correct even when the server plugin is not loaded or the state file is cold.
//
// Each segment is { text, tone, role? }. Separators are segments too, so the renderer only maps a tone
// to a style. Tones: pill, preset, sep, space, active, role, model, provider, good, muted, warn.
import { ROLES } from '../core/config.mjs'
import { costAt, familyOf, priceFor } from '../core/pricing.mjs'

const ROLE_NAMES = new Set(ROLES)

// Single-cell glyphs that render in default macOS/Linux terminal fonts (no Nerd Font needed).
export const ROLE_ICONS = { scout: '◎', builder: '▣', architect: '◈', reviewer: '✔' }
export const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

const PROVIDER_SHORT = {
  'amazon-bedrock': 'bedrock',
  'opencode-go': 'go',
  'claude-code': 'claude',
  'google-vertex': 'vertex',
}

/** 'model-orchestrator/scout' or 'model-orchestrator:scout' → 'scout'. */
export function roleOf(agent) {
  return String(agent || '').replace(/^model-orchestrator[/:]/, '') || 'agent'
}

/** A concrete model id as the HUD should name it: a family alias when known, otherwise a short id. */
export function modelLabel(model) {
  const id = typeof model === 'string' ? model : model?.id
  if (!id) return 'inherit'
  const family = familyOf(id)
  if (family) return family
  const tail = String(id).split('/').pop().replace(/^(?:[a-z]{2}\.)?anthropic\./, '')
  return tail.length > 22 ? `${tail.slice(0, 21)}…` : tail
}

/** 'amazon-bedrock' → 'bedrock'. Empty when unknown, so the tag is simply left out. */
export function providerLabel(model) {
  const id = typeof model === 'object' ? model?.providerID : ''
  if (!id) return ''
  return PROVIDER_SHORT[id] || String(id)
}

const updatedAt = s => Number(s?.time?.updated ?? s?.updated ?? 0)

/** { providerID, id } → 'provider/id' (or the bare id when the provider is unknown); '' when absent. */
export function modelRef(model) {
  if (typeof model === 'string') return model
  if (!model?.id) return ''
  return model.providerID ? `${model.providerID}/${model.id}` : model.id
}

/**
 * Split the session family into subagent sessions. `root` is never an agent, even when the main
 * session itself has an agent set. Sessions without an agent are ignored: they are not subagents.
 */
export function subagents(sessions, rootID) {
  return (Array.isArray(sessions) ? sessions : [])
    .filter(s => s && s.id && s.id !== rootID && s.agent)
    .map(s => ({
      id: s.id,
      role: roleOf(s.agent),
      model: modelLabel(s.model),
      provider: providerLabel(s.model),
      running: s.status === 'running',
      at: updatedAt(s),
      modelID: s.model?.id || '',
      modelRef: modelRef(s.model),
      tokens: tokenTotals(s),
    }))
}

/** Session.Info tokens in the pricing shape; reasoning is billed as output. */
export function tokenTotals(s) {
  const t = s?.tokens || {}
  const cache = t.cache || {}
  return {
    input: Number(t.input) || 0,
    output: (Number(t.output) || 0) + (Number(t.reasoning) || 0),
    cache_read: Number(cache.read) || 0,
    cache_write: Number(cache.write) || 0,
  }
}

/**
 * What routing saved in this session: MO subagents' tokens priced on their own model versus on the
 * main session's model. `book` is the price book the server plugin writes from OpenCode's model
 * catalog (any provider); without it only Claude models are priced. Null when the main model has no
 * price or no subagent could be priced, so the bar never claims a saving it cannot compute.
 */
export function routingSavings(agents, parentModel, book = {}) {
  const base = priceFor(modelRef(parentModel), book)
  if (!base) return null
  let routed = 0
  let baseline = 0
  let priced = 0
  for (const a of Array.isArray(agents) ? agents : []) {
    if (!ROLE_NAMES.has(a.role) || !a.tokens) continue
    const actual = costAt(priceFor(a.modelRef || a.modelID, book), a.tokens)
    const would = costAt(base, a.tokens)
    if (actual === null || would === null) continue
    routed += actual
    baseline += would
    priced++
  }
  if (!priced) return null
  return { routed, baseline, saved: baseline - routed }
}

/** Running subagents grouped by role, model and provider, in the order the sessions were created. */
export function runningGroups(agents) {
  const groups = new Map()
  for (const a of Array.isArray(agents) ? agents : []) {
    if (!a.running) continue
    const k = `${a.role}|${a.model}|${a.provider || ''}`
    if (!groups.has(k)) groups.set(k, { role: a.role, model: a.model, provider: a.provider || '', n: 0 })
    groups.get(k).n++
  }
  return [...groups.values()]
}

/** The most recently active subagent, running or finished. */
export function lastAgent(agents) {
  return (Array.isArray(agents) ? agents : [])
    .filter(a => a && a.role)
    .sort((a, b) => b.at - a.at)[0] || null
}

const SEP = { text: '  │  ', tone: 'sep' }
const SPACE = { text: ' ', tone: 'space' }
const iconOf = role => ROLE_ICONS[role] || '●'
const known = role => (ROLE_NAMES.has(role) ? role : undefined)

function brand(presetName) {
  return [{ text: ' ◆ MO ', tone: 'pill' }, SPACE, { text: presetName || 'standard', tone: 'preset' }]
}

function route(agent, { running = false, frame = 0, prefix = '' } = {}) {
  const role = known(agent.role)
  const out = []
  if (running) out.push({ text: `${SPINNER[frame % SPINNER.length]} `, tone: 'active', role })
  out.push({ text: `${iconOf(agent.role)} ${prefix}${agent.role}`, tone: running ? 'active' : 'role', role })
  out.push({ text: ` ${agent.model}`, tone: 'model' })
  if (agent.provider) out.push({ text: `·${agent.provider}`, tone: 'provider' })
  if (agent.n > 1) out.push({ text: ` ×${agent.n}`, tone: 'active', role })
  return out
}

/** Rounded percentage saved versus the main-model baseline; null when too small to be meaningful. */
export function savingsPct(savings) {
  if (!savings || !(savings.baseline > 0.005)) return null
  const pct = Math.round((savings.saved / savings.baseline) * 100)
  return pct === 0 ? null : pct
}

/**
 * Segments for the composer line. `savings` comes from routingSavings(); `errors` is the number of
 * config problems; `unresolved` lists roles without a usable model; `frame` advances the spinner while subagents run.
 */
export function hudParts(presetName, { agents = [], savings = null, errors = 0, unresolved = [], frame = 0 } = {}) {
  const parts = brand(presetName)
  const running = runningGroups(agents)
  const finished = agents.filter(a => !a.running).length

  parts.push(SEP)
  if (running.length) {
    running.forEach((g, i) => {
      if (i > 0) parts.push({ text: '   ', tone: 'space' })
      parts.push(...route(g, { running: true, frame }))
    })
  } else {
    const last = lastAgent(agents)
    if (last) parts.push(...route(last, { prefix: 'last ' }))
    else if (!unresolved.length) parts.push({ text: '● ready', tone: 'good' })
    else parts.push({ text: '○ partly routed', tone: 'muted' })
  }

  if (finished) parts.push(SEP, { text: `✓ ${finished} done`, tone: 'good' })
  // The session total is already in OpenCode's footer; show what only MO knows: the routing saving.
  // A percentage of what the same subagent work would have cost on the main model.
  const pct = savingsPct(savings)
  if (pct !== null) {
    parts.push(SEP, pct >= 0
      ? { text: `▼ ${pct}% cheaper · subagents`, tone: 'saved' }
      : { text: `▲ ${-pct}% extra · subagents`, tone: 'warn' })
  }
  if (unresolved.length) parts.push(SEP, { text: `⚠ ${unresolved.length} ${unresolved.length === 1 ? 'role' : 'roles'} without a model · /mo-doctor`, tone: 'warn' })
  if (errors > 0) parts.push(SEP, { text: `⚠ ${errors} config`, tone: 'warn' })
  return parts
}

/** Home-screen chip: the brand pill and preset, so the plugin is visible before a session exists. */
export function hudChip(presetName, { errors = 0, unresolved = [] } = {}) {
  const parts = brand(presetName)
  const problems = errors + unresolved.length
  if (problems > 0) parts.push(SPACE, { text: `⚠ ${problems}`, tone: 'warn' })
  return parts
}

/** Whether any subagent runs, so the renderer only ticks the spinner when it is visible. */
export function isRunning(agents) {
  return (Array.isArray(agents) ? agents : []).some(a => a && a.running)
}

/** Plain text, for tests and logs. */
export function hudLine(presetName, input) {
  return hudParts(presetName, input).map(p => p.text).join('')
}
