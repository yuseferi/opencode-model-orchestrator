// The playbook is injected at session start and becomes part of the cached prompt prefix.
// It must be byte-identical for the same config (no timestamps, no ordering drift), or every
// session pays a cache write it didn't need.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildPlaybook } from '../../lib/core/playbook.mjs'
import { DEFAULTS, deepMerge } from '../../lib/core/config.mjs'

test('same config gives identical playbook bytes', () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-pb-'))
  const cfg = deepMerge(DEFAULTS, { playbook_append: 'rules.md' })
  fs.writeFileSync(path.join(proj, 'rules.md'), '- rule one\n- rule two\n')
  const runs = Array.from({ length: 20 }, () => buildPlaybook(cfg, proj))
  assert.equal(new Set(runs).size, 1)
})

test('key order in the config does not change the playbook', () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-pb-'))
  const a = deepMerge(DEFAULTS, { preset: 'eco', handoff: { calls_threshold: 150 } })
  const b = deepMerge(DEFAULTS, { handoff: { calls_threshold: 150 }, preset: 'eco' })
  assert.equal(buildPlaybook(a, proj), buildPlaybook(b, proj))
})

test('playbook has no volatile content and stays small', () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-pb-'))
  const pb = buildPlaybook(DEFAULTS, proj)
  assert.doesNotMatch(pb, /\d{4}-\d{2}-\d{2}T|\d{2}:\d{2}:\d{2}/)
  assert.ok(pb.length / 4 < 900, `playbook ~${Math.round(pb.length / 4)} tokens`)
})

test('OpenCode playbook uses agent ids and the subagent tool', () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-pb-oc-'))
  const pb = buildPlaybook(DEFAULTS, proj, { roleName: r => r, tool: 'subagent', handoff: '/mo-handoff' })
  assert.match(pb, /through the subagent tool with these agent ids/)
  assert.match(pb, /- scout: read-only/)
  assert.doesNotMatch(pb, /model-orchestrator:scout/)
  assert.match(pb, /\/mo-handoff/)
})

test('disabled roles are left out of the playbook', () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-pb-'))
  const pb = buildPlaybook(deepMerge(DEFAULTS, { preset: 'eco' }), proj)
  assert.doesNotMatch(pb, /model-orchestrator:reviewer/)
  assert.match(pb, /model-orchestrator:scout/)
})
