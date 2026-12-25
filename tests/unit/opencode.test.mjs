// OpenCode adapter: config loading, model mapping, role prompts and the tool-hook decisions.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ROLES, DEFAULTS, deepMerge } from '../../lib/core/config.mjs'
import { configPaths, loadConfig, loadConfigCached, validateConfig } from '../../lib/opencode/config.mjs'
import { parseModelRef, pickFamily, pickTier, resolveModel, resolveRoleModels } from '../../lib/opencode/models.mjs'
import { roleDefs, READ_ONLY_ROLES, shellPrefixes, shellPolicy, parseAgent } from '../../lib/opencode/roles.mjs'
import { getState, resetState, clearStates, stateCount, logEvent, logPath } from '../../lib/opencode/session.mjs'
import { beforeCall, afterCall } from '../../lib/opencode/hooks.mjs'
import { recordCall, isFullGoTest } from '../../lib/core/guards.mjs'
import { withLock } from '../../lib/core/lock.mjs'

const tmp = (p = 'mo-oc-') => fs.mkdtempSync(path.join(os.tmpdir(), p))
const cfgOf = (over = {}) => deepMerge(DEFAULTS, { model_map: {}, ...over })
const project = () => { const d = tmp(); fs.writeFileSync(path.join(d, 'go.mod'), 'module example.com/app\n'); return d }
const ev = (tool, input, extra = {}) => ({ tool, input, agent: 'build', sessionID: 's1', ...extra })

function withXdg(fn) {
  const old = process.env.XDG_CONFIG_HOME
  const home = tmp('mo-oc-home-')
  process.env.XDG_CONFIG_HOME = home
  try { return fn(home) } finally {
    if (old === undefined) delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME = old
  }
}

test('config paths: project file wins over the user file, OpenCode defaults apply', () => withXdg(() => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, '.opencode'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.opencode', 'model-orchestrator.json'), JSON.stringify({ preset: 'max' }))
  const paths = configPaths(dir)
  assert.equal(paths.project, path.join(dir, '.opencode', 'model-orchestrator.json'))
  assert.equal(paths.local, path.join(dir, '.opencode', 'model-orchestrator.local.json'))
  fs.mkdirSync(path.dirname(paths.user), { recursive: true })
  fs.writeFileSync(paths.user, JSON.stringify({ preset: 'eco' }))

  const { cfg, sources, invalid } = loadConfig(dir)
  assert.equal(cfg.preset, 'max')
  assert.deepEqual(cfg.model_map, {})
  assert.equal(sources.user, paths.user)
  assert.equal(sources.project, paths.project)
  assert.deepEqual(invalid, [])
}))

test('a malformed config file is reported, not silently ignored', () => withXdg(() => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, '.opencode'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.opencode', 'model-orchestrator.json'), '{ nope')
  const { cfg, invalid } = loadConfig(dir)
  assert.equal(cfg.preset, 'standard')
  assert.equal(invalid.length, 1)
  assert.match(invalid[0].message, /JSON/)
}))

test('loadConfigCached reloads after the file changes', () => withXdg(() => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, '.opencode'), { recursive: true })
  const file = path.join(dir, '.opencode', 'model-orchestrator.json')
  fs.writeFileSync(file, JSON.stringify({ preset: 'eco' }))
  assert.equal(loadConfigCached(dir).cfg.preset, 'eco')
  fs.writeFileSync(file, JSON.stringify({ preset: 'max' }))
  fs.utimesSync(file, new Date(), new Date(Date.now() + 2000))
  assert.equal(loadConfigCached(dir).cfg.preset, 'max')
}))

