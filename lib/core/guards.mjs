// Guards: backup deny for generated files, narrow-test blocks, large-read shunt, loop guard.
import fs from 'node:fs'
import path from 'node:path'
import { hash } from './hash.mjs'

// ---------- glob matching (supports **, *, ? and {a,b})
// macOS and Windows file systems are case-insensitive by default, so `Vendor/x.go` is the same file as `vendor/x.go`.
const CASE_INSENSITIVE = process.platform === 'darwin' || process.platform === 'win32'

/** Expand `{a,b}` alternatives (nested braces too): `**\/*.{pb,gen}.go` → two globs. */
export function expandBraces(glob) {
  const m = glob.match(/\{([^{}]*)\}/)
  if (!m) return [glob]
  return m[1].split(',').flatMap(alt => expandBraces(glob.slice(0, m.index) + alt + glob.slice(m.index + m[0].length)))
}

export function globToRegExp(glob, { ignoreCase = CASE_INSENSITIVE } = {}) {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++
        if (glob[i + 1] === '/') { i++; re += '(?:.*/)?' } else re += '.*'
      } else re += '[^/]*'
    } else if (c === '?') re += '[^/]'
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`, ignoreCase ? 'i' : '')
}

export function matchesAny(relPath, globs, opts) {
  const p = relPath.split(path.sep).join('/').replace(/^\.\//, '')
  return (globs || []).flatMap(g => expandBraces(String(g).replace(/^\.\//, ''))).some(g => globToRegExp(g, opts).test(p))
}

/** Path relative to the project, resolving symlinks on both sides (`/tmp/x` vs `/private/tmp/x` on macOS). */
export function relToProject(proj, filePath) {
  if (!filePath) return ''
  const abs = path.isAbsolute(filePath) ? filePath : path.join(proj, filePath)
  const real = p => { try { return fs.realpathSync(p) } catch { return p } }
  let rel = path.relative(real(proj), real(abs))
  // A file that doesn't exist yet can't be resolved; fall back to the plain spelling.
  if (rel.startsWith('..')) rel = path.relative(proj, abs)
  return rel
}

// ---------- shell command checks
// Prefixes that run the next word as the command.
const WRAPPERS = new Set(['env', 'sudo', 'time', 'nice', 'nohup', 'command', 'exec', 'builtin', '{', '!'])
const SHELLS = /^(ba|z|da|k)?sh$/

/**
 * Split a shell command into simple commands (arrays of words), with quotes removed. Separators:
 * && || ; | & newlines, parentheses and backticks. `$(…)` / backticks inside double quotes and
 * `bash -c "…"` scripts are checked too, so wrapping a command doesn't hide it.
 */
export function commandSegments(cmd, depth = 0) {
  const src = String(cmd || '')
  const out = []
  let seg = [], tok = '', has = false, q = null
  const word = () => { if (has) seg.push(tok); tok = ''; has = false }
  const end = () => { word(); if (seg.length) out.push(seg); seg = [] }
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (q) {
      if (c === q) q = null
      else if (c === '\\' && q === '"' && i + 1 < src.length) tok += src[++i]
      else tok += c
      continue
    }
    if (c === "'" || c === '"') { q = c; has = true; continue }
    if (c === '\\' && i + 1 < src.length) { tok += src[++i]; has = true; continue }
    if (c === ' ' || c === '\t') { word(); continue }
    if (';&|\n()`'.includes(c)) { end(); continue }
    tok += c; has = true
  }
  end()
  if (depth < 3) {
    for (const inner of substitutions(src)) out.push(...commandSegments(inner, depth + 1))
    for (const s of [...out]) {
      const w = commandWords(s)
      const ci = w.indexOf('-c')
      if (w.length && SHELLS.test(path.basename(w[0])) && ci > 0 && w[ci + 1]) out.push(...commandSegments(w[ci + 1], depth + 1))
    }
  }
  return out
}

