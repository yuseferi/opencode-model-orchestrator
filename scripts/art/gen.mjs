#!/usr/bin/env node
// Generates the project artwork in assets/: logo, banner and one card per crew member.
// Everything is plain SVG built from the shapes below; render PNGs with scripts/art/render.sh.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = path.join(root, 'assets')
fs.mkdirSync(path.join(out, 'crew'), { recursive: true })

const INK = '#1A1433'
const C = {
  maestro: '#A78BFA', maestroDark: '#7C5CFF', cheek: '#FB7FB0',
  scout: '#22D3EE', builder: '#A3E635', architect: '#F472B6', reviewer: '#FBBF24',
  white: '#F8FAFC', glass: '#C7F9FF',
}
const SANS = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
const MONO = "'JetBrains Mono', 'SF Mono', Menlo, Consolas, monospace"
const line = `stroke="${INK}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"`

const eye = (x, y, r = 9, look = [1.5, 1]) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${C.white}" ${line}/>` +
  `<circle cx="${x + look[0]}" cy="${y + look[1]}" r="${r * 0.5}" fill="${INK}"/>` +
  `<circle cx="${x + look[0] + r * 0.2}" cy="${y + look[1] - r * 0.25}" r="${r * 0.17}" fill="${C.white}"/>`

const smile = (x, y, w = 14) => `<path d="M${x - w / 2} ${y} Q${x} ${y + w * 0.6} ${x + w / 2} ${y}" fill="none" ${line}/>`

// ---------- Maestro: an eight-armed octopus conductor. Origin = centre of the head.
function maestro({ baton = true } = {}) {
  const arms = [
    'M-52 40 C-90 60 -96 104 -70 112 C-56 116 -52 100 -64 96',
    'M-36 50 C-56 86 -50 122 -26 120 C-14 118 -18 104 -28 106',
    'M-14 56 C-20 96 -6 128 10 118',
    'M14 56 C22 92 40 116 54 104 C62 96 54 86 46 92',
    'M36 50 C64 74 92 80 98 60 C102 46 88 42 84 54',
    'M-60 28 C-96 30 -118 4 -104 -14 C-96 -24 -84 -16 -90 -8',
  ]
  const armFill = arms.map(d => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="20" stroke-linecap="round"/>` +
    `<path d="${d}" fill="none" stroke="${C.maestro}" stroke-width="12" stroke-linecap="round"/>`).join('')
  // Raised arm holding the baton.
  const batonArm = 'M54 30 C88 22 104 -10 98 -44'
  const batonSvg = baton
    ? `<path d="${batonArm}" fill="none" stroke="${INK}" stroke-width="20" stroke-linecap="round"/>` +
      `<path d="${batonArm}" fill="none" stroke="${C.maestro}" stroke-width="12" stroke-linecap="round"/>` +
      `<line x1="96" y1="-42" x2="132" y2="-104" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>` +
      `<line x1="96" y1="-42" x2="132" y2="-104" stroke="${C.white}" stroke-width="4" stroke-linecap="round"/>` +
      `<circle cx="133" cy="-106" r="9" fill="${C.reviewer}" opacity="0.35"/><circle cx="133" cy="-106" r="4" fill="${C.white}"/>`
    : ''
  const suckers = [[-62, 100], [-30, 112], [6, 114], [50, 98], [92, 58]]
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="${C.white}" opacity="0.8"/>`).join('')
  return `<g>
    ${armFill}${batonSvg}${suckers}
    <ellipse cx="0" cy="0" rx="70" ry="64" fill="${C.maestro}" ${line}/>
    <ellipse cx="-22" cy="-30" rx="18" ry="11" fill="${C.white}" opacity="0.28" transform="rotate(-25 -22 -30)"/>
    <circle cx="30" cy="-34" r="5" fill="${C.maestroDark}" opacity="0.6"/><circle cx="44" cy="-18" r="3.5" fill="${C.maestroDark}" opacity="0.6"/>
    ${eye(-24, 4, 12)}${eye(24, 4, 12)}
    <ellipse cx="-44" cy="24" rx="9" ry="5.5" fill="${C.cheek}" opacity="0.8"/><ellipse cx="44" cy="24" rx="9" ry="5.5" fill="${C.cheek}" opacity="0.8"/>
    ${smile(0, 26, 18)}
    <g transform="translate(-30 -58) rotate(-14)">
      <ellipse cx="0" cy="0" rx="30" ry="8" fill="${INK}"/>
      <path d="M-18 0 L-16 -34 Q0 -40 16 -34 L18 0 Z" fill="${INK}"/>
      <path d="M-17 -8 L17 -8 L17.5 -2 L-17.5 -2 Z" fill="#EF4444"/>
      <ellipse cx="-6" cy="-26" rx="3" ry="6" fill="#fff" opacity="0.18"/>
    </g>
  </g>`
}

