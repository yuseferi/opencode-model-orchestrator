// OpenCode command implementations. Deterministic commands write/read files and return text; the
// model-driven commands (handoff, remember, playbook) return the prompt the plugin sends to the session.
import fs from 'node:fs'
import path from 'node:path'
import { ROLES, DEFAULTS, activePreset, configSource } from '../core/config.mjs'
import { handoffContext } from '../core/handoff.mjs'
import { priceFor, costAt, modelName, usd, PRICES_AS_OF } from '../core/pricing.mjs'
import { findProjectLogs as findLogs, parseLogFile, resolveRoot, projectLabel, fitLabel } from '../core/logs.mjs'
import { configPaths, loadConfig, validateConfig } from './config.mjs'
import { resolveRoleModels, suggestModels } from './models.mjs'
import { logPath } from './session.mjs'

const unwrap = (value, key) => (value && typeof value === 'object' && key in value ? value[key] : value)
const cleanArgs = text => String(text || '').replace(/^\s*\/[A-Za-z0-9_-]+\s*/, '').trim()
const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return undefined } }

function handoffPaths(dir) {
  const base = path.join(dir, '.opencode', 'model-orchestrator')
  return { pending: path.join(base, 'handoff.md'), used: path.join(base, 'handoff.used.md'), discarded: path.join(base, 'handoff.discarded.md') }
}

