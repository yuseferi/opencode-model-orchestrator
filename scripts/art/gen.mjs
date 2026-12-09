#!/usr/bin/env node
// Generates assets/logo.svg: the routing glyph (a root diamond fanning out to three model nodes) on the
// dark rounded square used by the other plugins. Render the PNG with scripts/art/render.sh.
// The README banner and crew images (assets/banner.jpg, assets/crew.jpg) are bitmaps, not generated here.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = path.join(root, 'assets')

const C = { bg: '#070B16', edge: '#1F2A44', root: '#2DD4BF', a: '#38BDF8', b: '#A3E635', c: '#F472B6' }

function glyph() {
  return `<g fill="none" stroke-linecap="round" stroke-width="5">
      <path d="M-26 0 C-4 0 0 -30 26 -30" stroke="${C.a}"/>
      <path d="M-26 0 H26" stroke="${C.b}"/>
      <path d="M-26 0 C-4 0 0 30 26 30" stroke="${C.c}"/>
    </g>
    <circle cx="30" cy="-30" r="8" fill="${C.a}"/><circle cx="30" cy="0" r="8" fill="${C.b}"/><circle cx="30" cy="30" r="8" fill="${C.c}"/>
    <rect x="-44" y="-14" width="28" height="28" rx="5" transform="rotate(45 -30 0)" fill="${C.root}"/>`
}

function logo() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" role="img" aria-label="opencode-model-orchestrator">
  <title>opencode-model-orchestrator</title>
  <rect x="4" y="4" width="120" height="120" rx="24" fill="${C.bg}"/>
  <rect x="4.5" y="4.5" width="119" height="119" rx="23.5" fill="none" stroke="${C.edge}"/>
  <g transform="translate(66 64) scale(1.05)">${glyph()}</g>
</svg>`
}

fs.writeFileSync(path.join(out, 'logo.svg'), logo())
console.log('wrote assets/logo.svg')
