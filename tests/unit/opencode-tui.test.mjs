// The OpenCode TUI HUD is rendered from these pure segments, so they can be tested without a terminal.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ROLE_ICONS, SPINNER, hudChip, hudLine, hudParts, isRunning, lastAgent, modelLabel, providerLabel,
  roleOf, routingSavings, runningGroups, subagents,
} from '../../lib/opencode/tui.mjs'

const session = (id, agent, providerID, model, { running = false, updated = 0, tokens } = {}) => ({
  id, agent, model: { providerID, id: model },
  status: running ? 'running' : 'idle', time: { updated },
  ...(tokens ? { tokens } : {}),
})
const strip = a => a.map(({ tokens, modelID, ...rest }) => rest)
const root = session('r', 'build', 'opencode-go', 'deepseek-v4.1-flash')

test('roleOf strips both host prefixes and names an unknown agent "agent"', () => {
  assert.equal(roleOf('model-orchestrator/scout'), 'scout')
  assert.equal(roleOf('model-orchestrator:builder'), 'builder')
  assert.equal(roleOf('architect'), 'architect')
  assert.equal(roleOf(undefined), 'agent')
})

test('modelLabel prefers the family alias and shortens unknown ids', () => {
  assert.equal(modelLabel({ id: 'claude-haiku-5-5' }), 'haiku')
  assert.equal(modelLabel({ id: 'global.anthropic.claude-sonnet-5-5' }), 'sonnet')
  assert.equal(modelLabel({ id: 'gpt-6-luna' }), 'gpt-6-luna')
  assert.equal(modelLabel({ id: 'x'.repeat(30) }), `${'x'.repeat(21)}…`)
  assert.equal(modelLabel(null), 'inherit')
})

test('providerLabel shortens known provider ids and keeps others', () => {
  assert.equal(providerLabel({ providerID: 'amazon-bedrock' }), 'bedrock')
  assert.equal(providerLabel({ providerID: 'opencode-go' }), 'go')
  assert.equal(providerLabel({ providerID: 'claude-code' }), 'claude')
  assert.equal(providerLabel({ providerID: 'litellm' }), 'litellm')
  assert.equal(providerLabel(null), '')
})

test('subagents excludes the main session and sessions without an agent', () => {
  const agents = subagents([
    root,
    session('a', 'model-orchestrator/scout', 'opencode-go', 'claude-haiku-5-5', { running: true }),
    { id: 'b', model: { providerID: 'x', id: 'y' } },
  ], 'r')
  assert.deepEqual(strip(agents), [{ id: 'a', role: 'scout', model: 'haiku', provider: 'go', running: true, at: 0, modelRef: 'opencode-go/claude-haiku-5-5' }])
})

test('running groups split by provider, count parallel agents and keep spawn order', () => {
  const agents = subagents([
    root,
    session('a', 'scout', 'opencode-go', 'claude-haiku-5-5', { running: true }),
    session('b', 'scout', 'opencode-go', 'claude-haiku-5-5', { running: true }),
    session('c', 'builder', 'litellm', 'global.anthropic.claude-sonnet-5-5', { running: true }),
    session('d', 'builder', 'amazon-bedrock', 'global.anthropic.claude-sonnet-5-5', { running: true }),
    session('e', 'builder', 'litellm', 'global.anthropic.claude-sonnet-5-5'),
  ], 'r')
  assert.deepEqual(runningGroups(agents), [
    { role: 'scout', model: 'haiku', provider: 'go', n: 2 },
    { role: 'builder', model: 'sonnet', provider: 'litellm', n: 1 },
    { role: 'builder', model: 'sonnet', provider: 'bedrock', n: 1 },
  ])
  assert.equal(isRunning(agents), true)
  assert.equal(isRunning([]), false)
})

test('lastAgent picks the most recently updated subagent, running or done', () => {
  const agents = subagents([
    root,
    session('a', 'scout', 'opencode-go', 'claude-haiku-5-5', { updated: 10 }),
    session('b', 'builder', 'litellm', 'global.anthropic.claude-sonnet-5-5', { updated: 20 }),
  ], 'r')
  assert.equal(lastAgent(agents).role, 'builder')
})