// ---------- Crew. Origin = bottom centre (feet on y=0), roughly 120 px tall.
function scout() {
  // A hovering radar drone with a big lens eye.
  return `<g>
    <ellipse cx="0" cy="0" rx="34" ry="6" fill="#000" opacity="0.25"/>
    <g transform="translate(0 -60)">
      <path d="M-26 -42 A40 40 0 0 1 26 -42" fill="none" stroke="${C.scout}" stroke-width="3" opacity="0.5"/>
      <path d="M-16 -50 A24 24 0 0 1 16 -50" fill="none" stroke="${C.scout}" stroke-width="3" opacity="0.8"/>
      <line x1="0" y1="-36" x2="0" y2="-26" ${line}/>
      <ellipse cx="-17" cy="-40" rx="17" ry="4.5" fill="${C.white}" ${line} stroke-width="3"/>
      <ellipse cx="17" cy="-40" rx="17" ry="4.5" fill="${C.white}" ${line} stroke-width="3"/>
      <circle cx="0" cy="-40" r="4" fill="${INK}"/>
      <circle cx="0" cy="0" r="30" fill="${C.scout}" ${line}/>
      <ellipse cx="-12" cy="-14" rx="8" ry="5" fill="${C.white}" opacity="0.35" transform="rotate(-30 -12 -14)"/>
      <circle cx="4" cy="2" r="16" fill="${C.glass}" ${line}/>
      <circle cx="6" cy="3" r="8" fill="${INK}"/><circle cx="9" cy="0" r="2.6" fill="${C.white}"/>
      <path d="M-30 4 L-44 12 M30 4 L44 12" ${line}/>
      <path d="M-10 30 Q0 40 10 30" fill="none" stroke="${C.scout}" stroke-width="3" opacity="0.7"/>
    </g>
  </g>`
}

