#!/usr/bin/env node
// Generates the project artwork in assets/: logo, banner (a terminal hero) and one chip card per role.
// Plain SVG; render PNGs with scripts/art/render.sh. Colours match the HUD's role tones.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = path.join(root, 'assets')
fs.mkdirSync(path.join(out, 'roles'), { recursive: true })

const C = {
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

// ---------- banner: the wordmark on the left, a live OpenCode-style session on the right.
function banner() {
  const W = 1280, H = 600
  const tx = 530, ty = 70, tw = 548, th = 460 // terminal window
  const lx = tx + 28 // text left edge inside the terminal
  const rows = [
    { tree: '├─', role: 'scout', task: 'find checkout handlers', state: '✓ 4s', done: true },
    { tree: '├─', role: 'builder', task: 'add limiter + tests', state: '⠸ running', done: false },
    { tree: '├─', role: 'builder', task: 'wire config flag', state: '✓ 9s', done: true },
    { tree: '└─', role: 'reviewer', task: 'review the diff', state: '✓ 3s', done: true },
  ]
  const rowY = i => ty + 168 + i * 34
  const chips = [ // model chips outside the terminal, right edge
    { model: 'haiku', color: C.scout, y: 196, roles: [0, 3] },
    { model: 'sonnet', color: C.builder, y: 290, roles: [1, 2] },
    { model: 'opus', color: C.architect, y: 384, roles: [], idle: true },
  ]
  const cx = 1166
  const threads = chips.flatMap(ch => ch.roles.map(i => {
    const y1 = rowY(i) - 5, x1 = tx + tw - 6
    const col = R[rows[i].role].color
    return `<path d="M${x1} ${y1} C${x1 + 30} ${y1} ${cx - 50} ${ch.y} ${cx - 34} ${ch.y}" fill="none" stroke="${col}" stroke-width="6" opacity="0.18"/>` +
      `<path d="M${x1} ${y1} C${x1 + 30} ${y1} ${cx - 50} ${ch.y} ${cx - 34} ${ch.y}" fill="none" stroke="${col}" stroke-width="2"/>` +
      `<circle cx="${x1}" cy="${y1}" r="3.5" fill="${col}"/>`
  })).join('')
  const chipSvg = chips.map(ch => `
    <g opacity="${ch.idle ? 0.45 : 1}">
      <rect x="${cx - 34}" y="${ch.y - 30}" width="104" height="60" rx="12" fill="${C.panel}" stroke="${ch.color}" stroke-width="2"${ch.idle ? ' stroke-dasharray="5 5"' : ''}/>
      ${[-18, 0, 18].map(o => `<line x1="${cx - 34}" y1="${ch.y + o}" x2="${cx - 42}" y2="${ch.y + o}" stroke="${ch.color}" stroke-width="2"/><line x1="${cx + 70}" y1="${ch.y + o}" x2="${cx + 78}" y2="${ch.y + o}" stroke="${ch.color}" stroke-width="2"/>`).join('')}
      ${t(cx + 18, ch.y - 2, ch.model, { size: 17, fill: ch.color, weight: 800, anchor: 'middle' })}
      ${t(cx + 18, ch.y + 18, ch.idle ? 'idle' : `${ch.roles.length} task${ch.roles.length > 1 ? 's' : ''}`, { size: 12, fill: C.dim, anchor: 'middle' })}
    </g>`).join('')

  const rowSvg = rows.map((r, i) => {
    const role = R[r.role], y = rowY(i)
    return t(lx, y, r.tree, { fill: C.faint }) +
      t(lx + 30, y, `${role.icon} ${role.id}`, { fill: role.color, weight: 700 }) +
      t(lx + 150, y, r.task, { fill: r.done ? C.text : C.text, op: r.done ? 0.85 : 1 }) +
      t(tx + tw - 28, y, r.state, { fill: r.done ? C.ok : role.color, anchor: 'end', weight: r.done ? 400 : 700 })
  }).join('')

  const hudY = ty + th - 64
  const hud = [
    { s: '◆ MO', fill: C.bg0, bg: C.mo, w: 60, weight: 800 },
    { s: 'standard', fill: C.text, w: 86, weight: 700 },
    { s: '│', fill: C.faint, w: 18 },
    { s: '⠸ ▣ builder', fill: C.builder, w: 114, weight: 700 },
    { s: '│', fill: C.faint, w: 18 },
    { s: '✓ 3 done', fill: C.ok, w: 84 },
    { s: '│', fill: C.faint, w: 18 },
    { s: '▼ 57% saved', fill: C.ok, w: 116, weight: 800 },
  ]
  let hx = tx + 16
  const hudSvg = hud.map(h => {
    const x = hx; hx += h.w
    return (h.bg ? `<rect x="${x - 6}" y="${hudY - 17}" width="${h.w - 4}" height="26" rx="4" fill="${h.bg}"/>` : '') +
      t(x, hudY + 1, h.s, { size: 15, fill: h.fill, weight: h.weight || 400 })
  }).join('')

  const grid = `<pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#fff" stroke-opacity="0.035"/></pattern>`
  const pills = ['routing', 'guards', 'HUD', 'savings']
  let px = 64
  const pillSvg = pills.map(p => {
    const w = p.length * 8.6 + 24, x = px; px += w + 8
    return `<rect x="${x}" y="412" width="${w}" height="28" rx="14" fill="none" stroke="${C.border}" stroke-width="1.5"/>` + t(x + w / 2, 431, p, { size: 13, fill: C.dim, anchor: 'middle' })
  }).join('')

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="opencode-model-orchestrator: an OpenCode session where the main model splits a task into subagent calls. scout and reviewer run on haiku, builder on sonnet, opus stays idle, a guard blocks a full test suite, and the HUD shows 57% saved.">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.bg0}"/><stop offset="1" stop-color="${C.bg1}"/></linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${C.mo}" stop-opacity="0.22"/><stop offset="1" stop-color="${C.mo}" stop-opacity="0"/></radialGradient>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="18" stdDeviation="18" flood-color="#000" flood-opacity="0.55"/></filter>
    ${grid}
  </defs>
  <rect width="${W}" height="${H}" rx="28" fill="url(#bg)"/>
  <rect width="${W}" height="${H}" rx="28" fill="url(#grid)"/>
  <ellipse cx="${tx + tw / 2}" cy="${ty + th / 2}" rx="520" ry="300" fill="url(#glow)"/>

  <!-- wordmark -->
  <g transform="translate(64 0)">
    <g transform="translate(26 150) scale(0.62)">${glyph()}</g>
  </g>
  ${t(64, 236, 'opencode-', { size: 42, weight: 900, font: SANS })}
  ${t(64, 288, 'model-orchestrator', { size: 42, weight: 900, font: SANS })}
  ${t(64, 336, 'Your main model plans.', { size: 20, fill: C.dim, font: SANS })}
  ${t(64, 364, 'Cheaper models do the legwork.', { size: 20, fill: C.dim, font: SANS })}
  ${pillSvg}
  ${t(64, 490, '$ opencode plugin add opencode-model-orchestrator', { size: 13, fill: C.faint })}

  <!-- threads to model chips (drawn under the window edge) -->
  ${threads}
  ${chipSvg}

  <!-- terminal window -->
  <g filter="url(#shadow)">
    <rect x="${tx}" y="${ty}" width="${tw}" height="${th}" rx="14" fill="${C.panel}" stroke="${C.border}" stroke-width="1.5"/>
  </g>
  <path d="M${tx} ${ty + 14} a14 14 0 0 1 14 -14 h${tw - 28} a14 14 0 0 1 14 14 v24 h-${tw} z" fill="${C.bar}"/>
  <circle cx="${tx + 22}" cy="${ty + 19}" r="6" fill="#FF5F57"/><circle cx="${tx + 42}" cy="${ty + 19}" r="6" fill="#FEBC2E"/><circle cx="${tx + 62}" cy="${ty + 19}" r="6" fill="#28C840"/>
  ${t(tx + tw / 2, ty + 24, 'opencode — ~/code/shop-api', { size: 13, fill: C.dim, anchor: 'middle' })}

  ${t(lx, ty + 78, '❯', { fill: C.mo, weight: 800 })}
  ${t(lx + 22, ty + 78, 'rate-limit checkout, with tests')}
  ${t(lx, ty + 116, '◆', { fill: C.mo })}
  ${t(lx + 22, ty + 116, 'plan: 4 subagent calls', { fill: C.dim })}
  ${t(lx + 22, ty + 140, 'standard', { size: 13, fill: C.mo, weight: 700 })}${t(lx + 100, ty + 140, 'explore → scout · general → builder', { size: 13, fill: C.faint })}
  ${rowSvg}
  <rect x="${lx - 8}" y="${ty + 318}" width="${tw - 40}" height="34" rx="6" fill="${C.warn}" opacity="0.10"/>
  ${t(lx, ty + 340, '✕ guard', { fill: C.warn, weight: 700 })}
  ${t(lx + 86, ty + 340, 'go test ./... (full suite) → ./checkout/...', { fill: C.text, op: 0.85, size: 14 })}

  <!-- HUD bar -->
  <rect x="${tx + 1}" y="${hudY - 24}" width="${tw - 2}" height="40" fill="${C.mo}" opacity="0.09"/>
  ${hudSvg}
  ${t(lx, ty + th - 14, '▍', { fill: C.text, op: 0.7 })}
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

// ---------- role chips for the README table.
function roleCard({ id, icon, color, model, job }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200" role="img" aria-label="${id}: ${job}, runs on ${model} by default">
  <rect x="2" y="2" width="196" height="196" rx="24" fill="${C.panel}" stroke="${color}" stroke-width="3"/>
  <circle cx="100" cy="84" r="52" fill="${color}" opacity="0.12"/>
  ${t(100, 112, icon, { size: 80, fill: color, weight: 700, anchor: 'middle' })}
  ${t(100, 164, id, { size: 22, fill: C.text, weight: 800, anchor: 'middle', font: SANS })}
  <rect x="${100 - (model.length * 9 + 24) / 2}" y="172" width="${model.length * 9 + 24}" height="2" fill="${color}" opacity="0.6"/>
</svg>`
}

fs.writeFileSync(path.join(out, 'banner.svg'), banner())
fs.writeFileSync(path.join(out, 'logo.svg'), logo())
for (const r of ROLES) fs.writeFileSync(path.join(out, 'roles', `${r.id}.svg`), roleCard(r))
fs.writeFileSync(path.join(out, 'roles', 'main.svg'), roleCard({ id: 'main', icon: '◆', color: C.mo, model: 'yours', job: 'plans, delegates and verifies' }))
console.log('wrote assets/banner.svg, assets/logo.svg and assets/roles/*.svg')