test('validation accepts aliases, off and provider/model, rejects junk', () => {
  assert.deepEqual(validateConfig(cfgOf()), [])
  assert.deepEqual(validateConfig(cfgOf({ presets: { standard: { scout: 'anthropic/claude-haiku-4-5' } } })), [])
  const errors = validateConfig(cfgOf({ presets: { standard: { scout: 'nonsense' } } }))
  assert.ok(errors.some(e => /provider\/model/.test(e)))
  assert.ok(validateConfig(cfgOf({ presets: { standard: { scout: 'anthropic/' } } })).some(e => /valid provider\/model/.test(e)))
  assert.ok(validateConfig(cfgOf({ model_map: { haiku: 'nope' } })).some(e => /model_map\.haiku/.test(e)))
  assert.deepEqual(validateConfig(cfgOf({ playbook: 'off' })), [])
  assert.match(validateConfig(cfgOf({ playbook: 'verbose' })).join('\n'), /playbook: must be/)
  // A null preset must be reported, not throw during setup.
  assert.ok(validateConfig(cfgOf({ presets: { standard: null } })).some(e => /presets\.standard: must be an object/.test(e)))
})

test('parseModelRef handles provider/model and #variant', () => {
  assert.deepEqual(parseModelRef('anthropic/claude-opus-5-5'), { providerID: 'anthropic', id: 'claude-opus-5-5' })
  assert.deepEqual(parseModelRef('openrouter/anthropic/claude-sonnet-5-5#high'),
    { providerID: 'openrouter', id: 'anthropic/claude-sonnet-5-5', variant: 'high' })
  assert.equal(parseModelRef('haiku'), null)
  assert.equal(parseModelRef('/x'), null)
  assert.equal(parseModelRef(''), null)
})

test('resolveModel uses an explicit ref or the model_map', () => {
  assert.deepEqual(resolveModel('anthropic/claude-opus-5-5'), { providerID: 'anthropic', id: 'claude-opus-5-5' })
  assert.deepEqual(resolveModel('haiku', { haiku: 'litellm/haiku-x' }), { providerID: 'litellm', id: 'haiku-x' })
  assert.equal(resolveModel('haiku', {}), null)
  assert.equal(resolveModel('off', {}), null)
})

test('pickFamily prefers the session provider', () => {
  const models = [
    { providerID: 'litellm', id: 'some-opus' },
    { providerID: 'anthropic', id: 'claude-opus-5-5', name: 'Claude Opus' },
  ]
  assert.deepEqual(pickFamily(models, 'opus', 'anthropic'), { providerID: 'anthropic', id: 'claude-opus-5-5' })
  // A known preferred provider with no match does not silently fall back to another provider.
  assert.equal(pickFamily(models, 'opus', 'nope'), null)
  assert.deepEqual(pickFamily(models, 'opus', undefined), { providerID: 'litellm', id: 'some-opus' })
  assert.equal(pickFamily(models, 'fable', 'anthropic'), null)
  // A null entry in the installed list must not crash or win.
  assert.deepEqual(pickFamily([null, undefined, { providerID: 'a', id: 'x-opus' }], 'opus', 'a'), { providerID: 'a', id: 'x-opus' })
})

test('resolveRoleModels maps presets and reports unresolved families', () => {
  const models = [
    { providerID: 'anthropic', id: 'claude-haiku-4-5', name: 'Claude Haiku' },
    { providerID: 'anthropic', id: 'claude-sonnet-5-5', name: 'Claude Sonnet' },
    { providerID: 'anthropic', id: 'claude-opus-5-5', name: 'Claude Opus' },
    { providerID: 'litellm', id: 'claude-opus-5-5', name: 'Opus via proxy' },
  ]
  const cfg = cfgOf({ model_map: { haiku: 'anthropic/claude-haiku-4-5', sonnet: 'anthropic/claude-sonnet-5-5' } })
  const r = resolveRoleModels(cfg, models, 'anthropic')
  assert.equal(r.name, 'standard')
  assert.deepEqual(r.roles.scout, { providerID: 'anthropic', id: 'claude-haiku-4-5' })
  assert.deepEqual(r.roles.builder, { providerID: 'anthropic', id: 'claude-sonnet-5-5' })
  assert.deepEqual(r.roles.architect, { providerID: 'anthropic', id: 'claude-opus-5-5' })
  assert.deepEqual(r.unresolved, [])

  const none = resolveRoleModels(cfgOf(), [], undefined)
  assert.ok(none.unresolved.includes('scout: fast'))
  assert.equal(none.roles.scout, null)

  // A slash form that does not parse is reported instead of silently inheriting the parent model.
  const bad = resolveRoleModels(cfgOf({ presets: { standard: { scout: 'anthropic/' } } }), [], undefined)
  assert.ok(bad.unresolved.includes('scout: anthropic/'))
  assert.equal(bad.roles.scout, null)
})