function builder() {
  // A boxy bot with a wrench and a spark.
  return `<g>
    <ellipse cx="0" cy="0" rx="40" ry="6" fill="#000" opacity="0.25"/>
    <rect x="-24" y="-18" width="16" height="18" rx="4" fill="${C.builder}" ${line}/>
    <rect x="8" y="-18" width="16" height="18" rx="4" fill="${C.builder}" ${line}/>
    <rect x="-36" y="-72" width="72" height="58" rx="12" fill="${C.builder}" ${line}/>
    <rect x="-20" y="-56" width="40" height="22" rx="5" fill="${INK}" opacity="0.85"/>
    <circle cx="-10" cy="-45" r="3" fill="${C.builder}"/><circle cx="0" cy="-45" r="3" fill="${C.reviewer}"/><circle cx="10" cy="-45" r="3" fill="${C.architect}"/>
    <rect x="-30" y="-124" width="60" height="50" rx="14" fill="${C.builder}" ${line}/>
    ${eye(-12, -100, 8)}${eye(12, -100, 8)}
    ${smile(0, -86, 12)}
    <line x1="0" y1="-124" x2="0" y2="-140" ${line}/><circle cx="0" cy="-144" r="6" fill="${C.reviewer}" ${line} stroke-width="3"/>
    <path d="M-36 -60 C-54 -56 -58 -40 -52 -30" fill="none" ${line} stroke-width="8"/>
    <path d="M-36 -60 C-54 -56 -58 -40 -52 -30" fill="none" stroke="${C.builder}" stroke-width="3" stroke-linecap="round"/>
    <path d="M36 -60 C54 -66 60 -84 56 -96" fill="none" ${line} stroke-width="8"/>
    <path d="M36 -60 C54 -66 60 -84 56 -96" fill="none" stroke="${C.builder}" stroke-width="3" stroke-linecap="round"/>
    <g transform="translate(58 -104) rotate(20)">
      <rect x="-4" y="-2" width="8" height="34" rx="3" fill="#CBD5E1" ${line} stroke-width="3"/>
      <path d="M-11 -14 A12 12 0 1 0 11 -14 L5 -14 L5 -4 L-5 -4 L-5 -14 Z" fill="#CBD5E1" ${line} stroke-width="3"/>
    </g>
    <path d="M78 -134 l5 -10 l2 8 l9 -3 l-6 8" fill="none" stroke="${C.reviewer}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  </g>`
}

function architect() {
  // A tall bot with a glowing glass brain dome, carrying a blueprint roll.
  return `<g>
    <ellipse cx="0" cy="0" rx="40" ry="6" fill="#000" opacity="0.25"/>
    <path d="M-22 0 L-18 -22 M22 0 L18 -22" ${line} stroke-width="7"/>
    <rect x="-32" y="-84" width="64" height="66" rx="16" fill="${C.architect}" ${line}/>
    <path d="M-14 -62 h28 M-14 -50 h18" stroke="${INK}" stroke-width="3" stroke-linecap="round" opacity="0.6"/>
    <rect x="-28" y="-132" width="56" height="46" rx="12" fill="${C.architect}" ${line}/>
    ${eye(-11, -110, 8, [0, -1.5])}${eye(11, -110, 8, [0, -1.5])}
    <path d="M-7 -96 h14" ${line}/>
    <path d="M-30 -132 A30 30 0 0 1 30 -132 Z" fill="${C.glass}" opacity="0.9" ${line}/>
    <path d="M-16 -140 q6 -8 12 0 q6 -8 12 0 M-12 -148 q8 -6 16 0" fill="none" stroke="${C.architect}" stroke-width="3" stroke-linecap="round"/>
    <g transform="translate(-48 -58) rotate(-30)">
      <rect x="-10" y="-34" width="20" height="68" rx="10" fill="#60A5FA" ${line} stroke-width="3"/>
      <path d="M-4 -20 v40 M4 -20 v40 M-8 -6 h16 M-8 8 h16" stroke="${C.white}" stroke-width="2" opacity="0.8"/>
    </g>
    <path d="M32 -64 C48 -60 50 -44 44 -36" fill="none" ${line} stroke-width="8"/>
    <path d="M32 -64 C48 -60 50 -44 44 -36" fill="none" stroke="${C.architect}" stroke-width="3" stroke-linecap="round"/>
  </g>`
}