function readLog(dir) {
  try {
    return fs.readFileSync(logPath(dir), 'utf8').split('\n').filter(Boolean)
      .map(l => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  } catch { return [] }
}

function parseStatusArgs(text) {
  const raw = cleanArgs(text)
  const m = raw.match(/--days\s+(\d+)/)
  const root = raw.match(/--root\s+(\S+)/)
  return {
    days: m ? Math.min(30, Math.max(1, Number(m[1]))) : 7,
    all: /(?:^|\s)--all(?:\s|$)/.test(raw),
    root: root ? root[1] : null,
  }
}

/** Full-suite commands to block for the test runners this project uses; `$` means "without arguments". */
export function detectTestGuards(dir) {
  const has = file => fs.existsSync(path.join(dir, file))
  const block = []
  if (has('go.mod')) block.push('go test ./...')
  if (readJson(path.join(dir, 'package.json'))?.scripts?.test) {
    const pm = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lock') || has('bun.lockb') ? 'bun' : 'npm'
    // `bun test` is Bun's own runner, `bun run test` the package script.
    block.push(`${pm} test $`, `${pm} run test $`)
  }
  if (has('pytest.ini') || has('pyproject.toml') || has('setup.cfg') || has('tox.ini')) block.push('pytest $', 'python -m pytest $', 'uv run pytest $')
  if (has('Cargo.toml')) block.push('cargo test $', 'cargo test --workspace')
  return block
}

/** Create the project base: config, playbook, memory index and .gitignore entries. Never overwrites. */
export function initProject(dir, { examplePath, modelMap } = {}) {
  const lines = []
  const wrote = (file, what) => { lines.push(`wrote  ${path.relative(dir, file) || file}${what ? `  (${what})` : ''}`) }
  const kept = file => lines.push(`kept   ${path.relative(dir, file) || file} (already exists)`)

  const configFile = configPaths(dir).project
  if (fs.existsSync(configFile)) kept(configFile)
  else {
    let base
    try { base = examplePath ? JSON.parse(fs.readFileSync(examplePath, 'utf8')) : undefined } catch { base = undefined }
    base ||= { preset: 'standard', presets: DEFAULTS.presets, model_map: {} }
    // Only models this install has: a guessed id would make every routed call fail.
    base.model_map = { ...(modelMap || base.model_map || {}) }
    const block = detectTestGuards(dir)
    if (block.length) base.guards = { ...base.guards, narrow_tests: { ...base.guards?.narrow_tests, block } }
    base.playbook_append ||= '.opencode/model-orchestrator/playbook.md'
    base.memory_dir ||= 'agent-memory'
    fs.mkdirSync(path.dirname(configFile), { recursive: true })
    fs.writeFileSync(configFile, JSON.stringify(base, null, 2) + '\n')
    wrote(configFile)
    for (const [alias, ref] of Object.entries(base.model_map)) lines.push(`         ${alias} → ${ref}`)
    if (block.length) lines.push(`         blocks full test runs: ${block.join(', ')}  (edit guards.narrow_tests.block to change)`)
  }

  const playbook = path.join(dir, '.opencode', 'model-orchestrator', 'playbook.md')
  if (fs.existsSync(playbook)) kept(playbook)
  else {
    fs.mkdirSync(path.dirname(playbook), { recursive: true })
    fs.writeFileSync(playbook, `# ${path.basename(dir)} playbook\n\n# Repo-specific rules appended to every session. Keep it short: exact checks, generated paths, where to look first.\n`)
    wrote(playbook)
  }

  const memory = path.join(dir, 'agent-memory', 'INDEX.md')
  if (fs.existsSync(memory)) kept(memory)
  else {
    fs.mkdirSync(path.dirname(memory), { recursive: true })
    fs.writeFileSync(memory, '# Team memory\n\n# Reviewed notes about this repository. Add one line per note: `- <topic> → notes/<file>.md`.\n')
    wrote(memory)
  }

  const ignore = path.join(dir, '.gitignore')
  const entries = ['.opencode/model-orchestrator/log.jsonl', '.opencode/model-orchestrator/log.jsonl.lock', '.opencode/model-orchestrator/handoff*.md', '.opencode/model-orchestrator.local.json']
  let text = ''
  try { text = fs.readFileSync(ignore, 'utf8') } catch { /* no .gitignore */ }
  const missing = entries.filter(e => !text.split('\n').includes(e))
  if (missing.length) {
    fs.writeFileSync(ignore, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${missing.join('\n')}\n`)
    lines.push(`added  ${missing.join(', ')} to .gitignore`)
  }

  lines.push('', 'Next: run /mo-preset to check the preset and /mo-doctor to verify the model mappings.')
  return lines.join('\n')
}

/** Show or switch the preset. args: "[eco|standard|max] [--team|--user|--local]". */
export function setPreset(dir, argsText = '') {
  const args = cleanArgs(argsText).split(/\s+/).filter(Boolean)
  const scope = args.includes('--team') ? 'team' : args.includes('--user') ? 'user' : 'local'
  const name = args.find(a => !a.startsWith('--'))
  const paths = configPaths(dir)
  const { cfg, sources } = loadConfig(dir)
  const { name: current, preset } = activePreset(cfg)

  if (!name) {
    return [
      `Active preset: ${current}  (from ${configSource(sources)})`,
      ...ROLES.map(r => `  ${r.padEnd(9)} ${preset[r]}`),
      `Available: ${Object.keys(cfg.presets || {}).join(', ')}`,
      'Change: /mo-preset <name> [--team | --user]',
    ].join('\n')
  }
  if (!cfg.presets || !Object.hasOwn(cfg.presets, name)) return `Unknown preset "${name}". Available: ${Object.keys(cfg.presets || {}).join(', ')}`

  const file = scope === 'user' ? paths.user : scope === 'team' ? paths.project : paths.local
  const cur = readJson(file) || {}
  if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return `Not changed: ${file} must contain a JSON object.`
  cur.preset = name
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(cur, null, 2) + '\n')

  const after = loadConfig(dir)
  const active = activePreset(after.cfg)
  const lines = [`Preset set to "${name}" in ${path.relative(dir, file) || file}. Applies to new subagent spawns now; nothing else changes mid-session.`]
  if (active.name !== name) lines.push(`Note: "${active.name}" from ${configSource(after.sources)} still wins in this repo (it has higher precedence).`)
  if (scope === 'team') lines.push('This is the shared team config: commit it in a PR.')
  lines.push(...ROLES.map(r => `  ${r.padEnd(9)} ${active.preset[r]}`))
  return lines.join('\n')
}

/** The parent model most subagent runs were compared against, by short name. */
function sessionModelName(events) {
  const n = {}
  for (const e of events) {
    if (e.event !== 'subagent_stop' || !e.session_model) continue
    const name = modelName(e.session_model)
    n[name] = (n[name] || 0) + 1
  }
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || null
}

// Rates recorded on the event win (any provider, priced from OpenCode's catalog at the time); older
// events without them fall back to the built-in Claude table.
const childRates = (e, model) => e.rates?.[model] ?? priceFor(model)
const parentRates = e => e.session_rates ?? (e.session_model ? priceFor(e.session_model) : null)

function isMoStop(e) {
  const agent = String(e.agent_type || '').replace(/^model-orchestrator[/:]/, '')
  return ROLES.includes(agent)
}

/** Price MO stops. A stop whose child model has no price is counted as unpriced; a parent model with
 *  no price leaves the baseline unknown, so routed cost is shown without claiming a saving. */
function projectTotals(events) {
  const groups = new Map()
  let spawns = 0
  for (const e of events) {
    if (e.event === 'spawn') spawns++
    const key = e.session_id || ''
    let g = groups.get(key)
    if (!g) { g = { stops: [] }; groups.set(key, g) }
    if (e.event === 'subagent_stop' && e.models && isMoStop(e)) g.stops.push(e)
  }
  const totals = {
    spawns, actual: 0, wouldBe: 0, saved: null, pct: 0, unpriced: 0, unknownBaseline: 0,
    pricedActual: false, baselineComplete: false, byModel: {},
  }
  for (const g of groups.values()) {
    for (const e of g.stops) {
      const base = parentRates(e)
      for (const [model, tokens] of Object.entries(e.models || {})) {
        const actual = costAt(childRates(e, model), tokens)
        if (actual === null) { totals.unpriced++; continue }
        totals.actual += actual
        const name = modelName(model)
        totals.byModel[name] = (totals.byModel[name] || 0) + actual
        totals.pricedActual = true
        if (!base) { totals.unknownBaseline++; continue }
        const baseline = costAt(base, tokens)
        if (baseline === null) { totals.unknownBaseline++; continue }
        totals.wouldBe += baseline
      }
    }
  }
  totals.baselineComplete = totals.pricedActual && totals.unknownBaseline === 0
  if (totals.baselineComplete) {
    totals.saved = totals.wouldBe - totals.actual
    totals.pct = totals.wouldBe > 0 ? Math.round((totals.saved / totals.wouldBe) * 100) : 0
  }
  return totals
}

function savingsLines(events) {
  const t = projectTotals(events)
  if (!t.pricedActual) return []
  const parts = Object.entries(t.byModel).map(([m, c]) => `${m} ${usd(c)}`).join(', ')
  const row = (label, value) => `  ${label.length >= 17 ? `${label}  ` : label.padEnd(17)}${value}`
  const lines = ['', 'Estimated MO subagent cost (list prices: config, OpenCode catalog, models.dev):',
    row('routed', `${usd(t.actual)}  (${parts})`)]
  if (t.baselineComplete) {
    const base = sessionModelName(events) || 'the parent model'
    lines.push(row(`all on ${base}`, usd(t.wouldBe)))
    lines.push(t.saved >= 0
      ? row('saved on subagents', `${usd(t.saved)}  (${t.pct}% cheaper)`)
      : row('extra on subagents', `${usd(-t.saved)}  (routing used stronger models than ${base})`))
  } else {
    lines.push(row('baseline', 'unknown (the parent model has no price; add it under "prices" in the config)'))
    lines.push(row('saved on subagents', '— (not estimated)'))
  }
  lines.push('  Estimate: the same token counts priced on the parent session model. Main-session tokens and',
    '  the context the main session saves by delegating are not included.')
  if (t.unpriced) lines.push(`  ${t.unpriced} model entries had no known price and were left out (add them under "prices").`)
  if (t.unknownBaseline) lines.push(`  ${t.unknownBaseline} model entries had a parent model with no price; routed cost is shown, savings is not estimated.`)
  lines.push(`  Models without catalog prices fall back to built-in Claude list prices (as of ${PRICES_AS_OF}).`)
  return lines
}

/** Every project under `root` with an OpenCode Model Orchestrator log. */
export const findProjectLogs = root => findLogs(root, ['.opencode', 'model-orchestrator', 'log.jsonl'])

/** Per-project and grand-total savings across every OpenCode project under one root. */
export function statusAll(opts = {}) {
  const days = Math.min(30, Math.max(1, opts.days || 7))
  const root = resolveRoot(opts.root)
  let st
  try { st = fs.statSync(root) } catch { return `No such directory: ${root}` }
  if (!st.isDirectory()) return `--root must be a directory: ${root}`

  const logs = findProjectLogs(root)
  if (!logs.length) return `No Model Orchestrator logs under ${projectLabel(root, root)}.`

  const cutoff = Date.now() - days * 864e5
  const rows = []
  let idle = 0
  for (const { project, log } of logs) {
    const recent = parseLogFile(log).filter(e => Date.parse(e.ts) >= cutoff)
    if (!recent.length) { idle++; continue }
    const totals = projectTotals(recent)
    if (!totals.spawns && !totals.pricedActual) { idle++; continue }
    rows.push({ project: projectLabel(project, root), spawns: totals.spawns, totals })
  }

  const where = projectLabel(root, root)
  if (!rows.length) {
    return `No Model Orchestrator activity under ${where} in the last ${days} days (${logs.length} logs scanned).`
  }

  rows.sort((a, b) => (b.totals.saved - a.totals.saved) || a.project.localeCompare(b.project))
  const width = Math.min(44, Math.max(7, ...rows.map(r => r.project.length)))
  const lines = [
    `All projects under ${where} (last ${days} days, ${rows.length} with activity${idle ? `, ${idle} idle` : ''}):`,
    `  ${'PROJECT'.padEnd(width)}${'SPAWNS'.padStart(7)}  ${'ROUTED'.padStart(9)}  ${'BASELINE'.padStart(9)}  ${'SAVED ON SUBS'.padStart(13)}`,
  ]
  for (const r of rows) {
    const t = r.totals
    const routed = t.pricedActual ? usd(t.actual) : '—'
    const baseline = t.baselineComplete ? usd(t.wouldBe) : '—'
    const saved = !t.baselineComplete ? '—' : t.saved >= 0 ? `${usd(t.saved)} (${t.pct}%)` : `extra ${usd(-t.saved)}`
    lines.push(`  ${fitLabel(r.project, width).padEnd(width)}${String(r.spawns).padStart(7)}  ${routed.padStart(9)}  ${baseline.padStart(9)}  ${saved.padStart(13)}`)
  }

  const total = rows.reduce((acc, r) => {
    if (r.totals.pricedActual) {
      acc.actual += r.totals.actual
      acc.pricedActual = true
      if (!r.totals.baselineComplete) acc.baselineComplete = false
    }
    if (r.totals.baselineComplete) {
      acc.wouldBe += r.totals.wouldBe
      acc.saved += r.totals.saved
    }
    return acc
  }, { actual: 0, wouldBe: 0, saved: 0, pricedActual: false, baselineComplete: true })
  const spawns = rows.reduce((n, r) => n + r.spawns, 0)
  const complete = total.pricedActual && total.baselineComplete
  const pct = total.wouldBe > 0 ? Math.round((total.saved / total.wouldBe) * 100) : 0
  const saved = complete ? (total.saved >= 0 ? `${usd(total.saved)} (${pct}%)` : `extra ${usd(-total.saved)}`) : '—'
  lines.push(`  ${'TOTAL'.padEnd(width)}${String(spawns).padStart(7)}  ${(total.pricedActual ? usd(total.actual) : '—').padStart(9)}  ${(complete ? usd(total.wouldBe) : '—').padStart(9)}  ${saved.padStart(13)}`)
  lines.push('', 'Savings use subagent token totals; logs from before token telemetry show spawns only.')
  if (rows.some(r => r.totals.unknownBaseline)) {
    lines.push('Some subagent runs had a parent model with no price: routed cost is shown, savings is left blank.')
  }
  return lines.join('\n')
}

/** Preset, routed spawns, guard blocks and hook errors from the local log. */
export function statusReport(dir, argsText = '') {
  const opts = parseStatusArgs(argsText)
  if (opts.all) return statusAll(opts)
  const days = opts.days
  const events = readLog(dir)
  const cutoff = Date.now() - days * 864e5
  const recent = events.filter(e => Date.parse(e.ts) >= cutoff)
  const { cfg } = loadConfig(dir)
  const { name, preset } = activePreset(cfg)

  const spawns = recent.filter(e => e.event === 'spawn')
  const byRole = {}
  for (const s of spawns) {
    const key = s.role || s.requested_agent || 'other'
    byRole[key] ||= {}
    const model = s.applied_model || (s.applied_agent ? `agent:${s.applied_agent}` : 'inherit')
    byRole[key][model] = (byRole[key][model] || 0) + 1
  }
  const guards = recent.filter(e => e.event === 'guard_block')
  const errors = recent.filter(e => e.event === 'hook_error' || e.event === 'route_skipped')
  const sessions = new Set(recent.map(e => e.session_id).filter(Boolean))

  const lines = [
    `Preset: ${name}`,
    ...ROLES.map(r => `  ${r.padEnd(9)} ${preset[r]}`),
    '',
    `Last ${days} days: ${recent.length} events, ${spawns.length} spawns, ${guards.length} guard blocks, ${errors.length} skipped/errors, ${sessions.size} sessions`,
  ]
  if (spawns.length) {
    lines.push('', 'Spawns by role:')
    for (const [role, models] of Object.entries(byRole)) {
      lines.push(`  ${role.padEnd(18)} ${Object.entries(models).map(([m, n]) => `${m}×${n}`).join('  ')}`)
    }
  }
  if (guards.length) {
    lines.push('', 'Guard blocks:')
    const byReason = {}
    for (const g of guards) byReason[g.reason || 'unknown'] = (byReason[g.reason || 'unknown'] || 0) + 1
    lines.push(...Object.entries(byReason).map(([r, n]) => `  ${r.padEnd(18)} ${n}`))
  }
  lines.push(...savingsLines(recent))
  if (spawns.length && !recent.some(e => e.event === 'subagent_stop' && e.models)) {
    lines.push('', 'No subagent token totals yet: they are recorded from the version that added telemetry.')
  }
  if (!events.length) lines.push('', 'No events in the log yet.')
  return lines.join('\n')
}

/** Config, preset, resolved role models, registered agents and log path. */
export async function doctorReport(dir, ctx) {
  const lines = []
  const ok = text => lines.push(`  ok    ${text}`)
  const warn = text => lines.push(`  WARN  ${text}`)
  const fail = text => lines.push(`  FAIL  ${text}`)

  const paths = configPaths(dir)
  const { cfg, invalid, sources } = loadConfig(dir)
  const errors = validateConfig(cfg)
  const projectConfig = fs.existsSync(paths.project)
  if (projectConfig) ok(`config found (${path.relative(dir, paths.project)})`)
  else if (sources.user) ok(`no project config; using user config (${path.relative(dir, sources.user)})`)
  else if (sources.local) ok(`no project config; using local config (${path.relative(dir, sources.local)})`)
  else warn(`no config found; run /mo-init (${path.relative(dir, paths.project)})`)
  if (invalid?.length) for (const i of invalid) fail(`${path.relative(dir, i.path)}: ${i.message}`)
  if (errors.length) for (const e of errors) fail(e)
  else ok('config valid')

  const { name, preset } = activePreset(cfg)
  ok(`preset ${name}`)

  let models = []
  try { models = unwrap(await ctx.model.list(), 'data') } catch { /* no model list */ }
  let defaultModel
  try { defaultModel = unwrap(await ctx.model.default(), 'data') } catch { /* no default */ }
  const resolved = resolveRoleModels(cfg, Array.isArray(models) ? models : [], defaultModel?.providerID, defaultModel?.id)
  for (const role of ROLES) {
    const ref = resolved.roles[role]
    if (preset[role] === 'off') ok(`${role}: off`)
    else if (ref) ok(`${role}: ${preset[role]} → ${ref.providerID}/${ref.id}`)
    else warn(`${resolved.unresolved.find(u => u.startsWith(`${role}: `)) || `${role}: ${preset[role]}`} has no usable model, so it is not routed`)
  }
  if (resolved.unresolved.length) {
    const alias = ROLES.map(r => preset[r]).find((v, i) => !resolved.roles[ROLES[i]] && v && v !== 'off' && !v.includes('/')) || 'fast'
    const suggestions = suggestModels(models, defaultModel)
    // A small model is the right example for `fast` only.
    const main = defaultModel?.providerID && defaultModel.id ? `${defaultModel.providerID}/${defaultModel.id}` : null
    const example = (alias === 'fast' || alias === 'haiku' ? suggestions[0] : main) || 'provider/model'
    warn(`to fix: set model_map in ${path.relative(dir, paths.project)}, e.g. { "model_map": { "${alias}": "${example}" } }, then /reload`)
    if (suggestions.length) warn(`cheaper models from ${defaultModel.providerID}: ${suggestions.join(', ')}`)
    else warn('list your models with: opencode models')
  }

  let agents = []
  try { agents = unwrap(await ctx.agent.list(), 'data') } catch { /* registry unavailable */ }
  const byId = new Map((Array.isArray(agents) ? agents : []).map(a => [a.id, a]))
  for (const role of ROLES) {
    const a = byId.get(role)
    if (a?.mode === 'subagent') ok(`${role} agent registered`)
    else fail(`${role} agent missing or not a subagent (run /reload)`)
  }

  try {
    fs.mkdirSync(path.dirname(logPath(dir)), { recursive: true })
    ok(`log path ${path.relative(dir, logPath(dir))}`)
  } catch (err) { fail(`log path not writable: ${err.message}`) }

  return ['mo-doctor', ...lines].join('\n')
}

/** Read or discard the pending handoff note. */
export function resumeHandoff(dir, argsText = '') {
  const { pending, discarded } = handoffPaths(dir)
  if (/--discard/.test(cleanArgs(argsText))) {
    if (!fs.existsSync(pending)) return { note: false, text: 'No pending handoff note.' }
    try {
      fs.rmSync(discarded, { force: true })
      fs.renameSync(pending, discarded)
      return { note: false, text: 'Discarded the pending handoff note.' }
    } catch (err) { return { note: false, text: `Could not discard the handoff note: ${err.message}` } }
  }
  let note = ''
  try { note = fs.readFileSync(pending, 'utf8').trim() } catch { return { note: false, text: 'No pending handoff note.' } }
  if (!note) {
    try { fs.rmSync(pending, { force: true }) } catch { /* ignore */ }
    return { note: false, text: 'No pending handoff note.' }
  }
  return { note: true, text: handoffContext(note, { midSession: true }) }
}

export function handoffPrompt(dir) {
  const file = '.opencode/model-orchestrator/handoff.md'
  return `Write a handoff note so this work can continue in a fresh session that has none of this conversation.

Write it to \`${file}\` in this repository (create the folder if needed; overwrite an existing file), with exactly these sections and nothing else, at most 40 lines in total:

\`\`\`
# Handoff
## Goal
<one or two sentences: the deliverable>
## Done so far
<bullets: what is finished, with file paths>
## Decisions
<bullets: choices made and why, constraints learned>
## Open / next step
<bullets: the very next action first, then what remains>
## Key files
<bullets: path (+ line range) and why it matters>
## Checks
<the exact commands that prove it works, and their last result>
\`\`\`

Rules: facts only, no recap of the conversation, no code blocks longer than 5 lines, keep paths and error messages exact.

Then tell the user, in one line: "Handoff saved. Start a new session and run /mo-resume to continue."`
}

export function rememberPrompt(dir, what = '') {
  const topic = cleanArgs(what) || 'the single most useful non-obvious finding of this session about this repository'
  return `Save one team-memory note about: ${topic}

1. Read \`.opencode/model-orchestrator.json\` for \`memory_dir\` (default \`agent-memory\`). Read \`<memory_dir>/INDEX.md\` and check that the finding isn't already covered; if it is, update that note instead of adding one.
2. Write \`<memory_dir>/notes/<short-kebab-topic>.md\`, at most ~300 words:

\`\`\`
---
topic: <short topic>
owner: <git config user.name, if available>
paths: [<related paths that exist>]
verified: <today's date YYYY-MM-DD>
---

**Finding:** <what is non-obvious>

**Why it matters:** <the mistake this prevents>

**Where:** <file:line or package>
\`\`\`

3. Add one line to \`<memory_dir>/INDEX.md\`: \`- <topic> → notes/<file>.md\`.
4. Only facts that hold for everyone working in this repo; nothing personal, no secrets, no long code.
5. Tell the user in one line which files you wrote, and that they should be committed through a PR for team review.`
}

export function playbookPrompt(dir, focus = '') {
  return `Draft this repository's OpenCode playbook append. Focus, if given: ${cleanArgs(focus) || 'none'}.

The append is added to the context of every session, so every line costs tokens. Aim for 30–50 lines, repo facts only, each one something an agent would otherwise get wrong.

Inspect only the build/task files, CI and pre-commit config, code generators, the top-level layout, \`.opencode/model-orchestrator.json\`, \`agent-memory/INDEX.md\` and \`codemap.md\` (if present), and the existing \`.opencode/model-orchestrator/playbook.md\`. Never read generated output, vendored code or lockfiles.

Write the result to \`.opencode/model-orchestrator/playbook.md\` with:
- Layout: where entry points, wiring, shared code and tests live.
- Checks: exact narrow build/test/lint commands, one package or one test by name.
- Generated code: paths and the regenerate command.
- Per-role rules for scout, builder, architect and reviewer.
- Where to look first (codemap/INDEX), and anything in CLAUDE.md/AGENTS.md not to repeat.

Show the draft to the user and ask before writing. Only touch \`.opencode/model-orchestrator/playbook.md\`.`
}

export { handoffPaths }