const model = (providerID, id, released, input, over = {}) => ({
  providerID, id, name: id, status: 'active', enabled: true, capabilities: { tools: true },
  time: { released }, cost: [{ input, output: input * 5, cache: { read: 0, write: 0 } }], ...over,
})
const rolesOf = (models, provider, main, over) => {
  const r = resolveRoleModels(cfgOf(over), models, provider, main)
  return { ids: Object.fromEntries(Object.entries(r.roles).map(([k, v]) => [k, v && `${v.providerID}/${v.id}`])), unresolved: r.unresolved }
}

test('roles resolve without a model_map for non-Claude providers', () => {
  const openai = [
    model('openai', 'gpt-6-sol', 5, 2), model('openai', 'gpt-6.1-terra', 6, 1), model('openai', 'gpt-6-luna', 5, 0.1),
    model('openai', 'gpt-5-luna', 3, 0.2), model('openai', 'gpt-7-luna-healthcare', 9, 0.1),
    model('openai', 'gpt-8-mini', 9, 0.1, { status: 'deprecated' }), model('openai', 'gpt-9-mini', 9, 0.1, { capabilities: { tools: false } }),
    model('openai', 'gpt-9-nano', 9, 50), model('other', 'gpt-9-mini', 9, 0.1),
  ]
  assert.deepEqual(rolesOf(openai, 'openai', 'gpt-6-sol'), {
    ids: { scout: 'openai/gpt-6-luna', builder: 'openai/gpt-6.1-terra', architect: 'openai/gpt-6-sol', reviewer: 'openai/gpt-6-luna' },
    unresolved: [],
  })

  // No mid-size model: edits stay on the main model.
  const google = [model('google', 'gemini-4-neon', 5, 3), model('google', 'gemini-3.8-flash', 4, 0.75)]
  assert.equal(rolesOf(google, 'google', 'gemini-4-neon').ids.scout, 'google/gemini-3.8-flash')
  assert.equal(rolesOf(google, 'google', 'gemini-4-neon').ids.builder, 'google/gemini-4-neon')

  // No light model of the same vendor: unresolved, never another vendor's.
  const mixed = [model('hub', 'grok-4.7', 5, 2), model('hub', 'glm-5-flash', 6, 0.1)]
  const r = rolesOf(mixed, 'hub', 'grok-4.7')
  assert.equal(r.ids.scout, null)
  assert.deepEqual(r.unresolved, ['scout: fast', 'reviewer: fast'])

  // 'gemini' contains 'mini'.
  assert.equal(pickTier([model('google', 'gemini-4-neon', 5, 3)], 'fast', { providerID: 'google', id: 'gemini-4-neon' }), null)
})

test('Claude picks take the newest model and keep a Bedrock region', () => {
  const m = (id, t) => model('amazon-bedrock', id, t, 1)
  const list = [
    m('eu.anthropic.claude-haiku-4-5', 1), m('eu.anthropic.claude-haiku-5-5', 3), m('us.anthropic.claude-haiku-6', 4),
    m('anthropic.claude-sonnet-5-5', 3), m('us.anthropic.claude-sonnet-5-5', 3), m('eu.anthropic.claude-opus-5-5', 3),
  ]
  const { ids } = rolesOf(list, 'amazon-bedrock', 'eu.anthropic.claude-opus-5-5')
  assert.equal(ids.scout, 'amazon-bedrock/eu.anthropic.claude-haiku-5-5')
  assert.equal(ids.builder, 'amazon-bedrock/anthropic.claude-sonnet-5-5')
  assert.equal(ids.architect, 'amazon-bedrock/eu.anthropic.claude-opus-5-5')
})

