// OpenCode commands: init/preset/status/doctor/resume and the model-driven prompt builders.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  initProject, setPreset, statusReport, statusAll, doctorReport, resumeHandoff,
  handoffPrompt, rememberPrompt, playbookPrompt,
} from '../../lib/opencode/commands.mjs'
import { loadConfig, configPaths } from '../../lib/opencode/config.mjs'
import { logPath } from '../../lib/opencode/session.mjs'

const tmp = (p = 'mo-oc-cmd-') => fs.mkdtempSync(path.join(os.tmpdir(), p))

const example = () => ({
  preset: 'standard',
  presets: {
    eco: { scout: 'haiku', builder: 'haiku', architect: 'sonnet', reviewer: 'off' },
    standard: { scout: 'haiku', builder: 'sonnet', architect: 'opus', reviewer: 'haiku' },
    max: { scout: 'sonnet', builder: 'sonnet', architect: 'opus', reviewer: 'sonnet' },
  },
  model_map: { haiku: 'a/h', sonnet: 'a/s', opus: 'a/o' },
})

function withXdg(fn) {
  const old = process.env.XDG_CONFIG_HOME
  const home = tmp('mo-oc-cmd-home-')
  process.env.XDG_CONFIG_HOME = home
  try { return fn(home) } finally {
    if (old === undefined) delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME = old
  }
}

async function withXdgAsync(fn) {
  const old = process.env.XDG_CONFIG_HOME
  const home = tmp('mo-oc-cmd-home-')
  process.env.XDG_CONFIG_HOME = home
  try { return await fn(home) } finally {
    if (old === undefined) delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME = old
  }
}

const doctorCtx = () => ({
  model: { list: async () => [], default: async () => ({}) },
  agent: { list: async () => ['scout', 'builder', 'architect', 'reviewer'].map(id => ({ id, mode: 'subagent' })) },
})

test('init creates the base files and never overwrites the config', () => {
  const dir = tmp()
  const dirExample = path.join(dir, 'example.json')
  fs.writeFileSync(dirExample, JSON.stringify(example()))

  const text = initProject(dir, { examplePath: dirExample, modelMap: { haiku: 'p/h' } })
  assert.match(text, /wrote\s+\.opencode\/model-orchestrator\.json/)
  const cfg = JSON.parse(fs.readFileSync(path.join(dir, '.opencode', 'model-orchestrator.json'), 'utf8'))
  assert.equal(cfg.model_map.haiku, 'p/h')
  assert.equal(cfg.playbook_append, '.opencode/model-orchestrator/playbook.md')
  assert.ok(fs.existsSync(path.join(dir, '.opencode', 'model-orchestrator', 'playbook.md')))
  assert.ok(fs.existsSync(path.join(dir, 'agent-memory', 'INDEX.md')))
  const ignore = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8')
  assert.match(ignore, /\.opencode\/model-orchestrator\/log\.jsonl/)

  const configFile = path.join(dir, '.opencode', 'model-orchestrator.json')
  fs.writeFileSync(configFile, JSON.stringify({ preset: 'max' }))
  const again = initProject(dir, { examplePath: dirExample })
  assert.match(again, /kept\s+\.opencode\/model-orchestrator\.json/)
  assert.equal(JSON.parse(fs.readFileSync(configFile, 'utf8')).preset, 'max')
})

test('init writes only the models it was given and blocks the project\'s own full test runs', () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'vitest' } }))
  fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), '')
  const shipped = new URL('../../model-orchestrator.example.json', import.meta.url).pathname
  const text = initProject(dir, { examplePath: shipped, modelMap: { fast: 'openai/gpt-6-luna' } })
  const cfg = JSON.parse(fs.readFileSync(path.join(dir, '.opencode', 'model-orchestrator.json'), 'utf8'))
  assert.deepEqual(cfg.model_map, { fast: 'openai/gpt-6-luna' })
  assert.deepEqual(cfg.guards.narrow_tests.block, ['pnpm test $', 'pnpm run test $'])
  assert.equal(cfg.guards.loop, true)
  assert.match(text, /fast → openai\/gpt-6-luna/)

  const bare = tmp()
  initProject(bare, { examplePath: shipped, modelMap: {} })
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(bare, '.opencode', 'model-orchestrator.json'), 'utf8')).model_map, {})
})