/**
 * Quote-aware scan of a shell command, as bash reads it: single quotes are literal everywhere except
 * inside double quotes (where `'` is just a character), `$(…)` and backticks run unquoted and inside
 * double quotes, `<(…)`/`>(…)` only unquoted. Returns the outermost substitution bodies (balanced parens;
 * the caller recurses for nested ones), whether a process substitution occurs, and the text outside quotes.
 */
export function shellScan(src) {
  const subs = []
  let procSub = false, unquoted = '', sq = false, dq = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (sq) { if (c === "'") sq = false; continue }
    if (c === '\\') { i++; continue }
    // ANSI-C quoting: $'…', where a backslash escapes the next character (\' does not end it).
    if (!dq && c === '$' && src[i + 1] === "'") {
      let j = i + 2
      for (; j < src.length && src[j] !== "'"; j++) if (src[j] === '\\') j++
      i = j
      continue
    }
    if (!dq && c === "'") { sq = true; continue }
    if (c === '"') { dq = !dq; continue }
    if (c === '`') {
      const j = src.indexOf('`', i + 1)
      subs.push(src.slice(i + 1, j === -1 ? src.length : j))
      i = j === -1 ? src.length : j
      continue
    }
    if ((c === '$' || (!dq && (c === '<' || c === '>'))) && src[i + 1] === '(') {
      if (c !== '$') procSub = true
      let d = 0, j = i + 1
      for (; j < src.length; j++) {
        if (src[j] === '\\') { j++; continue }
        if (src[j] === '(') d++
        else if (src[j] === ')' && --d === 0) break
      }
      subs.push(src.slice(i + 2, j))
      i = j
      continue
    }
    if (!dq) unquoted += c
  }
  return { subs, procSub, unquoted }
}

export function substitutions(src) {
  return shellScan(src).subs
}

// Wrapper options that take a value, so the value is not mistaken for the command (`nice -n 10 go test`).
const WRAPPER_VALUE_OPTS = {
  env: ['-u', '--unset', '-C', '--chdir'],
  nice: ['-n', '--adjustment'],
  sudo: ['-u', '--user', '-g', '--group', '-h', '--host', '-p', '--prompt', '-C', '--close-from', '-U', '--other-user', '-r', '--role', '-t', '--type', '-D', '--chdir'],
  time: ['-f', '--format', '-o', '--output'],
}

/** The words of a simple command from the command word on: drops `VAR=x`, `env`/`sudo`/`time`/`nice` (and their options), `{`. */
export function commandWords(seg) {
  let i = 0
  while (i < seg.length) {
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(seg[i])) { i++; continue }
    if (WRAPPERS.has(seg[i])) {
      const takesValue = WRAPPER_VALUE_OPTS[seg[i]] || []
      i++
      while (i < seg.length && seg[i].startsWith('-')) {
        const opt = seg[i]
        // env -S "go test ./...": the split string is the command.
        if (opt === '-S' || opt === '--split-string') return commandWords([...String(seg[i + 1] || '').split(/\s+/).filter(Boolean), ...seg.slice(i + 2)])
        i += takesValue.includes(opt) ? 2 : 1
      }
      continue
    }
    break
  }
  return seg.slice(i)
}

/** Kept for callers that want plain strings. */
export function segments(cmd) {
  return commandSegments(cmd).map(s => s.join(' '))
}

/**
 * True when a `go test` command targets the whole module: `./...`, `...`, `all` or `<module>/...`.
 * `scoped`: an earlier `cd` (or `-C <dir>`) moved into a subdirectory, so `./...` covers only that subtree.
 * Accepts a word array or a string.
 */
