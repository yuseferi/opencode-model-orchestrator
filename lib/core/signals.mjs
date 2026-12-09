// Host-neutral session signals for the HUD and the log: cache rebuilds, failing checks (escalation hint),
// context-window use. Transcript parsing is adapter-specific.
const STANDARD_WINDOW = 200000
const LONG_WINDOW = 1000000

/**
 * How full the context is after the newest request: everything sent (uncached + cache read + cache write).
 * The window is config `context_window`; without it 200k, or 1M from the first request larger than 200k
 * on (only long-context models accept that), kept for the rest of the session. Returns { tokens, window, pct } or null.
 */
export function contextUsage(usage, configured, previousWindow) {
  if (!usage) return null
  const tokens = (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0)
  if (!tokens) return null
  // Sticky: once a session has used the 1M window, later smaller requests (e.g. after compaction) stay on it.
  const seen = Number(previousWindow) === LONG_WINDOW || tokens > STANDARD_WINDOW
  const window = Number(configured) > 0 ? Number(configured) : seen ? LONG_WINDOW : STANDARD_WINDOW
  return { tokens, window, pct: Math.min(100, Math.round((tokens / window) * 100)) }
}

/** A cache rebuild ("bust"): the request wrote a large prefix to the cache and read little of it,
 * after the session was already under way. Happens after a model switch, an edited earlier message,
 * or a cache that expired while idle.
 */
export function detectCacheBust(usage, { minWriteTokens = 20000 } = {}) {
  if (!usage) return null
  const write = usage.cache_creation_input_tokens || 0
  const read = usage.cache_read_input_tokens || 0
  if (write < minWriteTokens || read >= write) return null
  return { write, read }
}

export function noteCacheBust(state, usage, opts) {
  if (!usage || state.cache_last_id === usage.id) return null
  state.cache_last_id = usage.id
  // The first requests of a session always write the cache; only count later rebuilds.
  if ((state.calls || 0) < 3) return null
  const bust = detectCacheBust(usage, opts)
  if (!bust) return null
  state.cache_busts = (state.cache_busts || 0) + 1
  state.cache_bust = { ...bust, at_call: state.calls || 0, model: usage.model || null }
  return state.cache_bust
}

export const DEFAULT_CHECK_COMMANDS = [
  '\\bgo (test|build|vet)\\b', '\\bmake (test|build|lint)', '\\b(npm|pnpm|yarn) (run )?(test|build)\\b',
  '\\bpytest\\b', '\\bcargo (test|build)\\b', '\\bgradle\\w* (test|build)\\b', '\\bmvn\\b.*\\b(test|verify)\\b',
]

// A bad pattern in escalation.check_commands is skipped, never thrown inside the state update.
export function isCheckCommand(cmd, patterns = DEFAULT_CHECK_COMMANDS) {
  return (Array.isArray(patterns) ? patterns : DEFAULT_CHECK_COMMANDS).some(p => {
    try { return new RegExp(p).test(String(cmd || '')) } catch { return false }
  })
}

/** Best-effort failure detection from a Bash tool response (shape varies by version). */
export function looksFailed(response) {
  if (response == null) return false
  if (typeof response === 'object') {
    if (response.is_error === true || response.isError === true || response.interrupted === true) return true
    const code = response.exit_code ?? response.exitCode ?? response.returnCode
    if (typeof code === 'number') return code !== 0
  }
  const text = typeof response === 'string' ? response
    : [response.stdout, response.stderr, response.output, response.content].filter(x => typeof x === 'string').join('\n')
  return /^(FAIL\b|--- FAIL|panic: )|exit status [1-9]|\bbuild failed\b|^E\s+\w+Error|^error(\[E\d+\])?:/m.test(text)
}

/**
 * Count failing build/test runs in a row in the main session. Returns true exactly when the count
 * reaches the threshold (the moment to surface the architect rule). A passing check resets it.
 */
export function noteCheckResult(state, failed, threshold = 2) {
  if (!failed) { state.failed_checks = 0; return false }
  state.failed_checks = (state.failed_checks || 0) + 1
  return state.failed_checks === threshold
}