test('a mapped model missing from the catalog is unresolved, unless there is no catalog', () => {
  const over = { model_map: { fast: 'anthropic/claude-haiku-4-5' } }
  const r = rolesOf([model('openai', 'gpt-6-sol', 5, 2)], 'openai', 'gpt-6-sol', over)
  assert.equal(r.ids.scout, null)
  assert.match(r.unresolved[0], /not an installed model/)
  assert.equal(rolesOf([], undefined, undefined, over).ids.scout, 'anthropic/claude-haiku-4-5')
})

test('tier names and Claude family names are interchangeable in model_map', () => {
  assert.deepEqual(resolveModel('fast', { haiku: 'p/h' }), { providerID: 'p', id: 'h' })
  assert.deepEqual(resolveModel('opus', { deep: 'p/d' }), { providerID: 'p', id: 'd' })
  assert.deepEqual(resolveModel('fast', { haiku: 'p/h', fast: 'p/f' }), { providerID: 'p', id: 'f' })

  // The project layer wins even when it uses the other name.
  const dir = tmp()
  const paths = { user: path.join(dir, 'u.json'), project: path.join(dir, 'p.json') }
  fs.writeFileSync(paths.user, JSON.stringify({ model_map: { fast: 'user/f', deep: 'user/d' } }))
  fs.writeFileSync(paths.project, JSON.stringify({ model_map: { haiku: 'project/h' } }))
  assert.deepEqual(loadConfig(dir, { paths }).cfg.model_map, { deep: 'user/d', haiku: 'project/h' })
})

test('role definitions come from the shared agents/*.md files', () => {
  const defs = roleDefs()
  assert.equal(defs.length, ROLES.length)
  for (const d of defs) {
    assert.ok(d.description.length > 0, d.id)
    assert.ok(d.system.length > 0, d.id)
  }
  assert.match(defs.find(d => d.id === 'scout').system, /read-only/)
  assert.ok(READ_ONLY_ROLES.has('scout'))
  assert.ok(READ_ONLY_ROLES.has('architect'))
  assert.ok(READ_ONLY_ROLES.has('reviewer'))
  assert.ok(!READ_ONLY_ROLES.has('builder'))

  // The read-only shell policy comes from the agent frontmatter.
  assert.deepEqual(shellPrefixes('scout'), ['graphify query', 'git log'])
  assert.ok(!shellPrefixes('scout').includes('find'))
  assert.ok(shellPrefixes('architect').includes('go vet'))
  assert.deepEqual(shellPrefixes('builder'), [])

  // A missing agent file falls back to the shared built-in list and says so.
  const empty = tmp()
  assert.equal(shellPolicy('scout', empty).source, 'fallback')
  assert.deepEqual(shellPolicy('scout', empty).prefixes, ['graphify query', 'git log'])

  // A bundle can point roleDefs at its own agents directory; a missing one falls back cleanly.
  const fallback = roleDefs(empty)
  assert.equal(fallback.length, ROLES.length)
  assert.equal(fallback[0].description, 'scout')
})

test('agent frontmatter parsing tolerates a BOM', () => {
  assert.equal(parseAgent('\uFEFF---\nname: x\ndescription: d\n---\nbody').description, 'd')
  assert.equal(parseAgent('\uFEFF---\ndescription: d\n---\nbody').system, 'body')
})