function reviewer() {
  // A round bot with a monocle eye and a checklist.
  return `<g>
    <ellipse cx="0" cy="0" rx="38" ry="6" fill="#000" opacity="0.25"/>
    <rect x="-20" y="-16" width="14" height="16" rx="4" fill="${C.reviewer}" ${line}/>
    <rect x="6" y="-16" width="14" height="16" rx="4" fill="${C.reviewer}" ${line}/>
    <ellipse cx="0" cy="-64" rx="44" ry="52" fill="${C.reviewer}" ${line}/>
    <ellipse cx="-16" cy="-96" rx="10" ry="6" fill="${C.white}" opacity="0.35" transform="rotate(-30 -16 -96)"/>
    ${eye(-16, -76, 8)}
    <circle cx="16" cy="-76" r="15" fill="${C.glass}" ${line}/>
    <circle cx="17" cy="-75" r="6" fill="${INK}"/><circle cx="19" cy="-77" r="2" fill="${C.white}"/>
    <path d="M30 -70 C40 -56 36 -40 30 -32" fill="none" stroke="${INK}" stroke-width="2"/>
    <path d="M-8 -50 h16" ${line}/>
    <g transform="translate(-50 -40) rotate(-10)">
      <rect x="-22" y="-30" width="44" height="58" rx="5" fill="${C.white}" ${line} stroke-width="3"/>
      <rect x="-9" y="-36" width="18" height="10" rx="3" fill="#94A3B8" ${line} stroke-width="3"/>
      <path d="M-14 -12 l4 4 l8 -9 M-14 4 l4 4 l8 -9" fill="none" stroke="#16A34A" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M-14 18 l8 -6 M-14 12 l8 6" stroke="#EF4444" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M2 -10 h12 M2 6 h12 M2 18 h12" stroke="#94A3B8" stroke-width="3" stroke-linecap="round"/>
    </g>
  </g>`
}

const CREW = [
  { id: 'scout', draw: scout, color: C.scout, model: 'haiku', job: 'finds things' },
  { id: 'builder', draw: builder, color: C.builder, model: 'sonnet', job: 'makes the change' },
  { id: 'architect', draw: architect, color: C.architect, model: 'opus', job: 'solves the hard part' },
  { id: 'reviewer', draw: reviewer, color: C.reviewer, model: 'haiku', job: 'checks the diff' },
]

const pill = (x, y, text, color) => {
  const w = text.length * 10 + 26
  return `<rect x="${x - w / 2}" y="${y - 14}" width="${w}" height="28" rx="14" fill="${color}"/>` +
    `<text x="${x}" y="${y + 5}" text-anchor="middle" font-family="${MONO}" font-size="14" font-weight="800" fill="${INK}">${text}</text>`
}
const note = (x, y, s = 1, color = C.white, op = 0.75) =>
  `<g transform="translate(${x} ${y}) scale(${s})" opacity="${op}"><path d="M0 0 v-26 l16 -5 v24" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` +
  `<ellipse cx="-4" cy="1" rx="6" ry="4.5" fill="${color}" transform="rotate(-20 -4 1)"/><ellipse cx="12" cy="-4" rx="6" ry="4.5" fill="${color}" transform="rotate(-20 12 -4)"/></g>`

function stars(w, h, n, seed = 7) {
  let s = seed
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  let o = ''
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h * 0.62, r = rnd() * 1.6 + 0.4
    o += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="#fff" opacity="${(rnd() * 0.6 + 0.2).toFixed(2)}"/>`
  }
  return o
}

// ---------- banner
function banner() {
  const W = 1280, H = 600
  const xs = [170, 390, 890, 1110]
  const crew = CREW.map((c, i) => `
    <g transform="translate(${xs[i]} 500)">${c.draw()}</g>
    <text x="${xs[i]}" y="536" text-anchor="middle" font-family="${SANS}" font-size="20" font-weight="800" fill="${C.white}">${c.id}</text>
    ${pill(xs[i], 566, c.model.toUpperCase(), c.color)}`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="opencode-model-orchestrator: Maestro the octopus conducts a robot crew. scout runs on haiku, builder on sonnet, architect on opus, reviewer on haiku.">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0B1020"/><stop offset="0.7" stop-color="#1B1340"/><stop offset="1" stop-color="#2A1650"/></linearGradient>
    <radialGradient id="spot" cx="0.5" cy="0" r="1"><stop offset="0" stop-color="#FDE68A" stop-opacity="0.35"/><stop offset="1" stop-color="#FDE68A" stop-opacity="0"/></radialGradient>
    <linearGradient id="stage" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3B2A6B"/><stop offset="1" stop-color="#1B1340"/></linearGradient>
  </defs>
  <rect width="${W}" height="${H}" rx="28" fill="url(#sky)"/>
  ${stars(W, H, 90)}
  <text x="${W / 2}" y="70" text-anchor="middle" font-family="${SANS}" font-size="48" font-weight="900" fill="${C.white}">opencode-model-orchestrator</text>
  <text x="${W / 2}" y="108" text-anchor="middle" font-family="${SANS}" font-size="21" fill="#C4B5FD">Conduct your agents. Pay for the right model.</text>
  <path d="M560 120 L720 120 L860 520 L420 520 Z" fill="url(#spot)"/>
  <ellipse cx="${W / 2}" cy="520" rx="600" ry="54" fill="url(#stage)"/>
  <ellipse cx="${W / 2}" cy="508" rx="250" ry="26" fill="#FDE68A" opacity="0.10"/>
  ${note(470, 210, 1.1, C.scout)}${note(800, 180, 0.9, C.architect)}${note(860, 260, 1.2, C.reviewer)}${note(420, 300, 0.8, C.builder)}
  <g transform="translate(640 330)">${maestro()}</g>
  <text x="640" y="490" text-anchor="middle" font-family="${SANS}" font-size="20" font-weight="800" fill="${C.white}">maestro</text>
  ${pill(640, 520, 'YOUR MODEL', C.maestro)}
  ${crew}
</svg>`
}