export function isFullGoTest(seg, module, scoped = false, proj = null, base = proj) {
  const w = commandWords(Array.isArray(seg) ? seg : commandSegments(seg)[0] || [])
  if (w[0] !== 'go' || w[1] !== 'test') return false
  const args = w.slice(2)
  const ci = args.findIndex(a => a === '-C' || a.startsWith('-C='))
  if (ci !== -1) {
    // -C scopes ./... only when it names an existing subdirectory strictly inside the repo
    // (`-C /abs/path/to/repo` or `-C sub/..` is still the whole suite). Resolve from `base`
    // (the shell workdir) but keep the containment boundary at the repository root.
    const dir = args[ci] === '-C' ? args[ci + 1] : args[ci].slice(3)
    scoped = !!dir && !!proj && isStrictSubdir(proj, path.resolve(base || proj, dir))
  }
  return args.some(t => t === 'all' || (!scoped && (t === './...' || t === '...')) || (module && t === `${module}/...`))
}

/**
 * For a `cd <dir>` segment: the directory it reaches and whether it stays strictly inside `root`.
 * `null` when the segment is not a cd. `cwd` is the directory the previous cd reached (or the shell
 * workdir), so successive cds are tracked instead of each resolving against the initial directory.
 */
function cdTarget(words, cwd, root) {
  if (words[0] !== 'cd') return null
  if (words.length !== 2 || !cwd) return { abs: cwd, inside: false }
  const abs = path.resolve(cwd, words[1])
  if (!root) return { abs, inside: false }
  let inside = false
  try {
    const rel = path.relative(root, abs)
    inside = !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) && fs.statSync(abs).isDirectory()
  } catch { inside = false }
  return { abs, inside }
}

/** True when dir (relative to proj, or absolute) is an existing directory strictly inside proj, symlinks resolved. */
function isStrictSubdir(proj, dir) {
  if (!proj) return false
  try {
    const root = fs.realpathSync(proj)
    const abs = fs.realpathSync(path.resolve(proj, dir))
    const rel = path.relative(root, abs)
    return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) && fs.statSync(abs).isDirectory()
  } catch { return false }
}

export function goModule(proj) {
  try {
    const m = fs.readFileSync(path.join(proj, 'go.mod'), 'utf8').match(/^module\s+(\S+)/m)
    return m ? m[1] : null
  } catch { return null }
}

// The command word plus its non-flag arguments: `make -j4 test-unit` → make test-unit.
const withoutFlags = w => [w[0], ...w.slice(1).filter(a => !a.startsWith('-'))]

// Options of common test runners that select a part of the suite, in their `--option=value` form.
const NARROWING = /^--?(?:grep|fgrep|testNamePattern|testPathPatterns?|test-name-pattern|filter|project|selectProjects|workspace|package|shard|changed|changedSince|lf|last-failed|onlyChanged|ignore|deselect)(?:=|$)/

// `npm test > out.txt` and `npm test 2>&1` (which splits at `&`) still run everything.
const withoutRedirects = w => w.filter((x, i) => !/^\d*[<>]/.test(x) && !/^\d*(?:>>?|<)$/.test(w[i - 1] || ''))

