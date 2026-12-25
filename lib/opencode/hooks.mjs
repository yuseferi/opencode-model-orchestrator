// OpenCode tool hooks as pure functions: translate an `execute.before` / `execute.after` event into a
// decision the plugin can apply. Kept free of the plugin SDK so it can be unit-tested.
import { ROLES, activePreset } from '../core/config.mjs'
import {
  matchesAny, relToProject, blockedCommand, goModule, largeReadCheck,
  loopBlocked, recordCall, outsidePrefixes, unsafeOption, LOOP_WARNING, LOOP_BLOCK,
} from '../core/guards.mjs'
import { isCheckCommand, looksFailed, noteCheckResult } from '../core/signals.mjs'
import { upgradeRoles } from '../core/router.mjs'
import { resolveModel } from './models.mjs'
import { READ_ONLY_ROLES, shellPolicy } from './roles.mjs'

// Tools whose identical repeats are treated as a loop (OpenCode tool names).
const LOOP_TOOLS = new Set(['read', 'grep', 'glob', 'shell', 'webfetch', 'websearch'])
const ROLE_IDS = new Set(ROLES)
// Built-in OpenCode subagents. The plugin extends this with every agent whose mode is `subagent`.
export const DEFAULT_SUBAGENTS = new Set([...ROLES, 'explore', 'general'])

const inputOf = event => (event?.input && typeof event.input === 'object' ? event.input : {})
const readPath = input => String(input?.path ?? input?.filePath ?? '')
const stripRolePrefix = value => String(value || '').replace(/^model-orchestrator[/:]/, '')
const agentOf = event => stripRolePrefix(event?.agent)
const requestedAgent = input => stripRolePrefix(input?.agent ?? input?.subagent_type)
const commandOf = input => String(input?.command ?? '')
// Per-call model fields the subagent tool may carry; the agent's pinned model must win for roles.
const MODEL_FIELDS = ['model', 'modelID', 'providerID']
const withoutModel = (input, keep) => {
  if (keep) return input
  const out = { ...input }
  for (const k of MODEL_FIELDS) delete out[k]
  return out
}

/**
 * Normalize the host's shell result. OpenCode may put the command output under `output` (an object with
 * `output`/`exitCode`/`wallTimeSeconds`), under `content` (a string or text parts), and the exit code
 * under `metadata`. The shared `looksFailed` only knows the flat shape.
 */
export function shellShape(result) {
  if (!result || typeof result !== 'object') return result
  const nested = result.output && typeof result.output === 'object' ? result.output : {}
  const meta = result.metadata && typeof result.metadata === 'object' ? result.metadata : {}
  const parts = []
  if (typeof nested.output === 'string') parts.push(nested.output)
  if (typeof result.output === 'string') parts.push(result.output)
  if (typeof result.content === 'string') parts.push(result.content)
  if (Array.isArray(result.content)) for (const c of result.content) if (c?.type === 'text' && typeof c.text === 'string') parts.push(c.text)
  const exitCode = nested.exitCode ?? nested.exit_code ?? meta.exitCode ?? meta.exit_code ?? result.exitCode ?? result.exit_code
  return { ...result, ...meta, ...nested, output: parts.join('\n') || nested.output, exitCode }
}

/**
 * Decide a `tool.execute.before` call. Returns { deny?, input?, events }.
 * `models` is the resolved model per role, for the log.
 * `deny` is thrown by the plugin (OpenCode fails that one tool call with the message).
 */
