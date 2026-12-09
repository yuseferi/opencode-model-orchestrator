// OpenCode role definitions. The system prompts and descriptions are read from the shared agents/*.md
// files.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ROLES } from '../core/config.mjs'
import { agentBashPolicy } from '../core/guards.mjs'

const AGENTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'agents')

export function parseAgent(raw) {
  const clean = String(raw || '').replace(/^\uFEFF/, '')
  const m = clean.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!m) return { description: '', system: clean.trim() }
  const fm = {}
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':')
    if (i > 0) fm[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  return { description: fm.description || '', system: m[2].trim() }
}

/** [{ id, description, system }] for the four roles; a missing file falls back to a minimal agent. */
export function roleDefs(agentsDir = AGENTS_DIR) {
  return ROLES.map(id => {
    try {
      const { description, system } = parseAgent(fs.readFileSync(path.join(agentsDir, `${id}.md`), 'utf8'))
      return { id, description: description || id, system: system || `You are ${id}.` }
    } catch {
      return { id, description: id, system: `You are ${id}.` }
    }
  })
}

// Roles that must not modify files. The plugin registers them read-only, and the before hook enforces
// the shell allow-list. The prefixes come from the agent file's `tools: Bash(...)`
// frontmatter (falling back to READ_ONLY_DEFAULTS when unparseable).
export const READ_ONLY_ROLES = new Set(['scout', 'architect', 'reviewer'])

/** The full shell policy for a role: { prefixes, source }. `source` is 'frontmatter' or 'fallback'. */
export function shellPolicy(role, agentsDir = AGENTS_DIR) {
  return agentBashPolicy(agentsDir, role)
}

/** Shell prefixes a read-only role may run. [] when it has no shell access. */
export function shellPrefixes(role) {
  return shellPolicy(role).prefixes || []
}