test('doctor flags a mapped model that is not installed and suggests cheaper ones', async () => {
  await withXdgAsync(async () => {
    const dir = tmp()
    initProject(dir, { modelMap: { fast: 'anthropic/claude-haiku-4-5' } })
    const cost = (input, output) => [{ input, output, cache: { read: 0, write: 0 } }]
    const text = await doctorReport(dir, {
      model: {
        list: async () => [{ providerID: 'x', id: 'big', cost: cost(2, 10) }, { providerID: 'x', id: 'tiny', cost: cost(0.1, 0.5) }],
        default: async () => ({ providerID: 'x', id: 'big' }),
      },
      agent: doctorCtx().agent,
    })
    assert.match(text, /WARN\s+scout: fast \(anthropic\/claude-haiku-4-5 is not an installed model\)/)
    assert.match(text, /"fast": "x\/tiny"/)
  })
})

test('setPreset shows and switches presets at team/local/user scope', () => withXdg(() => {
  const dir = tmp()
  assert.match(setPreset(dir, ''), /Active preset: standard/)
  assert.match(setPreset(dir, '/mo-preset eco --team'), /Preset set to "eco"/)

  const team = setPreset(dir, 'eco --team')
  assert.match(team, /Preset set to "eco"/)
  assert.equal(loadConfig(dir).cfg.preset, 'eco')

  setPreset(dir, 'max --user')
  const user = JSON.parse(fs.readFileSync(configPaths(dir).user, 'utf8'))
  assert.equal(user.preset, 'max')
  assert.match(setPreset(dir, 'nope'), /Unknown preset/)
}))

test('status reports spawns and guard blocks from the log', () => {
  const dir = tmp()
  const file = logPath(dir)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const now = new Date().toISOString()
  fs.writeFileSync(file, [
    JSON.stringify({ ts: now, event: 'spawn', session_id: 's1', role: 'scout', applied_agent: 'scout', applied_model: 'p/h' }),
    JSON.stringify({ ts: now, event: 'spawn', session_id: 's1', role: 'builder', applied_agent: 'builder' }),
    JSON.stringify({ ts: now, event: 'guard_block', session_id: 's1', reason: 'loop' }),
  ].join('\n') + '\n')

  const text = statusReport(dir, '/mo-status --days 1')
  assert.match(text, /2 spawns/)
  assert.match(text, /1 guard blocks/)
  assert.match(text, /scout/)
  assert.match(text, /p\/h/)
  assert.match(text, /loop/)
})

test('status reports OpenCode savings from logged subagent tokens', () => {
  const dir = tmp()
  const file = logPath(dir)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const now = new Date().toISOString()
  fs.writeFileSync(file, [
    JSON.stringify({ ts: now, event: 'spawn', session_id: 's1', role: 'builder', applied_agent: 'builder', applied_model: 'litellm/global.anthropic.claude-sonnet-5-5' }),
    JSON.stringify({
      ts: now, event: 'subagent_stop', session_id: 's1', agent_type: 'model-orchestrator:builder', agent_id: 'c1',
      session_model: 'claude-code/claude-opus-5-5[1m]',
      models: { 'litellm/global.anthropic.claude-sonnet-5-5': { input: 1e6, output: 1e6, cache_read: 0, cache_write: 0 } },
    }),
  ].join('\n') + '\n')

  const text = statusReport(dir, '/mo-status --days 1')
  assert.match(text, /Estimated MO subagent cost/)
  assert.match(text, /routed\s+\$12\.00/)
  assert.match(text, /all on opus\s+\$24\.00/)
  assert.match(text, /saved on subagents\s+\$12\.00\s+\(50% cheaper\)/)
})

test('status shows routed cost without a saving when the parent model is not priced', () => {
  const dir = tmp()
  const file = logPath(dir)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const now = new Date().toISOString()
  fs.writeFileSync(file, [
    JSON.stringify({ ts: now, event: 'spawn', session_id: 's1', role: 'builder', applied_agent: 'builder', applied_model: 'litellm/global.anthropic.claude-sonnet-5-5' }),
    JSON.stringify({
      ts: now, event: 'subagent_stop', session_id: 's1', agent_type: 'model-orchestrator:builder', agent_id: 'c1',
      session_model: 'opencode-go/deepseek-v4.1-flash',
      models: { 'litellm/global.anthropic.claude-sonnet-5-5': { input: 1e6, output: 1e6, cache_read: 0, cache_write: 0 } },
    }),
  ].join('\n') + '\n')
  const text = statusReport(dir, '--days 1')
  assert.match(text, /routed\s+\$12\.00/)
  assert.match(text, /baseline\s+unknown/)
  assert.match(text, /parent model with no price/)
  assert.match(text, /saved on subagents\s+—/)
})