export function beforeCall(event, { cfg, dir, state = {}, subagents = DEFAULT_SUBAGENTS, agentsDir, available, models } = {}) {
  const tool = String(event?.tool || '')
  const input = inputOf(event)
  const agent = agentOf(event)
  const isSubagent = subagents.has(agent)
  const g = cfg.guards || {}
  const events = []

  if (tool === 'subagent') {
    const requested = requestedAgent(input)
    const { name, preset } = activePreset(cfg)
    const modelOf = role => {
      const ref = models?.[role] || resolveModel(preset[role], cfg.model_map)
      return ref ? `${ref.providerID}/${ref.id}` : preset[role]
    }
    const canRoute = role => !available || available.has(role)
    if (ROLE_IDS.has(requested)) {
      if (preset[requested] === 'off') {
        const reason = `The ${requested} role is off in preset "${name}". Do this step yourself or switch the preset.`
        return { deny: reason, events: [{ event: 'guard_block', tool, agent: requested, reason }] }
      }
      if (!canRoute(requested)) {
        const reason = `The ${requested} role is not available in this session (not registered, or its model is missing). Do this step yourself; the user can run /mo-doctor.`
        return { deny: reason, events: [{ event: 'guard_block', tool, agent: requested, reason: 'role_unavailable' }] }
      }
      // The agent carries the preset model; a caller-supplied model would override it and leak cost.
      // Only the configured upgrade roles may keep one.
      const keepModel = upgradeRoles(cfg).includes(requested)
      return { input: { ...withoutModel(input, keepModel), agent: requested }, events: [{ event: 'spawn', requested_agent: requested, applied_agent: requested, applied_model: modelOf(requested), role: requested }] }
    }
    // Built-in search agent: same tier as scout unless the preset has scout off.
    if (requested === 'explore' && cfg.route_builtin_explore && preset.scout && preset.scout !== 'off') {
      if (!canRoute('scout')) return { events: [{ event: 'route_skipped', requested_agent: 'explore', target: 'scout', reason: 'target role unavailable' }] }
      return { input: { ...withoutModel(input, false), agent: 'scout' }, events: [{ event: 'spawn', requested_agent: 'explore', applied_agent: 'scout', applied_model: modelOf('scout'), role: 'scout' }] }
    }
    // Built-in general agent: otherwise it inherits the session model (often the expensive one).
    const gp = cfg.route_general_purpose
    if (requested === 'general' && ROLES.includes(gp) && preset[gp] && preset[gp] !== 'off') {
      if (!canRoute(gp)) return { events: [{ event: 'route_skipped', requested_agent: 'general', target: gp, reason: 'target role unavailable' }] }
      return { input: { ...withoutModel(input, false), agent: gp }, events: [{ event: 'spawn', requested_agent: 'general', applied_agent: gp, applied_model: modelOf(gp), role: gp }] }
    }
    return { events }
  }

  // The loop tracks the main conversation only; a subagent's identical call is not part of that loop.
  if (g.loop && !isSubagent && LOOP_TOOLS.has(tool) && loopBlocked(state, tool, input, 5)) {
    return { deny: LOOP_BLOCK, events: [{ event: 'guard_block', tool, agent, reason: 'loop' }] }
  }

  if (tool === 'read') {
    const rel = relToProject(dir, readPath(input))
    if (rel && !rel.startsWith('..') && matchesAny(rel, g.deny_generated)) {
      const reason = `model-orchestrator: ${rel} is generated or excluded for agents (guards.deny_generated). Regenerate it with the repo's generate target instead of reading it.`
      return { deny: reason, events: [{ event: 'guard_block', tool, agent, reason: 'generated' }] }
    }
    // The shunt applies to the main conversation only; scout and other subagents may read large files.
    if (!isSubagent && g.large_read_shunt) {
      const big = largeReadCheck(dir, { file_path: readPath(input), offset: input.offset, limit: input.limit }, g.large_read_shunt)
      if (big) return { deny: `model-orchestrator: ${big.reason}`, events: [{ event: 'guard_block', tool, agent, reason: 'large_read' }] }
    }
    return { events }
  }

  if (tool === 'shell') {
    const command = commandOf(input)
    // Read-only roles: only the shell prefixes their agent frontmatter lists.
    if (ROLE_IDS.has(agent) && READ_ONLY_ROLES.has(agent)) {
      const policy = shellPolicy(agent, agentsDir)
      const prefixes = policy.prefixes || []
      // Make a broken agent file visible once per session.
      if (policy.source === 'fallback') {
        const seen = (state.guard_fallback ||= [])
        if (!seen.includes(agent)) {
          seen.push(agent)
          events.push({ event: 'guard_fallback', role: agent, reason: 'agent frontmatter not readable; fallback prefixes used' })
        }
      }
      const bad = outsidePrefixes(command, prefixes)
      if (bad) {
        const reason = `model-orchestrator: ${agent} is read-only and may only run: ${prefixes.join(', ') || 'no shell commands'}. Not allowed: ${bad}.`
        return { deny: reason, events: [...events, { event: 'guard_block', tool, agent, reason: 'readonly' }] }
      }
      const opt = unsafeOption(command)
      if (opt) {
        const reason = `model-orchestrator: ${opt} writes files or runs programs, which read-only roles may not do. Print to stdout instead.`
        return { deny: reason, events: [...events, { event: 'guard_block', tool, agent, reason: 'unsafe_option' }] }
      }
    }
    const hit = blockedCommand(command, g.narrow_tests?.block, goModule(dir), dir, { workdir: input.workdir })
    if (hit) {
      const reason = `model-orchestrator: "${hit.seg}" runs the full suite (guards.narrow_tests). Run only the packages and tests you changed${/^go\b/.test(hit.pattern) ? ', e.g. go test ./path/to/pkg/... -run TestName' : ''}.`
      return { deny: reason, events: [...events, { event: 'guard_block', tool, agent, reason: 'full_suite' }] }
    }
  }

  return { events }
}

/** Decide a `tool.execute.after` call. Returns { warn?, events }. */
export function afterCall(event, { cfg, state = {}, subagents = DEFAULT_SUBAGENTS }) {
  const agent = agentOf(event)
  if (subagents.has(agent)) return { events: [] }

  const tool = String(event?.tool || '')
  const input = inputOf(event)
  const events = []
  state.calls = (state.calls || 0) + 1

  const ok = event?.status === 'completed' || (event?.status === undefined && event?.error === undefined)
  const result = ok ? event?.result : event?.error
  const shellOut = tool === 'shell' ? shellShape(result) : result

  const esc = cfg.escalation || {}
  if (esc.enabled !== false && tool === 'shell' && isCheckCommand(commandOf(input), esc.check_commands)) {
    const failed = !ok || looksFailed(shellOut)
    if (noteCheckResult(state, failed, esc.after_failures || 2)) {
      events.push({ event: 'escalation_hint', failed_checks: state.failed_checks, at_call: state.calls })
    }
  }

  if (cfg.guards?.loop && LOOP_TOOLS.has(tool) && ok) {
    // Hash only the command output and exit code: the host adds wall-clock metadata that changes each run.
    const response = tool === 'shell' && shellOut && typeof shellOut === 'object'
      ? { output: shellOut.output, exitCode: shellOut.exitCode }
      : result
    const runs = recordCall(state, tool, input, response)
    if (runs === 3) events.push({ event: 'loop_warning', at_call: state.calls })
    return { warn: runs === 3 ? LOOP_WARNING : undefined, events }
  }

  // Any other call (an edit, a failure, a spawn) breaks the streak: only truly consecutive repeats are a loop.
  delete state.loop
  return { events }
}
