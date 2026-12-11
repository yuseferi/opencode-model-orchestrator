// Renders docs/images/hud.png from the real hudParts() output, using the colours OpenCode's
// GitHub dark theme resolves the HUD tones to (sampled from a live TUI). Regenerate after changing the HUD:
//   node scripts/render-hud-image.mjs . /tmp/oc-hud.html
//   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars \
//     --force-device-scale-factor=2 --window-size=900,300 --screenshot=docs/images/hud.png file:///tmp/oc-hud.html
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const [pluginDir, out] = process.argv.slice(2)
const { hudParts, subagents } = await import(pathToFileURL(path.join(pluginDir, 'lib', 'opencode', 'tui.mjs')).href)

const s = (id, agent, providerID, model, running, updated = 0) => ({ id, agent, model: { providerID, id: model }, status: running ? 'running' : 'idle', time: { updated } })
const root = s('r', 'build', 'claude-code', 'claude-opus-5-5', false)
const running = subagents([
  root,
  s('a', 'scout', 'opencode-go', 'claude-haiku-5-5', true),
  s('b', 'scout', 'opencode-go', 'claude-haiku-5-5', true),
  s('c', 'builder', 'litellm', 'global.anthropic.claude-sonnet-5-5', true),
  s('d', 'reviewer', 'opencode-go', 'claude-haiku-5-5', false, 1),
], 'r')
const idle = subagents([
  root,
  s('a', 'scout', 'opencode-go', 'claude-haiku-5-5', false, 1),
  s('c', 'builder', 'litellm', 'global.anthropic.claude-sonnet-5-5', false, 2),
  s('e', 'architect', 'amazon-bedrock', 'global.anthropic.claude-opus-5-5', false, 3),
], 'r')

const C = {
  bg: '#0d1117', base: '#c9d1d9', faint: '#6a7078', muted: '#8b949e', border: '#30363d',
  accent: '#337e84', bar: '#122026', good: '#3fb950', warn: '#d29922',
  roles: { scout: '#3d7ac4', builder: '#9a6dd7', architect: '#377b3e', reviewer: '#c4793d' },
}
const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')
function span(p) {
  const role = C.roles[p.role] || C.base
  const st = {
    pill: `background:${C.accent};color:${C.bg};font-weight:700`,
    preset: `color:${C.base};font-weight:700`,
    sep: `color:${C.faint}`,
    active: `color:${role};font-weight:700`,
    role: `color:${role}`,
    model: `color:${C.base}`,
    provider: `color:${C.faint}`,
    good: `color:${C.good}`,
    warn: `color:${C.warn};font-weight:700`,
    saved: `color:${C.good};font-weight:700`,
    muted: `color:${C.muted}`,
  }[p.tone] || ''
  return `<span style="${st}">${esc(p.text)}</span>`
}
const line = parts => parts.map(span).join('')
const panel = (caption, parts) => `<figure><figcaption>${caption}</figcaption><div class="term">
<div class="hud">${line(parts)}</div>
<div class="box"><span class="bar">┃</span>  <span class="ph">Ask anything…</span></div>
<div class="box"><span class="bar">┃</span>  <span style="color:${C.base}">Build</span> <span style="color:${C.muted}">· Claude Opus 5.5</span></div>
</div></figure>`

fs.writeFileSync(out, `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#010409;font:14px/1.6 Menlo,"SF Mono",monospace;color:${C.base};padding:16px}
figure{margin:0 0 14px} figcaption{font:600 12px -apple-system,system-ui,sans-serif;color:#8b949e;margin:0 0 6px 2px;letter-spacing:.02em}
.term{background:${C.bg};border:1px solid ${C.border};border-radius:8px;padding:10px 14px;width:1120px;box-sizing:border-box}
.hud{white-space:pre;margin:0 -14px 6px;padding:0 14px 0 0;background:${C.bar}} .box{white-space:pre} .bar{color:${C.accent}} .ph{color:${C.muted}}
</style>
${panel('WHILE SUBAGENTS RUN', hudParts('threeway', { agents: running, savings: { saved: 0.42, baseline: 0.74 }, frame: 3 }))}
${panel('AFTER THEY FINISH', hudParts('threeway', { agents: idle, savings: { saved: 1.7, baseline: 1.75 } }))}`)
console.log('wrote', out)
