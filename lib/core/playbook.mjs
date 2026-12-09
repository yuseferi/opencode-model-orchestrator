// The playbook: a short routing policy injected once per session (SessionStart).
// Deterministic for a given config + append file, so the cached prompt prefix stays byte-stable.
import fs from 'node:fs'
import path from 'node:path'
import { activePreset } from './config.mjs'

const ROLE_LINES = {
  scout: ref => `${ref}: read-only code search: "where is / who calls / how does X work". Give it the exact question and the folder. Don\'t: a file you already know (read it yourself), or facts already in context.`,
  builder: ref => `${ref}: bounded implementation from a clear spec, plus its narrow checks. Give it the files to change and a reference file to copy patterns from. Don\'t: discovery, design decisions, or one small (<20-line) change you can make directly.`,
  architect: ref => `${ref}: escalation only: design decisions, concurrency / data races, cross-service changes, or a problem still failing after two fix attempts. Don\'t: routine work or verification.`,
  reviewer: ref => `${ref}: checks a diff against the intent after builder changed more than one file, or before a commit. Don\'t: single small edits.`,
}

const SHORT_ROLE_LINES = {
  scout: 'read-only code search',
  builder: 'bounded edits and targeted checks',
  architect: 'design decisions or stuck problems',
  reviewer: 'check the diff against the request',
}

// The repo's rules file: only a regular file inside the project, so a committed config can't pull
// arbitrary local files into the model's context, and a bad path never drops the playbook.
export function readAppend(proj, rel) {
  if (!rel || typeof rel !== 'string') return ''
  try {
    const root = fs.realpathSync(proj)
    const file = fs.realpathSync(path.resolve(proj, rel))
    const inside = path.relative(root, file)
    if (!inside || inside.startsWith('..') || path.isAbsolute(inside) || !fs.statSync(file).isFile()) return ''
    return fs.readFileSync(file, 'utf8').trim()
  } catch { return '' }
}

/**
 * roleName: how a role is named in the host (Claude: model-orchestrator:scout; OpenCode: scout).
 * tool: the delegation tool name; handoff: the host's handoff command.
 */
export function buildPlaybook(cfg, proj, { roleName = r => `model-orchestrator:${r}`, tool = 'Agent', handoff = '/model-orchestrator:handoff' } = {}) {
  if (cfg.playbook === 'off') return ''
  const { preset } = activePreset(cfg)
  const enabled = Object.keys(ROLE_LINES).filter(r => preset[r] && preset[r] !== 'off')
  const lines = ['<model-orchestrator-playbook>']
  if (cfg.playbook === 'full') lines.push(...fullGuidance(cfg, enabled, roleName, tool, handoff))
  else {
    lines.push('Handle small tasks directly. Delegate bounded work with file paths, then verify the result.')
    if (enabled.length) lines.push(`Use ${tool}: ${enabled.map(r => `${roleName(r)} — ${SHORT_ROLE_LINES[r]}`).join('; ')}.`)
  }

  const extra = readAppend(proj, cfg.playbook_append)
  if (extra) lines.push('', 'Team rules for this repository:', extra)
  lines.push('</model-orchestrator-playbook>')
  return lines.join('\n')
}

function fullGuidance(cfg, enabled, roleName, tool, handoff) {
  const mem = cfg.memory_dir || 'agent-memory'
  const threshold = cfg.handoff?.calls_threshold || 200

  return [
    'Plan, delegate bounded work, verify. Make a small, well-defined change yourself when its context is already loaded.',
    'Delegate with paths and line ranges, not pasted file contents. Subagent summaries are claims, not evidence: check the diff or the command output.',
    '',
    `Roles (use them through the ${tool} tool with these ${tool === 'Agent' ? 'subagent types' : 'agent ids'}):`,
    ...enabled.map(r => `- ${ROLE_LINES[r](roleName(r))}`),
    '',
    'Rules:',
    `- Before exploring, read \`${mem}/codemap.md\` and \`${mem}/INDEX.md\` if they exist; open only the matching note.`,
    '- Run narrow checks only (one package, one test name); never the full test suite unless the user asks.',
    '- Never read or hand-edit generated files (mocks, protobuf, vendored code).',
    `- One deliverable per session. Past ~${threshold} tool calls, suggest ${handoff} and a fresh session.`,
    '- Keep one main model per session: delegate to a role instead of switching models.',
    '- Be concise: no recaps; keep code, paths and errors in full.',
  ]

}
