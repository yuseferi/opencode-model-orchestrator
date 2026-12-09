#!/usr/bin/env node
// Generates the project artwork in assets/: logo, banner (a terminal hero) and one chip card per role.
// Plain SVG; render PNGs with scripts/art/render.sh. Colours match the HUD's role tones.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CAST, COLORS, INK } from './characters.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = path.join(root, 'assets')
fs.mkdirSync(path.join(out, 'roles'), { recursive: true })

const C = {
  main: '#2DD4BF',
  bg0: '#070B16', bg1: '#0E1530', panel: '#0B1122', bar: '#141B33', border: '#26304F',
  text: '#E6E9F5', dim: '#7C86B0', faint: '#4A5378',
  mo: '#2DD4BF', scout: '#38BDF8', builder: '#A3E635', architect: '#F472B6', reviewer: '#FBBF24',
  ok: '#4ADE80', warn: '#FB7185',
}
const SANS = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
const MONO = "ui-monospace, 'JetBrains Mono', 'SF Mono', Menlo, Consolas, monospace"
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const t = (x, y, s, { size = 15, fill = C.text, weight = 400, anchor = 'start', font = MONO, op } = {}) =>
  `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${op ? ` opacity="${op}"` : ''}>${esc(s)}</text>`

const ROLES = [
  { id: 'scout', icon: '◎', color: C.scout, model: 'haiku', job: 'find & read' },
  { id: 'builder', icon: '▣', color: C.builder, model: 'sonnet', job: 'bounded change' },
  { id: 'architect', icon: '◈', color: C.architect, model: 'opus', job: 'hard problems' },
  { id: 'reviewer', icon: '✔', color: C.reviewer, model: 'haiku', job: 'diff vs. intent' },
]
const R = Object.fromEntries(ROLES.map(r => [r.id, r]))

// The routing glyph used by the logo: a root diamond fanning out to three model nodes.
function glyph() {
  return `<g fill="none" stroke-linecap="round" stroke-width="5">
      <path d="M-26 0 C-4 0 0 -30 26 -30" stroke="${C.scout}"/>
      <path d="M-26 0 H26" stroke="${C.builder}"/>
      <path d="M-26 0 C-4 0 0 30 26 30" stroke="${C.architect}"/>
    </g>
    <circle cx="30" cy="-30" r="8" fill="${C.scout}"/><circle cx="30" cy="0" r="8" fill="${C.builder}"/><circle cx="30" cy="30" r="8" fill="${C.architect}"/>
    <rect x="-44" y="-14" width="28" height="28" rx="5" transform="rotate(45 -30 0)" fill="${C.mo}"/>`
}