export function blockedCommand(cmd, blockList, module, proj, { workdir } = {}) {
  // A shell `workdir` inside the repo scopes `./...` like a leading `cd` (OpenCode passes workdir
  // separately). Track the directory reached by each `cd` so successive `cd ..` commands cannot
  // silently walk back to the repository root while `scoped` stays true.
  const scopedWorkdir = !!workdir && isStrictSubdir(proj, workdir)
  let cwd = scopedWorkdir ? path.resolve(proj, workdir) : proj
  let scoped = scopedWorkdir
  // Segments lose subshell boundaries, so a `cd` inside `( … )` could wrongly scope a later root-level
  // command (`(cd sub); go test ./...`). With any parenthesis outside quotes, `cd` never scopes.
  const subshell = /[()]/.test(shellScan(String(cmd || '')).unquoted)
  for (const seg of commandSegments(cmd)) {
    const w = commandWords(seg)
    if (!w.length) continue
    const cd = cdTarget(w, cwd, proj)
    if (cd) {
      if (subshell) { scoped = false } else { cwd = cd.abs; scoped = cd.inside }
      continue
    }
    for (const pattern of blockList || []) {
      // A trailing `$` means "only without arguments": `pytest $` blocks `pytest -q`, not `pytest tests/a.py`.
      const exact = /\s\$\s*$/.test(String(pattern))
      const p = commandWords(commandSegments(exact ? String(pattern).replace(/\s\$\s*$/, '') : pattern)[0] || [])
      if (!p.length) continue
      // Whole-module go test patterns are judged by isFullGoTest alone (flags, -C, cd scoping, `all`).
      if (p[0] === 'go' && p[1] === 'test' && p[p.length - 1] === './...') {
        if (isFullGoTest(w, module, scoped, proj, cwd)) return { seg: w.join(' '), pattern }
        continue
      }
      // Same command and arguments, extra flags allowed; flags the pattern names must be present
      // (`cargo test --workspace` blocks `cargo test --workspace -q`, not `cargo test -p one`).
      // `make test-unit` does not block `make test-unit-selective`.
      const a = withoutFlags(exact ? withoutRedirects(w) : w), b = withoutFlags(p)
      const needed = p.slice(1).filter(x => x.startsWith('-'))
      // Running it from a package directory narrows it too.
      if (exact && (scoped || a.length > b.length || w.some(x => NARROWING.test(x) && !needed.includes(x)))) continue
      // A pattern is a prefix: extra arguments don't make it narrow (`make test-unit V=1` is still the full suite).
      if (b.every((x, i) => a[i] === x) && needed.every(f => w.includes(f))) return { seg: w.join(' '), pattern }
    }
  }
  return null
}

/**
 * git options that write files or run programs, which the read-only roles' `Bash(git …:*)` prefixes
 * would otherwise allow: `--output=<file>`, `--open-files-in-pager=<cmd>` / `-O<cmd>` (git grep).
 */
export function unsafeGitOption(cmd) {
  // git accepts any unambiguous prefix of a long option (`--outp=f` is `--output=f`).
  const abbrev = (a, full) => { const name = a.split('=')[0]; return name.length >= 4 && full.startsWith(name) }
  for (const seg of commandSegments(cmd)) {
    const w = commandWords(seg)
    if (w[0] !== 'git') continue
    const subAt = w.findIndex((x, i) => i > 0 && !x.startsWith('-') && w[i - 1] !== '-c' && w[i - 1] !== '-C')
    const sub = subAt === -1 ? null : w[subAt]
    for (let i = 1; i < w.length; i++) {
      const a = w[i]
      // Before the subcommand: config overrides and exec path can run any program (core.pager, alias.*).
      if ((subAt === -1 || i < subAt) && (a === '-c' || a.startsWith('--config-env') || a.startsWith('--exec-path'))) return a
      if (a.startsWith('--') && (abbrev(a, '--output') || abbrev(a, '--open-files-in-pager'))) return a
      if (sub === 'grep' && /^-O/.test(a)) return a
    }
  }
  return null
}

// go flags that run a program of the caller's choice or swap the inputs (architect may run `go vet`).
const UNSAFE_GO_FLAGS = ['vettool', 'toolexec', 'exec', 'overlay', 'modfile', 'pgo']

/** git and go options that write files or run programs, which the read-only roles' prefixes would allow. */
export function unsafeOption(cmd) {
  const git = unsafeGitOption(cmd)
  if (git) return `git ${git}`
  for (const seg of commandSegments(cmd)) {
    const w = commandWords(seg)
    if (w[0] !== 'go') continue
    for (const a of w.slice(1)) {
      const name = a.replace(/^--?/, '').split('=')[0]
      if (a.startsWith('-') && UNSAFE_GO_FLAGS.includes(name)) return `go ${a}`
    }
  }
  return null
}

