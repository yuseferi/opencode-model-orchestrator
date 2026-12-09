// Shared discovery for the per-project private logs. The file name is host-specific (Claude uses
// .claude, OpenCode uses .opencode); everything else — hidden/build tree skips, symlink safety,
// path labels — is the same.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const SKIP_DIRS = new Set([
  'node_modules', 'vendor', 'dist', 'build', 'target', '.next', '.venv', 'venv', '__pycache__',
  'Library', 'Applications', '.Trash', '.cache',
])

export function parseLogFile(file) {
  try {
    return fs.readFileSync(file, 'utf8')
      .split('\n').filter(Boolean).map(l => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  } catch { return [] }
}

export function resolveRoot(value) {
  const raw = String(value || '').trim()
  if (!raw || raw === '~') return os.homedir()
  if (raw.startsWith('~/')) return path.join(os.homedir(), raw.slice(2))
  return path.resolve(raw)
}

export function projectLabel(project, root) {
  const home = os.homedir()
  const relHome = path.relative(home, project)
  if (!relHome) return '~'
  if (!relHome.startsWith('..') && !path.isAbsolute(relHome)) return `~/${relHome}`
  const rel = path.relative(root, project)
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : project
}

export function fitLabel(label, width) {
  return label.length <= width ? label : `…${label.slice(-(width - 1))}`
}

/**
 * Every project under `root` with the given log path, without following symlinked directories.
 * `logParts` is the path inside a project, e.g. ['.claude', 'model-orchestrator', 'log.jsonl'].
 */
export function findProjectLogs(root, logParts, { maxDepth = 6 } = {}) {
  const out = []
  const seen = new Set()
  const walk = (dir, depth) => {
    let st
    try { st = fs.lstatSync(dir) } catch { return }
    if (!st.isDirectory() || st.isSymbolicLink()) return
    const log = path.join(dir, ...logParts)
    try {
      if (fs.lstatSync(log).isFile()) {
        const real = fs.realpathSync(log)
        if (!seen.has(real)) { seen.add(real); out.push({ project: dir, log }) }
      }
    } catch { /* no log here */ }
    if (depth >= maxDepth) return
    let entries
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (!e.isDirectory() || e.isSymbolicLink()) continue
      if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue
      walk(path.join(dir, e.name), depth + 1)
    }
  }
  walk(root, 0)
  return out
}
