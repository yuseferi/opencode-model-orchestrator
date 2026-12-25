#!/usr/bin/env node
// Load the packed OpenCode package the way a consumer would: extract the tarball outside the repo,
// stub the host SDK, and verify the shipped prompts and shell policy are used.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const tgz = process.argv[2]
if (!tgz) {
  console.error('usage: package-smoke.mjs <package.tgz>')
  process.exit(1)
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-opencode-pkg-'))
const pkgDir = path.join(temp, 'node_modules', 'opencode-model-orchestrator')
const stubDir = path.join(temp, 'node_modules', '@opencode', 'plugin')
fs.mkdirSync(pkgDir, { recursive: true })
fs.mkdirSync(stubDir, { recursive: true })
fs.mkdirSync(path.join(temp, 'proj', '.opencode'), { recursive: true })

try {
  execFileSync('tar', ['-xzf', path.resolve(tgz), '-C', pkgDir, '--strip-components=1'], { stdio: 'inherit' })
  const manifest = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'))
  if (manifest.exports?.['./tui'] !== './tui.tsx' || !fs.existsSync(path.join(pkgDir, 'tui.tsx')) ||
      !fs.existsSync(path.join(pkgDir, 'dist', 'tui-data.js'))) {
    console.error('opencode package smoke failed: the TUI part is not exported')
    process.exit(1)
  }
  fs.writeFileSync(path.join(stubDir, 'package.json'), JSON.stringify({ name: '@opencode/plugin', type: 'module', exports: { '.': './index.js', './tui': './index.js' } }))
  fs.writeFileSync(path.join(stubDir, 'index.js'), 'export const Plugin = { define: (p) => p }\nexport const usePlugin = () => ({})\n')
  fs.writeFileSync(path.join(temp, 'proj', '.opencode', 'model-orchestrator.json'), '{}\n')

  fs.writeFileSync(path.join(temp, 'smoke.mjs'), `
import fs from 'node:fs'
import plugin from 'opencode-model-orchestrator'
const dir = new URL('./proj', import.meta.url).pathname
const hooks = {}, agents = {}, commands = {}, sessionHooks = {}
const synthetic = [], sent = []
const main = { providerID: 'openai', id: 'gpt-6-sol' }
let catalog = [main, { providerID: 'openai', id: 'gpt-6-luna' }]
let transformAgents
const ctx = {
  location: { directory: dir },
  model: { default: async () => ({ location: {}, data: main }), list: async () => ({ location: {}, data: catalog }) },
  agent: {
    transform: async (cb) => {
      transformAgents = () => cb({
        update: (id, fn) => { const a = {}; fn(a); agents[id] = a },
        get: (id) => agents[id],
        list: () => [], remove: () => {}, default: () => {},
      })
      transformAgents()
      return { dispose: async () => {} }
    },
    reload: async () => transformAgents(),
    list: async () => ({ location: {}, data: [] }),
  },
  tool: { hook: async (name, cb) => { hooks[name] = cb; return { dispose: async () => {} } } },
  session: {
    hook: async (name, cb) => { sessionHooks[name] = cb; return { dispose: async () => {} } },
    get: async () => ({ location: {}, data: {} }),
    synthetic: async ({ text }) => { synthetic.push(text) },
    prompt: async ({ text }) => { sent.push(text) },
  },
  command: {
    transform: async (cb) => { cb({ add: (def) => { commands[def.name] = def } }); return { dispose: async () => {} } },
  },
}
await plugin.setup(ctx)
const before = hooks['execute.before']
let allowed = true, blocked = false
try { await before({ tool: 'shell', input: { command: 'git log' }, agent: 'scout', sessionID: 's1' }) } catch { allowed = false }
try { await before({ tool: 'shell', input: { command: 'find . -delete' }, agent: 'scout', sessionID: 's1' }) } catch { blocked = true }
const registered = ['scout', 'builder', 'architect', 'reviewer'].every((r) => agents[r]?.mode === 'subagent')
const rolePrompts = ['scout', 'builder', 'architect', 'reviewer'].every((r) =>
  agents[r]?.description && agents[r].description !== r &&
  agents[r]?.system && agents[r].system !== 'You are ' + r + '.')
const commandNames = ['mo-init', 'mo-preset', 'mo-status', 'mo-doctor', 'mo-handoff', 'mo-resume', 'mo-remember', 'mo-playbook']
const commandOk = commandNames.every((name) => commands[name])
await commands['mo-init'].execute({ sessionID: 's1', prompt: { text: '' }, delivery: 'steer' })
const configOk = fs.existsSync(dir + '/.opencode/model-orchestrator.json')
const promptEvent = { sessionID: 's1', prompt: { text: 'hello' }, delivery: 'steer' }
await sessionHooks['prompt'](promptEvent)
const playbookOk = /<model-orchestrator-playbook>/.test(promptEvent.prompt.text || '') &&
  /Use subagent: scout — read-only code search/.test(promptEvent.prompt.text || '') &&
  promptEvent.prompt.text.endsWith('hello')
fs.writeFileSync(dir + '/.opencode/model-orchestrator.json', JSON.stringify({ playbook: 'off' }))
const offPrompt = { sessionID: 's2', prompt: { text: 'hello' }, delivery: 'steer' }
await sessionHooks['prompt'](offPrompt)
const playbookOffOk = offPrompt.prompt.text === 'hello'
let guardWithPlaybookOff = false
try { await before({ tool: 'shell', input: { command: 'find . -delete' }, agent: 'scout', sessionID: 's2' }) } catch { guardWithPlaybookOff = true }
// A provider that lists its models after startup: the next subagent call must pick them up.
const firstModel = agents.scout?.model?.id
catalog = [main]
const noFast = { tool: 'subagent', input: { agent: 'explore' }, agent: 'build', sessionID: 's3' }
await before(noFast)
catalog = [main, { providerID: 'openai', id: 'gpt-7-luna' }]
const withFast = { tool: 'subagent', input: { agent: 'explore' }, agent: 'build', sessionID: 's3' }
await before(withFast)
const lateModelsOk = firstModel === 'gpt-6-luna' && noFast.input.agent === 'explore' &&
  withFast.input.agent === 'scout' && agents.scout.model.id === 'gpt-7-luna'
const tuiData = await import(new URL('./node_modules/opencode-model-orchestrator/dist/tui-data.js', import.meta.url).href)
const tuiOk = typeof tuiData.hudParts === 'function' && tuiData.hudParts('standard', {}).some((p) => p.tone === 'pill' && p.text.includes('◆ MO'))
if (!(registered && rolePrompts && allowed && blocked && commandOk && configOk && playbookOk && playbookOffOk && guardWithPlaybookOff && lateModelsOk && tuiOk)) {
  console.error('opencode package smoke failed', { registered, rolePrompts, allowed, blocked, commandOk, configOk, playbookOk, playbookOffOk, guardWithPlaybookOff, lateModelsOk, tuiOk })
  process.exit(1)
}
console.log('opencode package smoke: ok')
`)
  execFileSync('node', [path.join(temp, 'smoke.mjs')], {
    cwd: temp, stdio: 'inherit',
    // The developer's own user config must not decide the result.
    env: { ...process.env, XDG_CONFIG_HOME: path.join(temp, 'config') },
  })
} finally {
  fs.rmSync(temp, { recursive: true, force: true })
}
