// Small cross-process lock used by the state and log writers. No host dependency.
import fs from 'node:fs'

const sleepBuf = new Int32Array(new SharedArrayBuffer(4))
const sleep = ms => Atomics.wait(sleepBuf, 0, 0, ms)

/**
 * Run fn while holding a lock file. Waits at most ~1 s and breaks locks older than 5 s (a crashed
 * writer). If it still can't lock it runs anyway (fail open), unless `required`: then fn is skipped and
 * undefined returned, for work that is unsafe without the lock (rewriting the log).
 */
export function withLock(lock, fn, { required = false, nonBlocking = false } = {}) {
  let fd = null
  if (nonBlocking) {
    // Long-running hosts (the OpenCode server) must not block their event loop: try once.
    try { fd = fs.openSync(lock, 'wx') } catch { return required ? undefined : fn() }
  } else {
    for (let i = 0; i < 100 && fd === null; i++) {
      try { fd = fs.openSync(lock, 'wx') } catch {
        // Break a stale lock by renaming it to a unique name first: only one waiter wins the rename.
        // Two waiters can both see the old lock as stale, and the slower one may then rename the fresh lock
        // the faster one just took. So check what was taken: if it is fresh, put it back (an exclusive create
        // fails if a newer lock already exists; works on every platform, unlike a hard link) and keep waiting.
        try {
          if (Date.now() - fs.statSync(lock).mtimeMs > 5000) {
            const stale = `${lock}.${process.pid}.${Date.now()}`
            fs.renameSync(lock, stale)
            if (Date.now() - fs.statSync(stale).mtimeMs <= 5000) { try { fs.closeSync(fs.openSync(lock, 'wx')) } catch { /* a newer lock exists */ } }
            fs.rmSync(stale, { force: true })
          }
        } catch { /* someone else broke it */ }
        sleep(10)
      }
    }
  }
  if (fd === null && required) return undefined
  try {
    return fn()
  } finally {
    if (fd !== null) { fs.closeSync(fd); fs.rmSync(lock, { force: true }) }
  }
}