// ---------- read-only roles: Bash limited to the prefixes in the agent's frontmatter
// The host does not enforce `tools: Bash(git log:*)` prefixes from agent frontmatter, so the before hook
// enforces them itself. Only an explicit plain `Bash` entry is unrestricted.
const prefixCache = new Map()

// Used when a read-only role's agent file can't be read or parsed: the guard must not silently turn off.
export const READ_ONLY_DEFAULTS = Object.freeze({
  scout: ['graphify query', 'git log'],
  architect: ['git log', 'git diff', 'git show', 'go vet'],
  reviewer: ['git diff', 'git status', 'git log'],
})

function frontmatterTools(text) {
  const fm = text.match(/^---\n([\s\S]*?)\n---/)
  if (!fm) return null
  const inline = fm[1].match(/^tools:[ \t]*(\S.*)$/m)
  if (inline) return inline[1].split(/,(?![^(]*\))/).map(t => t.trim()).filter(Boolean)
  const list = fm[1].match(/^tools:[ \t]*\n((?:[ \t]*-[ \t]*.+\n?)+)/m)
  if (list) return list[1].split('\n').map(l => l.replace(/^[ \t]*-[ \t]*/, '').trim().replace(/^["']|["']$/g, '')).filter(Boolean)
  return null
}

/**
 * The shell prefixes a role may run: { prefixes, source }. prefixes null = unrestricted (plain `Bash`,
 * or an agent that isn't one of the read-only roles and can't be read); [] = no shell.
 * source 'fallback' when a read-only role's file couldn't be parsed and the built-in list applies.
 */
export function agentBashPolicy(agentsDir, role) {
  const key = `${agentsDir}/${role}`
  if (prefixCache.has(key)) return prefixCache.get(key)
  let tools = null
  try { tools = frontmatterTools(fs.readFileSync(path.join(agentsDir, `${role}.md`), 'utf8')) } catch { /* missing */ }
  let result
  if (tools && tools.includes('Bash')) result = { prefixes: null, source: 'frontmatter' }
  else if (tools) result = { prefixes: tools.map(t => t.match(/^Bash\((.+?)(?::\*)?\)$/)?.[1]).filter(Boolean), source: 'frontmatter' }
  else if (READ_ONLY_DEFAULTS[role]) result = { prefixes: [...READ_ONLY_DEFAULTS[role]], source: 'fallback' }
  else result = { prefixes: null, source: 'unknown' }
  prefixCache.set(key, result)
  return result
}

export function agentBashPrefixes(agentsDir, role) {
  return agentBashPolicy(agentsDir, role).prefixes
}

// Read-only filters a role may pipe its allowed commands through (`git log | head`).
const PIPE_FILTERS = ['head', 'tail', 'grep', 'wc', 'cut']
// Characters a bare (unquoted) word may contain: no expansions, globs, redirections or control operators.
const BARE = /[A-Za-z0-9_\-./:=,@+%^~]/

/**
 * Parse a read-only role's command as plain words only: bare words from a small character set,
 * '…' strings (literal in bash), and "…" strings without $, backticks or backslashes; `|` between
 * commands; `2>&1` / `2>/dev/null`. Anything else (any $, backtick, backslash, ; & < > ( ) { } * ? [ ],
 * newlines) is refused, so no shell feature can change what runs. Returns { segs } or { reason }.
 */
export function plainSegments(cmd) {
  const src = String(cmd)
  const segs = [[]]
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (c === ' ' || c === '\t') { i++; continue }
    // Dropping stderr, as a word of its own outside quotes (inside quotes it is literal argument text).
    const stderr = src.slice(i).match(/^2>(&1|[ \t]*\/dev\/null)(?=[ \t]|$|\|)/)
    if (stderr) { i += stderr[0].length; continue }
    if (c === '|') {
      if (src[i + 1] === '|') return { reason: 'shell syntax (||)' }
      segs.push([]); i++; continue
    }
    let word = ''
    while (i < src.length && !' \t|'.includes(src[i])) {
      const d = src[i]
      if (d === "'" || d === '"') {
        const k = src.indexOf(d, i + 1)
        if (k === -1) return { reason: 'an unterminated quote' }
        const inner = src.slice(i + 1, k)
        if (d === '"' && /[$`\\!]/.test(inner)) return { reason: 'shell syntax inside double quotes ($, `, \\, !)' }
        word += inner; i = k + 1; continue
      }
      if (!BARE.test(d)) return { reason: `shell syntax (${d === '\n' ? 'newline' : d})` }
      word += d; i++
    }
    segs[segs.length - 1].push(word)
  }
  if (segs.some(seg => !seg.length)) return { reason: 'an empty pipeline stage' }
  return { segs }
}

/** The first part of cmd outside the allowed prefixes, or null when every command fits. */
export function outsidePrefixes(cmd, prefixes) {
  const parsed = plainSegments(cmd)
  if (parsed.reason) return parsed.reason
  for (const [idx, seg] of parsed.segs.entries()) {
    // Only leading words can be assignments (GIT_EXTERNAL_DIFF=… git diff); `git log --author=a=b` is fine.
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(seg[0])) return 'an environment variable assignment'
    // Wrappers change what runs (`time -o FILE`, `sudo`, `env -C`): an allow-list matches the bare command only.
    if (WRAPPERS.has(seg[0])) return `a wrapper (${seg[0]})`
    // Filters only read the previous stage's output: never as the first command (`head ~/.ssh/id_rsa`).
    if (idx > 0 && PIPE_FILTERS.includes(seg[0])) continue
    const ok = prefixes.some(p => {
      const pw = p.trim().split(/\s+/)
      return pw.every((x, i) => seg[i] === x)
    })
    if (!ok) return seg.join(' ')
  }
  return null
}

// ---------- large-read shunt
export function largeReadCheck(proj, toolInput, opts) {
  if (!opts) return null
  const min = typeof opts === 'object' ? (opts.min_lines || 400) : 400
  const ti = toolInput || {}
  if (ti.offset != null || ti.limit != null) return null
  const file = ti.file_path
  if (!file) return null
  const abs = path.isAbsolute(file) ? file : path.join(proj, file)
  let lines = 0
  try {
    const st = fs.statSync(abs)
    if (!st.isFile() || st.size > 50 * 1024 * 1024) return null
    const buf = fs.readFileSync(abs)
    for (const b of buf) if (b === 10) lines++
  } catch { return null }
  if (lines < min) return null
  return {
    lines,
    reason: `${path.relative(proj, abs)} has ${lines} lines. Read only the range you need (offset/limit), or ask scout to find the relevant part.`,
  }
}

// ---------- loop guard (same call + same result)
export function callKey(toolName, toolInput) {
  return hash({ t: toolName, i: toolInput })
}

/** PostToolUse: update the run counter. Returns the new count of identical consecutive calls. */
export function recordCall(state, toolName, toolInput, toolResponse) {
  const key = callKey(toolName, toolInput)
  const out = hash(toolResponse ?? null)
  const loop = state.loop || {}
  if (loop.key === key && loop.out === out) loop.runs = (loop.runs || 1) + 1
  else { loop.key = key; loop.out = out; loop.runs = 1 }
  state.loop = loop
  return loop.runs
}

/** PreToolUse: should this call be blocked because it repeats a loop that already hit the limit? */
export function loopBlocked(state, toolName, toolInput, limit = 5) {
  const loop = state.loop
  if (!loop) return false
  return loop.key === callKey(toolName, toolInput) && (loop.runs || 0) >= limit - 1
}

export const LOOP_WARNING = 'model-orchestrator: this exact call has now run 3 times in a row and returned the same output each time. Running it again will not tell you anything new. Try a different call, or answer with what you have.'
export const LOOP_BLOCK = 'model-orchestrator: blocked a 5th identical tool call with identical results (a loop). Change approach, or report what you have.'
