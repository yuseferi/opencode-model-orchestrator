// Handoff policy shared by every host: when a pending note loads on its own, how long the "waiting" message
// shows, and the text a session receives. File locations and claiming live in each adapter (lib/opencode).

// "/handoff, then /clear" happens within minutes; an older note waits for /resume.
export const AUTOLOAD_MS = 30 * 60 * 1000
// After this the "note is waiting" message stops; /resume still loads the note.
export const NOTICE_MS = 7 * 24 * 60 * 60 * 1000

/** What a starting session does with a pending note written at `since`: 'load', 'notice' or 'none'. */
export function pendingAction({ since, afterClear, now = Date.now() }) {
  if (afterClear && now - since <= AUTOLOAD_MS) return 'load'
  return now - since <= NOTICE_MS ? 'notice' : 'none'
}

/** midSession: loaded on purpose (/resume) into a session that may already have its own work. */
export function handoffContext(note, { midSession = false } = {}) {
  // The note is plain file text: strip anything shaped like the wrapper tag, so it can't close the block early.
  const safe = String(note).replace(/<\s*\/?\s*handoff-from-previous-session\b[^>]*>/gi, '')
  const how = midSession
    ? 'Continue the work from this handoff; re-read files only as needed.'
    : 'Continue from this handoff. It replaces the earlier conversation; re-read files only as needed.'
  return `<handoff-from-previous-session>\n${safe}\n</handoff-from-previous-session>\n${how}`
}

/** "14:05", or "2026-12-07 14:05" when not today (local time). */
export function noteTime(ms, now = Date.now()) {
  const d = new Date(ms)
  const pad = n => String(n).padStart(2, '0')
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  return new Date(now).toDateString() === d.toDateString() ? hm : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`
}