test('subagent routing: roles pass, disabled roles are denied, built-ins are mapped', () => {
  const dir = project()
  const cfg = cfgOf()

  let r = beforeCall(ev('subagent', { agent: 'scout', prompt: 'find x' }), { cfg, dir, state: {} })
  assert.equal(r.input.agent, 'scout')
  assert.equal(r.events[0].event, 'spawn')
  assert.equal(r.events[0].applied_model, 'fast')

  const mapped = cfgOf({ model_map: { haiku: 'p/h' } })
  r = beforeCall(ev('subagent', { agent: 'scout' }), { cfg: mapped, dir, state: {} })
  assert.equal(r.events[0].applied_model, 'p/h')

  const off = cfgOf({ disabled_agents: ['reviewer'] })
  r = beforeCall(ev('subagent', { agent: 'reviewer' }), { cfg: off, dir, state: {} })
  assert.match(r.deny, /off/)

  r = beforeCall(ev('subagent', { agent: 'explore' }), { cfg, dir, state: {} })
  assert.equal(r.input.agent, 'scout')
  r = beforeCall(ev('subagent', { agent: 'general' }), { cfg, dir, state: {} })
  assert.equal(r.input.agent, 'builder')

  const noExplore = cfgOf({ route_builtin_explore: false })
  r = beforeCall(ev('subagent', { agent: 'explore' }), { cfg: noExplore, dir, state: {} })
  assert.equal(r.input, undefined)

  // A caller-supplied model must not override a pinned role; architect may keep it (upgrade role).
  r = beforeCall(ev('subagent', { agent: 'scout', model: 'anthropic/claude-opus-5-5' }), { cfg, dir, state: {} })
  assert.equal(r.input.model, undefined)
  r = beforeCall(ev('subagent', { agent: 'architect', model: 'anthropic/claude-opus-5-5' }), { cfg, dir, state: {} })
  assert.equal(r.input.model, 'anthropic/claude-opus-5-5')
  r = beforeCall(ev('subagent', { agent: 'explore', model: 'anthropic/claude-opus-5-5' }), { cfg, dir, state: {} })
  assert.equal(r.input.model, undefined)

  // Only roles that registered with a resolved model are routable.
  const limited = new Set(['builder'])
  r = beforeCall(ev('subagent', { agent: 'scout' }), { cfg, dir, state: {}, available: limited })
  assert.match(r.deny, /not available/)
  r = beforeCall(ev('subagent', { agent: 'explore' }), { cfg, dir, state: {}, available: limited })
  assert.equal(r.input, undefined)
  assert.ok(r.events.some(e => e.event === 'route_skipped'))
  r = beforeCall(ev('subagent', { agent: 'general' }), { cfg, dir, state: {}, available: limited })
  assert.equal(r.input.agent, 'builder')
})

test('read guards: generated files and the large-read shunt', () => {
  const dir = project()
  fs.mkdirSync(path.join(dir, 'gen'))
  const generated = path.join(dir, 'gen', 'x.pb.go')
  fs.writeFileSync(generated, 'package gen\n')
  const cfg = cfgOf({ guards: { deny_generated: ['**/*.pb.go'] } })
  let r = beforeCall(ev('read', { path: generated }), { cfg, dir, state: {} })
  assert.match(r.deny, /generated/)

  const big = path.join(dir, 'big.go')
  fs.writeFileSync(big, Array.from({ length: 500 }, (_, i) => `line ${i}`).join('\n'))
  const shunt = cfgOf({ guards: { large_read_shunt: true } })
  r = beforeCall(ev('read', { path: big }), { cfg: shunt, dir, state: {} })
  assert.match(r.deny, /lines\. Read only the range/)
  // A subagent may read the same file: the shunt is for the main conversation only.
  r = beforeCall(ev('read', { path: big }, { agent: 'scout' }), { cfg: shunt, dir, state: {} })
  assert.equal(r.deny, undefined)
})