test('running line: brand pill, spinner, role icon, model·provider, count, done and cost', () => {
  const agents = subagents([
    root,
    session('a', 'scout', 'opencode-go', 'claude-haiku-5-5', { running: true }),
    session('b', 'scout', 'opencode-go', 'claude-haiku-5-5', { running: true }),
    session('c', 'architect', 'amazon-bedrock', 'global.anthropic.claude-opus-5-5', { running: true }),
    session('d', 'builder', 'litellm', 'global.anthropic.claude-sonnet-5-5'),
  ], 'r')
  const line = hudLine('threeway', { agents, savings: { saved: 1.7, baseline: 3 }, frame: 2 })
  assert.equal(line,
    ` ◆ MO  threeway  │  ${SPINNER[2]} ${ROLE_ICONS.scout} scout haiku·go ×2   ${SPINNER[2]} ${ROLE_ICONS.architect} architect opus·bedrock  │  ✓ 1 done  │  ▼ 57% cheaper · subagents`)
  const parts = hudParts('threeway', { agents })
  assert.equal(parts[0].tone, 'pill')
  assert.ok(parts.some(p => p.tone === 'active' && p.role === 'architect'))
  assert.ok(parts.some(p => p.tone === 'provider' && p.text === '·bedrock'))
})

test('idle line: last route, ready state and config errors', () => {
  const agents = subagents([
    root,
    session('a', 'architect', 'amazon-bedrock', 'global.anthropic.claude-opus-5-5', { updated: 5 }),
  ], 'r')
  assert.equal(hudLine('eco', { agents }), ` ◆ MO  eco  │  ${ROLE_ICONS.architect} last architect opus·bedrock  │  ✓ 1 done`)
  assert.equal(hudLine('eco', {}), ' ◆ MO  eco  │  ● ready')
  assert.equal(hudLine('eco', { errors: 2 }), ' ◆ MO  eco  │  ● ready  │  ⚠ 2 config')
  assert.equal(hudChip('max').map(p => p.text).join(''), ' ◆ MO  max')
  assert.equal(hudChip('max', { errors: 1 }).map(p => p.text).join(''), ' ◆ MO  max ⚠ 1')
})

test('routingSavings prices MO subagent tokens against the main session model', () => {
  const tokens = { input: 1e6, output: 1e6, reasoning: 0, cache: { read: 0, write: 0 } }
  const agents = subagents([
    root,
    session('a', 'builder', 'litellm', 'global.anthropic.claude-sonnet-5-5', { tokens }),
    session('b', 'oracle', 'x', 'claude-haiku-5-5', { tokens }),
  ], 'r')
  // Sonnet $12 routed vs Opus $24 baseline; the non-MO oracle is ignored.
  assert.deepEqual(routingSavings(agents, { providerID: 'claude-code', id: 'claude-opus-5-5[1m]' }), { routed: 12, baseline: 24, saved: 12 })
  assert.equal(routingSavings(agents, { providerID: 'opencode-go', id: 'deepseek-v4.1-flash' }), null)
  assert.equal(routingSavings([], { id: 'claude-opus-5-5' }), null)
})

test('the bar shows the saving as a percentage, never the session total', () => {
  assert.match(hudLine('t', { savings: { saved: 0.42, baseline: 0.74 } }), /▼ 57% cheaper · subagents$/)
  assert.match(hudLine('t', { savings: { saved: -0.3, baseline: 1 } }), /▲ 30% extra · subagents$/)
  assert.doesNotMatch(hudLine('t', { savings: { saved: 0.001, baseline: 1 } }), /cheaper|extra/)
  assert.doesNotMatch(hudLine('t', { savings: { saved: 0.001, baseline: 0.002 } }), /cheaper|extra/)
  assert.doesNotMatch(hudLine('t', { savings: null }), /[$%]/)
})

test('the HUD says when roles have no usable model', () => {
  assert.match(hudLine('standard', { unresolved: ['scout: fast', 'reviewer: fast'] }), /⚠ 2 roles without a model · \/mo-doctor/)
  assert.doesNotMatch(hudLine('standard', { unresolved: ['scout: fast'] }), /ready/)
  assert.match(hudChip('standard', { unresolved: ['scout: fast'] }).map(p => p.text).join(''), /⚠ 1/)
})
