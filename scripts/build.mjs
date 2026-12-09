#!/usr/bin/env node
// Build the publishable OpenCode package: one self-contained ESM entry plus the shared agent files.
// Bun is used because OpenCode already ships it; the output is plain ESM.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = root
const dist = path.join(pkg, 'dist')

// Check Bun before deleting a previous build: a missing tool should not leave dist/ half-built.
try {
  execFileSync('bun', ['--version'], { stdio: 'ignore' })
} catch (err) {
  if (err.code === 'ENOENT') {
    console.error('build-opencode: bun is required (https://bun.sh)')
    process.exit(1)
  }
  throw err
}

fs.rmSync(dist, { recursive: true, force: true })
fs.mkdirSync(dist, { recursive: true })

execFileSync('bun', [
  'build', path.join(pkg, 'plugin.ts'),
  '--target=node',
  '--format=esm',
  '--external', '@opencode/plugin',
  '--outfile', path.join(dist, 'plugin.js'),
], { cwd: root, stdio: 'inherit' })

// The TUI part is shipped as tui.tsx so OpenCode compiles it with its own Solid/OpenTUI runtime.
// Only its policy module is bundled here: it imports node builtins and the shared policy modules.
execFileSync('bun', [
  'build', path.join(pkg, 'tui-data.ts'),
  '--target=node',
  '--format=esm',
  '--packages=external',
  '--outfile', path.join(dist, 'tui-data.js'),
], { cwd: pkg, stdio: 'inherit' })

fs.cpSync(path.join(root, 'agents'), path.join(dist, 'agents'), { recursive: true })

console.log('built dist/plugin.js, dist/tui-data.js and dist/agents')