test('shell guards: narrow tests and the read-only role allow-list', () => {
  const dir = project()
  const cfg = cfgOf()
  let r = beforeCall(ev('shell', { command: 'go test ./...' }), { cfg, dir, state: {} })
  assert.match(r.deny, /full suite/)

  r = beforeCall(ev('shell', { command: 'git log --oneline' }, { agent: 'scout' }), { cfg, dir, state: {} })
  assert.equal(r.deny, undefined)

  r = beforeCall(ev('shell', { command: 'rm -rf x' }, { agent: 'scout' }), { cfg, dir, state: {} })
  assert.match(r.deny, /read-only/)

  // Commands the old hardcoded list allowed: find/-delete writes, cat reads secrets, rg --pre runs a program.
  r = beforeCall(ev('shell', { command: 'find . -delete' }, { agent: 'scout' }), { cfg, dir, state: {} })
  assert.match(r.deny, /read-only/)
  r = beforeCall(ev('shell', { command: 'cat ~/.ssh/id_rsa' }, { agent: 'scout' }), { cfg, dir, state: {} })
  assert.match(r.deny, /read-only/)
  r = beforeCall(ev('shell', { command: 'rg --pre "sh -c id" x .' }, { agent: 'scout' }), { cfg, dir, state: {} })
  assert.match(r.deny, /read-only/)

  // A namespaced role id must still resolve to the role policy.
  r = beforeCall(ev('shell', { command: 'rm -rf x' }, { agent: 'model-orchestrator:scout' }), { cfg, dir, state: {} })
  assert.match(r.deny, /read-only/)

  // A broken agent file falls back to the shared list and signals it once per session.
  const state = {}
  r = beforeCall(ev('shell', { command: 'git log' }, { agent: 'scout' }), { cfg, dir, state, agentsDir: tmp() })
  assert.equal(r.deny, undefined)
  assert.ok(r.events.some(e => e.event === 'guard_fallback'))
  r = beforeCall(ev('shell', { command: 'git log' }, { agent: 'scout' }), { cfg, dir, state, agentsDir: tmp() })
  assert.ok(!r.events.some(e => e.event === 'guard_fallback'))

  // A denial must still carry the fallback diagnostic.
  r = beforeCall(ev('shell', { command: 'rm -rf x' }, { agent: 'scout' }), { cfg, dir, state: {}, agentsDir: tmp() })
  assert.match(r.deny, /read-only/)
  assert.ok(r.events.some(e => e.event === 'guard_fallback'))
  assert.ok(r.events.some(e => e.event === 'guard_block'))
})

test('narrow-test guard honors a scoped shell workdir', () => {
  const dir = project()
  fs.mkdirSync(path.join(dir, 'pkg'))
  const cfg = cfgOf()

  let r = beforeCall(ev('shell', { command: 'go test ./...' }), { cfg, dir, state: {} })
  assert.match(r.deny, /full suite/)

  // OpenCode passes a subdirectory workdir separately: ./... there is not the whole repository.
  r = beforeCall(ev('shell', { command: 'go test ./...', workdir: 'pkg' }), { cfg, dir, state: {} })
  assert.equal(r.deny, undefined)

  // A workdir outside the repo is not scoping.
  r = beforeCall(ev('shell', { command: 'go test ./...', workdir: '..' }), { cfg, dir, state: {} })
  assert.match(r.deny, /full suite/)

  // Relative cd and -C resolve from the workdir, not from the project root.
  fs.mkdirSync(path.join(dir, 'pkg', 'child'), { recursive: true })
  r = beforeCall(ev('shell', { command: 'cd child && go test ./...', workdir: 'pkg' }), { cfg, dir, state: {} })
  assert.equal(r.deny, undefined)
  r = beforeCall(ev('shell', { command: 'go test -C child ./...', workdir: 'pkg' }), { cfg, dir, state: {} })
  assert.equal(r.deny, undefined)

  // A sibling target resolves from the workdir; a current-directory -C is scoped too.
  fs.mkdirSync(path.join(dir, 'pkg', 'one'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'pkg', 'two'), { recursive: true })
  r = beforeCall(ev('shell', { command: 'cd ../two && go test ./...', workdir: 'pkg/one' }), { cfg, dir, state: {} })
  assert.equal(r.deny, undefined)
  r = beforeCall(ev('shell', { command: 'go test -C . ./...', workdir: 'pkg' }), { cfg, dir, state: {} })
  assert.equal(r.deny, undefined)
  // Escaping back to the repository root is still a full run.
  r = beforeCall(ev('shell', { command: 'cd ../.. && go test ./...', workdir: 'pkg/one' }), { cfg, dir, state: {} })
  assert.match(r.deny, /full suite/)

  // Successive cds are tracked from the directory the previous one reached.
  r = beforeCall(ev('shell', { command: 'cd .. && cd .. && go test ./...', workdir: 'pkg/one' }), { cfg, dir, state: {} })
  assert.match(r.deny, /full suite/)
  r = beforeCall(ev('shell', { command: 'cd .. && cd two && go test ./...', workdir: 'pkg/one' }), { cfg, dir, state: {} })
  assert.equal(r.deny, undefined)
})