// ---------- banner: the wordmark on the left; on the right a live OpenCode session with the cast
// climbing all over the terminal window.
function banner() {
  const W = 1280, H = 700
  const tx = 560, ty = 140, tw = 520, th = 384 // terminal window
  const lx = tx + 26
  const rows = [
    { tree: '├─', role: 'scout', task: 'find checkout handlers', state: '✓ 4s', done: true },
    { tree: '├─', role: 'builder', task: 'add limiter + tests', state: '⠸ running', done: false },
    { tree: '├─', role: 'architect', task: 'pick the limiter design', state: '✓ 12s', done: true },
    { tree: '└─', role: 'reviewer', task: 'review the diff', state: '✓ 3s', done: true },
  ]
  const rowY = i => ty + 154 + i * 32
  const rowSvg = rows.map((r, i) => {
    const role = R[r.role], y = rowY(i)
    return t(lx, y, r.tree, { fill: C.faint, size: 14 }) +
      t(lx + 28, y, `${role.icon} ${role.id}`, { fill: role.color, weight: 700, size: 14 }) +
      t(lx + 148, y, r.task, { op: r.done ? 0.85 : 1, size: 14 }) +
      t(tx + tw - 24, y, r.state, { fill: r.done ? C.ok : role.color, anchor: 'end', weight: r.done ? 400 : 700, size: 14 })
  }).join('')

  const hudY = ty + th - 26
  const hud = [
    { s: '◆ MO', fill: C.bg0, bg: C.mo, w: 58, weight: 800 },
    { s: 'standard', fill: C.text, w: 82, weight: 700 },
    { s: '│', fill: C.faint, w: 16 },
    { s: '⠸ ▣ builder', fill: C.builder, w: 108, weight: 700 },
    { s: '│', fill: C.faint, w: 16 },
    { s: '✓ 3 done', fill: C.ok, w: 80 },
    { s: '│', fill: C.faint, w: 16 },
    { s: '▼ 57% saved', fill: C.ok, w: 110, weight: 800 },
  ]
  let hx = tx + 16
  const hudSvg = hud.map(h => {
    const x = hx; hx += h.w
    return (h.bg ? `<rect x="${x - 6}" y="${hudY - 16}" width="${h.w - 4}" height="24" rx="4" fill="${h.bg}"/>` : '') +
      t(x, hudY + 1, h.s, { size: 14, fill: h.fill, weight: h.weight || 400 })
  }).join('')

  const pill = (x, y, text, color, anchor = 'middle') => {
    const w = text.length * 8.4 + 22
    const left = anchor === 'middle' ? x - w / 2 : x
    return `<rect x="${left}" y="${y - 13}" width="${w}" height="24" rx="12" fill="${color}" stroke="${INK}" stroke-width="2.5"/>` +
      t(left + w / 2, y + 4, text, { size: 13, fill: INK, weight: 800, anchor: 'middle' })
  }
  const pills = ['routing', 'guards', 'HUD', 'savings']
  let px = 64
  const pillSvg = pills.map(p => {
    const w = p.length * 8.6 + 24, x = px; px += w + 8
    return `<rect x="${x}" y="440" width="${w}" height="28" rx="14" fill="none" stroke="${C.border}" stroke-width="1.5"/>` + t(x + w / 2, 459, p, { size: 13, fill: C.dim, anchor: 'middle' })
  }).join('')
  const spark = (x, y, s = 1, color = '#FDE68A', op = 0.8) =>
    `<path transform="translate(${x} ${y}) scale(${s})" d="M0 -10 L2.5 -2.5 L10 0 L2.5 2.5 L0 10 L-2.5 2.5 L-10 0 L-2.5 -2.5 Z" fill="${color}" opacity="${op}"/>`

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="opencode-model-orchestrator: five cartoon monsters run an OpenCode session. The teal main session shouts the plan through a megaphone from the top of the terminal, scout sits on the edge with a spyglass, the architect has a lightbulb idea, builder raises a wrench and reviewer inspects the guard line through a magnifying glass. The HUD shows 57% saved.">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0B1020"/><stop offset="1" stop-color="#1A1240"/></linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${C.mo}" stop-opacity="0.20"/><stop offset="1" stop-color="${C.mo}" stop-opacity="0"/></radialGradient>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="16" stdDeviation="16" flood-color="#000" flood-opacity="0.5"/></filter>
    <pattern id="dots" width="28" height="28" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.2" fill="#fff" opacity="0.06"/></pattern>
  </defs>
  <rect width="${W}" height="${H}" rx="28" fill="url(#bg)"/>
  <rect width="${W}" height="${H}" rx="28" fill="url(#dots)"/>
  <ellipse cx="${tx + tw / 2}" cy="${ty + th / 2}" rx="540" ry="320" fill="url(#glow)"/>
  ${spark(120, 90, 1.2)}${spark(470, 70, 0.8, C.scout)}${spark(1210, 120, 1, C.architect)}${spark(420, 600, 0.9, C.builder)}${spark(1230, 640, 0.7)}

  <!-- wordmark -->
  <g transform="translate(90 196) scale(0.62)">${glyph()}</g>
  ${t(64, 280, 'opencode-', { size: 42, weight: 900, font: SANS })}
  ${t(64, 332, 'model-orchestrator', { size: 42, weight: 900, font: SANS })}
  ${t(64, 378, 'Your main model plans.', { size: 20, fill: C.dim, font: SANS })}
  ${t(64, 406, 'The little monsters do the legwork.', { size: 20, fill: C.dim, font: SANS })}
  ${pillSvg}
  ${t(64, 520, '$ opencode plugin add opencode-model-orchestrator', { size: 13, fill: C.faint })}

  <!-- architect leans on the right side of the window (drawn first so the window overlaps its arm) -->
  <g transform="translate(${tx + tw + 70} 600)">${CAST.architect()}</g>
  ${pill(tx + tw + 70, 626, 'opus', C.architect)}

  <!-- terminal window -->
  <g filter="url(#shadow)"><rect x="${tx}" y="${ty}" width="${tw}" height="${th}" rx="14" fill="${C.panel}" stroke="${C.border}" stroke-width="1.5"/></g>
  <path d="M${tx} ${ty + 14} a14 14 0 0 1 14 -14 h${tw - 28} a14 14 0 0 1 14 14 v24 h-${tw} z" fill="${C.bar}"/>
  <circle cx="${tx + 22}" cy="${ty + 19}" r="6" fill="#FF5F57"/><circle cx="${tx + 42}" cy="${ty + 19}" r="6" fill="#FEBC2E"/><circle cx="${tx + 62}" cy="${ty + 19}" r="6" fill="#28C840"/>
  ${t(tx + tw / 2 + 30, ty + 24, 'opencode — ~/code/shop-api', { size: 12, fill: C.dim, anchor: 'middle' })}
  ${t(lx, ty + 74, '❯', { fill: C.mo, weight: 800, size: 14 })}${t(lx + 20, ty + 74, 'rate-limit checkout, with tests', { size: 14 })}
  ${t(lx, ty + 106, '◆', { fill: C.mo, size: 14 })}${t(lx + 20, ty + 106, 'plan: 4 subagent calls', { fill: C.dim, size: 14 })}
  ${t(lx + 20, ty + 128, 'standard', { size: 12, fill: C.mo, weight: 700 })}${t(lx + 90, ty + 128, 'explore → scout · general → builder', { size: 12, fill: C.faint })}
  ${rowSvg}
  <rect x="${lx - 8}" y="${ty + 284}" width="${tw - 36}" height="30" rx="6" fill="${C.warn}" opacity="0.12"/>
  ${t(lx, ty + 304, '✕ guard', { fill: C.warn, weight: 700, size: 14 })}${t(lx + 80, ty + 304, 'go test ./... (full suite) → ./checkout/...', { size: 13, op: 0.85 })}
  <rect x="${tx + 1}" y="${hudY - 22}" width="${tw - 2}" height="36" fill="${C.mo}" opacity="0.09"/>
  ${hudSvg}

  <!-- the cast -->
  <g transform="translate(${tx + 150} ${ty})">${CAST.main()}</g>
  ${pill(tx + 30, ty - 46, 'your model', C.main)}
  <g transform="translate(${tx + tw - 70} ${ty})">${CAST.scout()}</g>
  ${pill(tx + tw - 70, ty - 108, 'haiku', C.scout)}
  <g transform="translate(${tx - 6} 652)">${CAST.reviewer()}</g>
  ${pill(tx - 6, 676, 'haiku', C.reviewer)}
  <g transform="translate(${tx + tw - 150} 666)">${CAST.builder()}</g>
  ${pill(tx + tw - 150, 688, 'sonnet', C.builder)}
</svg>`
}

// ---------- logo: the routing glyph on the dark rounded square used by the other plugins.
function logo() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" role="img" aria-label="opencode-model-orchestrator">
  <title>opencode-model-orchestrator</title>
  <rect x="4" y="4" width="120" height="120" rx="24" fill="${C.bg0}"/>
  <rect x="4.5" y="4.5" width="119" height="119" rx="23.5" fill="none" stroke="#1F2A44"/>
  <g transform="translate(66 64) scale(1.05)">${glyph()}</g>
</svg>`
}

