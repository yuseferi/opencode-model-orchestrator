// OpenCode token telemetry: mapping child Session.Info to the log's subagent_stop shape.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { agentName, hasTokens, stopRecord, tokenTotals, trackUsage } from '../../lib/opencode/usage.mjs'
import { logPath } from '../../lib/opencode/session.mjs'

const model = (providerID, id) => ({ providerID, id })
const info = (over = {}) => ({
  id: 'child-1', parentID: 'parent-1', agent: 'builder',
  model: model('litellm', 'global.anthropic.claude-sonnet-5-5'),
  cost: 0.07,
  tokens: { input: 100, output: 20, reasoning: 5, cache: { read: 50, write: 10 } },
  ...over,
})

test('agentName strips the plugin prefix', () => {
  assert.equal(agentName('model-orchestrator/builder'), 'builder')
  assert.equal(agentName('model-orchestrator:architect'), 'architect')
  assert.equal(agentName('scout'), 'scout')
  assert.equal(agentName(undefined), 'subagent')
})

test('tokenTotals folds reasoning into output and maps cache fields', () => {
  assert.deepEqual(tokenTotals(info()), { input: 100, output: 25, cache_read: 50, cache_write: 10 })
  assert.equal(hasTokens(tokenTotals(info())), true)
  assert.equal(hasTokens(tokenTotals({ tokens: { input: 0, output: 0, reasoning: 0, cache: {} } })), false)
})

test('stopRecord emits the shared savings shape', () => {
  assert.deepEqual(stopRecord({ parentID: 'parent-1', agent: 'builder', info: info(), parentModel: 'claude-code/claude-opus-5-5[1m]' }), {
    event: 'subagent_stop',
    session_id: 'parent-1',
    agent_type: 'model-orchestrator:builder',
    agent_id: 'child-1',
    session_model: 'claude-code/claude-opus-5-5[1m]',
    models: { 'litellm/global.anthropic.claude-sonnet-5-5': { input: 100, output: 25, cache_read: 50, cache_write: 10 } },
    // No price book: the built-in Claude table prices both by family name.
    rates: { 'litellm/global.anthropic.claude-sonnet-5-5': { input: 2, output: 10, cache_read: 0.10, cache_write: 2.50 } },
    session_rates: { input: 4, output: 20, cache_read: 0.20, cache_write: 5 },
    cost: 0.07,
    source: 'opencode',
  })
  assert.equal(stopRecord({ parentID: null, agent: 'builder', info: info(), parentModel: null }), null)
  assert.equal(stopRecord({ parentID: 'p', agent: 'builder', info: info({ tokens: { input: 0, output: 0, cache: {} } }), parentModel: null }), null)
})

test('trackUsage ignores child sessions from another project', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-oc-usage-other-'))
  try {
    const ctx = {
      event: {
        subscribe: () => (async function* () {
          yield { type: 'session.execution.succeeded', data: { sessionID: 'child-1' } }
        })(),
      },
      session: {
        get: async ({ sessionID }) => ({
          data: sessionID === 'child-1'
            ? info({ location: { directory: '/some/other/project' } })
            : { id: 'parent-1', model: model('claude-code', 'claude-opus-5-5[1m]') },
        }),
      },
    }
    const stop = trackUsage(ctx, dir)
    await new Promise(r => setTimeout(r, 100))
    stop()
    assert.equal(fs.existsSync(logPath(dir)), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('trackUsage logs one subagent_stop for a terminal child session', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-oc-usage-'))
  try {
    const ctx = {
      event: {
        subscribe: () => (async function* () {
          yield { type: 'session.execution.succeeded', data: { sessionID: 'child-1' } }
        })(),
      },
      session: {
        get: async ({ sessionID }) => ({
          data: sessionID === 'child-1'
            ? info({ location: { directory: dir } })
            : { id: 'parent-1', model: model('claude-code', 'claude-opus-5-5[1m]') },
        }),
      },
    }
    const stop = trackUsage(ctx, dir)
    const file = logPath(dir)
    const deadline = Date.now() + 2000
    while (!fs.existsSync(file) && Date.now() < deadline) await new Promise(r => setTimeout(r, 10))
    stop()
    const events = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(JSON.parse)
    const stopEvent = events.find(e => e.event === 'subagent_stop')
    assert.ok(stopEvent)
    assert.equal(stopEvent.session_id, 'parent-1')
    assert.equal(stopEvent.session_model, 'claude-code/claude-opus-5-5[1m]')
    assert.equal(stopEvent.models['litellm/global.anthropic.claude-sonnet-5-5'].output, 25)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