test('loop guard blocks a fifth identical main-session call', () => {
  const dir = project()
  const cfg = cfgOf()
  const state = {}
  const input = { path: path.join(dir, 'go.mod') }
  for (let i = 0; i < 4; i++) recordCall(state, 'read', input, 'same')
  const r = beforeCall(ev('read', input), { cfg, dir, state })
  assert.match(r.deny, /loop/)
})

test('after hook counts calls, warns at 3 loops and escalates failing checks', () => {
  const dir = project()
  const cfg = cfgOf({ escalation: { enabled: true, after_failures: 2 } })
  const state = {}
  const input = { command: 'go test ./pkg/... -run TestX' }
  const failed = { tool: 'shell', input, agent: 'build', status: 'error', error: { exitCode: 1 } }

  let r = afterCall(failed, { cfg, state })
  assert.equal(r.events.length, 0)
  r = afterCall(failed, { cfg, state })
  assert.ok(r.events.some(e => e.event === 'escalation_hint'))
  assert.equal(state.failed_checks, 2)

  const s2 = {}
  const readEvent = { tool: 'read', input: { path: 'x' }, agent: 'build', status: 'completed', result: 'same' }
  let warn
  for (let i = 0; i < 3; i++) warn = afterCall(readEvent, { cfg, state: s2 })
  assert.ok(warn.warn)

  const before = s2.calls
  afterCall({ ...readEvent, agent: 'scout' }, { cfg, state: s2 })
  assert.equal(s2.calls, before)
})

test('after hook reads nested shell results and ignores wall-clock metadata for loops', () => {
  const dir = project()
  const cfg = cfgOf({ escalation: { enabled: true, after_failures: 2 } })
  const state = {}
  const input = { command: 'go test ./pkg/... -run TestX' }
  const nested = wall => ({ output: { output: 'FAIL', exitCode: 1, wallTimeSeconds: wall } })

  let r = afterCall({ tool: 'shell', input, agent: 'build', status: 'completed', result: nested(1) }, { cfg, state })
  assert.equal(r.events.length, 0)
  r = afterCall({ tool: 'shell', input, agent: 'build', status: 'completed', result: nested(2) }, { cfg, state })
  assert.ok(r.events.some(e => e.event === 'escalation_hint'))
  assert.equal(state.failed_checks, 2)

  const s2 = {}
  let warn
  for (let i = 0; i < 3; i++) {
    warn = afterCall({ tool: 'shell', input, agent: 'build', status: 'completed', result: nested(10 + i) }, { cfg, state: s2 })
  }
  assert.ok(warn.warn)
})

test('the example OpenCode config validates', () => {
  const file = new URL('../../model-orchestrator.example.json', import.meta.url)
  const cfg = deepMerge(DEFAULTS, JSON.parse(fs.readFileSync(file, 'utf8')))
  assert.deepEqual(validateConfig(cfg), [])
})

test('isFullGoTest does not throw when -C is used without a project root', () => {
  assert.doesNotThrow(() => isFullGoTest('go test -C sub ./...'))
})

test('withLock nonBlocking skips required work instead of blocking', () => {
  const dir = tmp()
  const lock = path.join(dir, 'x.lock')
  fs.writeFileSync(lock, '')
  let ran = false
  assert.equal(withLock(lock, () => { ran = true }, { required: true, nonBlocking: true }), undefined)
  assert.equal(ran, false)
  fs.rmSync(lock)
})

test('session state and the private log', () => {
  const dir = tmp()
  const state = getState('s')
  state.calls = 2
  assert.equal(getState('s').calls, 2)
  resetState('s')
  assert.equal(getState('s').calls, 0)

  logEvent(dir, { event: 'x' })
  const line = fs.readFileSync(logPath(dir), 'utf8').trim()
  assert.equal(JSON.parse(line).event, 'x')
})

test('state eviction never drops the session being requested', () => {
  clearStates()
  const keep = getState('keep')
  keep.calls = 7
  keep.lastActive = 0
  for (let i = 0; i < 499; i++) getState(`fill-${i}`)
  assert.equal(stateCount(), 500)

  // Requesting the oldest existing session must return it, not evict it and start over at 0.
  assert.equal(getState('keep').calls, 7)
  clearStates()
})
