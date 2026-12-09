// OpenCode subagent token telemetry. The server does not log token totals for child sessions, but
// every execution ends with a session.execution.* event and ctx.session.get returns the child's
// cumulative tokens/cost. Record that as a subagent_stop event so the savings report can price it.
import { ROLES } from '../core/config.mjs'
import { logEvent } from './session.mjs'
import { priceFor } from '../core/pricing.mjs'
import path from 'node:path'

const TERMINAL = [
  'session.execution.succeeded',
  'session.execution.failed',
  'session.execution.interrupted',
]
const MO_ROLES = new Set(ROLES)
const RETRY_MS = 250

const unwrap = (value, key) => (value && typeof value === 'object' && key in value ? value[key] : value)
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

/** 'model-orchestrator/builder' or 'model-orchestrator:builder' → 'builder'. */
export function agentName(agent) {
  return String(agent || 'subagent').replace(/^model-orchestrator[/:]/, '')
}

/** Session.Info tokens → the priced shape the log and pricing module use (reasoning is output). */
export function tokenTotals(info) {
  const t = info?.tokens || {}
  const cache = t.cache || {}
  return {
    input: Number(t.input) || 0,
    output: (Number(t.output) || 0) + (Number(t.reasoning) || 0),
    cache_read: Number(cache.read) || 0,
    cache_write: Number(cache.write) || 0,
  }
}

export function hasTokens(t) {
  return !!(t && (t.input || t.output || t.cache_read || t.cache_write))
}

/**
 * A subagent_stop log record from a child session's final Session.Info. Returns null when the
 * entry has no model or no usable tokens, so a zero-usage child adds nothing to the log.
 * `book` is the price book (see core/pricing.mjs); the child's and the parent's rates are stored on the
 * record, so reports can price any provider later without the model catalog.
 */
export function stopRecord({ parentID, agent, info, parentModel, book = {} }) {
  const tokens = tokenTotals(info)
  if (!parentID || !info?.id || !info?.model || !hasTokens(tokens)) return null
  const model = `${info.model.providerID}/${info.model.id}`
  return {
    event: 'subagent_stop',
    session_id: parentID,
    agent_type: `model-orchestrator:${agentName(agent)}`,
    agent_id: info.id,
    session_model: parentModel || null,
    models: { [model]: tokens },
    rates: { [model]: priceFor(model, book) },
    session_rates: parentModel ? priceFor(parentModel, book) : null,
    cost: Number(info.cost) || 0,
    source: 'opencode',
  }
}

/**
 * Subscribe to terminal execution events and log one subagent_stop per child session. Returns a
 * cleanup that closes the subscription. Any failure is logged and never breaks a session.
 */
/** `getBook(refs)` returns (or resolves to) the current price book, pricing the given model refs if possible. */
export function trackUsage(ctx, dir, getBook = () => ({})) {
  const abort = new AbortController()
  const logged = new Set()
  const parents = new Map()

  const getSession = async (sessionID) => unwrap(await ctx.session.get({ sessionID }), 'data')
  const parentModel = async (parentID) => {
    if (!parentID) return null
    if (parents.has(parentID)) return parents.get(parentID)
    let model = null
    try {
      const parent = await getSession(parentID)
      if (parent?.model) model = `${parent.model.providerID}/${parent.model.id}`
    } catch { /* baseline remains unknown */ }
    parents.set(parentID, model)
    return model
  }

  ;(async () => {
    try {
      for await (const event of ctx.event.subscribe({ types: TERMINAL, signal: abort.signal })) {
        const id = event?.data?.sessionID
        if (!id || logged.has(id)) continue
        try {
          let info = await getSession(id)
          if (!info?.parentID) continue // main session, not a subagent
          // Every project's server subscribes to the same live event stream. Only record a child
          // whose session belongs to this plugin's project, or each log would duplicate the others.
          const childDir = info.location?.directory || event?.location?.directory
          if (childDir && path.resolve(childDir) !== path.resolve(dir)) continue
          if (!hasTokens(tokenTotals(info))) {
            // The terminal event can arrive a tick before the final token write.
            await delay(RETRY_MS)
            info = await getSession(id)
          }
          const parent = await parentModel(info.parentID)
          const child = info.model ? `${info.model.providerID}/${info.model.id}` : null
          const record = stopRecord({
            parentID: info.parentID,
            agent: info.agent,
            info,
            parentModel: parent,
            book: await getBook([child, parent].filter(Boolean)),
          })
          if (!record) continue
          logged.add(id)
          logEvent(dir, record)
        } catch (err) {
          logEvent(dir, { event: 'hook_error', hook: 'usage', session_id: id, message: String(err?.message || err) })
        }
      }
    } catch (err) {
      if (!abort.signal.aborted) logEvent(dir, { event: 'hook_error', hook: 'usage_subscribe', message: String(err?.message || err) })
    }
  })()

  return () => abort.abort()
}

export { MO_ROLES }