test('status --all aggregates OpenCode savings across projects', () => {
  const root = tmp('mo-oc-all-')
  const now = new Date().toISOString()
  const stop = {
    ts: now, event: 'subagent_stop', session_id: 's1', agent_type: 'model-orchestrator:builder', agent_id: 'c1',
    session_model: 'claude-code/claude-opus-5-5[1m]',
    models: { 'litellm/global.anthropic.claude-sonnet-5-5': { input: 1e6, output: 1e6, cache_read: 0, cache_write: 0 } },
  }
  const spawn = { ts: now, event: 'spawn', session_id: 's2', role: 'scout', applied_agent: 'scout', applied_model: 'opencode-go/claude-haiku-5-5' }
  try {
    for (const [name, events] of [['a', [spawn, stop]], ['b', [spawn]]]) {
      const file = path.join(root, name, '.opencode/model-orchestrator/log.jsonl')
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, events.map(e => JSON.stringify(e)).join('\n') + '\n')
    }
    const text = statusAll({ root, days: 1 })
    assert.match(text, /All projects under .*2 with activity/)
    assert.match(text, /\ba\b.*\$12\.00.*\$24\.00.*\$12\.00\s+\(50%\)/)
    assert.match(text, /\bb\b.*—.*—.*—/)
    assert.match(text, /TOTAL\s+2\s+\$12\.00\s+\$24\.00\s+\$12\.00\s+\(50%\)/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('doctor resolves models and checks registered agents', async () => {
  await withXdgAsync(async () => {
    const dir = tmp()
    initProject(dir, { examplePath: undefined })
    const models = [
      { providerID: 'p', id: 'claude-haiku-5-5' },
      { providerID: 'p', id: 'claude-sonnet-5-5' },
      { providerID: 'p', id: 'claude-opus-5-5' },
    ]
    const ctx = {
      model: { list: async () => models, default: async () => ({ providerID: 'p' }) },
      agent: { list: async () => ['scout', 'builder', 'architect', 'reviewer'].map(id => ({ id, mode: 'subagent' })) },
    }
    const text = await doctorReport(dir, ctx)
    assert.match(text, /preset standard/)
    assert.match(text, /scout: fast → p\/claude-haiku/)
    assert.match(text, /builder: balanced → p\/claude-sonnet/)
    assert.match(text, /architect: deep → p\/claude-opus/)
    assert.match(text, /scout agent registered/)
  })
})

test('doctor accepts a user-level config when the project has none', async () => {
  await withXdgAsync(async (home) => {
    const dir = tmp('mo-oc-cmd-proj-')
    fs.mkdirSync(path.join(home, 'opencode'), { recursive: true })
    fs.writeFileSync(path.join(home, 'opencode', 'model-orchestrator.json'), JSON.stringify(example()))
    const text = await doctorReport(dir, doctorCtx())
    assert.match(text, /no project config; using user config/)
    assert.doesNotMatch(text, /WARN\s+no project config/)
  })
})

test('doctor warns when there is no config at any layer', async () => {
  await withXdgAsync(async () => {
    const text = await doctorReport(tmp('mo-oc-cmd-proj-'), doctorCtx())
    assert.match(text, /WARN\s+no config found; run \/mo-init/)
  })
})

test('resume loads and discards the pending handoff note', () => {
  const dir = tmp()
  assert.equal(resumeHandoff(dir).note, false)

  const pending = path.join(dir, '.opencode', 'model-orchestrator', 'handoff.md')
  fs.mkdirSync(path.dirname(pending), { recursive: true })
  fs.writeFileSync(pending, '# Handoff\n## Goal\nShip it\n')
  const loaded = resumeHandoff(dir)
  assert.equal(loaded.note, true)
  assert.match(loaded.text, /<handoff-from-previous-session>/)
  assert.match(loaded.text, /Ship it/)

  const discarded = resumeHandoff(dir, '--discard')
  assert.equal(discarded.note, false)
  assert.ok(!fs.existsSync(pending))
  assert.ok(fs.existsSync(path.join(dir, '.opencode', 'model-orchestrator', 'handoff.discarded.md')))
})

test('the model-driven prompts point at the OpenCode paths', () => {
  const dir = '/tmp/project'
  assert.match(handoffPrompt(dir), /\.opencode\/model-orchestrator\/handoff\.md/)
  assert.match(rememberPrompt(dir, '/mo-remember a finding'), /agent-memory/)
  assert.match(rememberPrompt(dir, '/mo-remember a finding'), /a finding/)
  assert.match(playbookPrompt(dir, '/mo-playbook tests'), /\.opencode\/model-orchestrator\/playbook\.md/)
  assert.match(playbookPrompt(dir, '/mo-playbook tests'), /tests/)
})