// ---------- logo: Maestro's face on the dark rounded square used by the other plugins.
function logo() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" role="img" aria-label="opencode-model-orchestrator">
  <title>opencode-model-orchestrator</title>
  <defs><clipPath id="sq"><rect x="4" y="4" width="120" height="120" rx="24"/></clipPath></defs>
  <rect x="4" y="4" width="120" height="120" rx="24" fill="#0B1020"/>
  <rect x="4.5" y="4.5" width="119" height="119" rx="23.5" fill="none" stroke="#1F2A44"/>
  <circle cx="22" cy="24" r="1.4" fill="#fff" opacity="0.7"/><circle cx="104" cy="30" r="1.1" fill="#fff" opacity="0.6"/><circle cx="96" cy="100" r="1.3" fill="#fff" opacity="0.5"/>
  <g clip-path="url(#sq)"><g transform="translate(58 62) scale(0.44)">${maestro()}</g></g>
</svg>`
}

// ---------- one card per crew member, for the README roles table.
function card(c) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="240" viewBox="0 0 220 240" role="img" aria-label="${c.id}: ${c.job}, runs on ${c.model} by default">
  <rect x="2" y="2" width="216" height="236" rx="22" fill="#0B1020" stroke="${c.color}" stroke-width="3"/>
  <circle cx="110" cy="110" r="70" fill="${c.color}" opacity="0.10"/>
  <g transform="translate(110 184) scale(0.88)">${c.draw()}</g>
  <text x="110" y="214" text-anchor="middle" font-family="${SANS}" font-size="20" font-weight="800" fill="${C.white}">${c.id}</text>
</svg>`
}

fs.writeFileSync(path.join(out, 'banner.svg'), banner())
fs.writeFileSync(path.join(out, 'logo.svg'), logo())
for (const c of CREW) fs.writeFileSync(path.join(out, 'crew', `${c.id}.svg`), card(c))
fs.writeFileSync(path.join(out, 'crew', 'maestro.svg'), `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="240" viewBox="0 0 220 240" role="img" aria-label="maestro: your main model, conducting">
  <rect x="2" y="2" width="216" height="236" rx="22" fill="#0B1020" stroke="${C.maestro}" stroke-width="3"/>
  <g transform="translate(100 100) scale(0.72)">${maestro()}</g>
  <text x="110" y="214" text-anchor="middle" font-family="${SANS}" font-size="20" font-weight="800" fill="${C.white}">maestro</text>
</svg>`)
console.log('wrote assets/banner.svg, assets/logo.svg and assets/crew/*.svg')