// ---------- role cards for the README table: each character in its own frame.
const CARD = { main: [0.9, 182], scout: [1.0, 180], builder: [0.95, 182], architect: [0.72, 182], reviewer: [1.0, 180] }
function roleCard({ id, color, model, job }) {
  const [scale, y] = CARD[id]
  const draw = id === 'scout' ? () => CAST.scout({ seated: false }) : CAST[id]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="220" viewBox="0 0 200 220" role="img" aria-label="${esc(`${id}: ${job}, runs on ${model} by default`)}">
  <rect x="2" y="2" width="196" height="216" rx="24" fill="${C.panel}" stroke="${color}" stroke-width="3"/>
  <circle cx="100" cy="104" r="62" fill="${color}" opacity="0.10"/>
  <g transform="translate(${id === 'main' ? 88 : id === 'scout' ? 86 : 100} ${y}) scale(${scale})">${draw()}</g>
  ${t(100, 204, id, { size: 20, fill: C.text, weight: 800, anchor: 'middle', font: SANS })}
</svg>`
}

fs.writeFileSync(path.join(out, 'banner.svg'), banner())
fs.writeFileSync(path.join(out, 'logo.svg'), logo())
for (const r of ROLES) fs.writeFileSync(path.join(out, 'roles', `${r.id}.svg`), roleCard(r))
fs.writeFileSync(path.join(out, 'roles', 'main.svg'), roleCard({ id: 'main', color: C.mo, model: 'yours', job: 'plans, delegates and verifies' }))
console.log('wrote assets/banner.svg, assets/logo.svg and assets/roles/*.svg')
