// @ts-nocheck — loaded by the OpenCode TUI runtime. JSX is compiled by scripts/build-opencode.mjs;
// the policy it renders is pure and covered by tests/unit/opencode-tui.test.mjs.
/** @jsxImportSource @opentui/solid */
import { Plugin, usePlugin } from "@opencode/plugin/tui"
import { For, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { hudChip, hudParts, subagents, isRunning, routingSavings, loadPreset, loadPrices } from "./dist/tui-data.js"

// One theme hue per role, stable across light and dark themes.
const ROLE_ORDER = ["scout", "builder", "architect", "reviewer"]
const ROLE_INDEX = new Map(ROLE_ORDER.map((role, i) => [role, i]))

// Reading the three config layers on every streamed token would stat the files thousands of times.
// Presets change rarely; two seconds is fast enough for /mo-preset and cheap enough for the composer.
let configCache = { dir: "", at: 0, value: null }
function configFor(dir) {
  const now = Date.now()
  if (configCache.value && configCache.dir === dir && now - configCache.at < 2000) return configCache.value
  let value = { name: "standard", errors: 0, unresolved: [] }
  try { value = loadPreset(dir) } catch { /* a TUI must render even when the config does not */ }
  configCache = { dir, at: now, value }
  return value
}

function useSessionModel(props) {
  const ctx = usePlugin()
  // Session events update the client's store; the beat makes sure this line re-reads it even when a
  // provider keeps a session "running" for minutes without a lifecycle event.
  const [beat, setBeat] = createSignal(0)
  const bump = () => setBeat(n => n + 1)
  onMount(() => {
    const types = [
      "session.created", "session.status", "session.idle", "session.deleted",
      "session.agent.selected", "session.model.selected",
      "session.usage.updated", "session.usage.recorded",
    ]
    const stops = types.map(type => {
      try { return ctx.data.on(type, bump) } catch { return null }
    })
    const timer = setInterval(bump, 2000)
    onCleanup(() => {
      for (const stop of stops) stop?.()
      clearInterval(timer)
    })
  })

  const dir = () => ctx.location?.directory || ctx.data.location.default()?.directory || ""
  const cfg = createMemo(() => { beat(); return configFor(dir()) })

  const snapshot = createMemo(() => {
    beat()
    const data = ctx.data.session
    const sessionID = props.sessionID
    let root = sessionID
    try { root = data.root(sessionID) || sessionID } catch { /* not loaded yet */ }

    // `list()` is the cached graph; `family()` can be empty before children are synced. Use both.
    const seen = new Map()
    try {
      for (const s of data.list()) if (s?.id) seen.set(s.id, s)
    } catch { /* store not ready */ }
    try {
      for (const id of data.family(root)) {
        if (seen.has(id)) continue
        const s = data.get(id)
        if (s) seen.set(id, s)
      }
    } catch { /* store not ready */ }

    const sessions = []
    for (const s of seen.values()) {
      let belongs = s.id === root
      if (!belongs) {
        try { belongs = data.root(s.id) === root } catch { belongs = false }
      }
      if (!belongs) continue
      let status = "idle"
      try { status = data.status(s.id) } catch { /* default */ }
      sessions.push({ ...s, status })
    }

    const agents = subagents(sessions, root)
    let parentModel = null
    try { parentModel = data.get(root)?.model || null } catch { /* not loaded yet */ }
    let book = {}
    try { book = loadPrices(dir()) } catch { /* Claude models are still priced */ }
    const savings = routingSavings(agents, parentModel, book)
    return { agents, savings, preset: cfg().name, errors: cfg().errors, unresolved: cfg().unresolved }
  })

  return snapshot
}

const roleColor = (theme, role) => {
  const i = ROLE_INDEX.get(role)
  const scale = i === undefined ? null : theme.categorical?.[i]
  return scale?.[500] || theme.text.base
}

// Terminals have no real transparency: blend the accent into the background ourselves, so the bar
// reads as a translucent tint of the theme accent in every terminal and in light and dark themes.
const BAR_OPACITY = 0.14

function toHex(rgb) {
  return `#${rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`
}

function ints(color) {
  try {
    if (color && typeof color.toInts === "function") return color.toInts().slice(0, 3)
    if (typeof color === "string" && /^#?[0-9a-f]{6}$/i.test(color)) {
      const h = color.replace("#", "")
      return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16))
    }
  } catch { /* unknown colour shape */ }
  return null
}

function tint(base, over, opacity = BAR_OPACITY) {
  const a = ints(base)
  const b = ints(over)
  if (!a || !b) return undefined
  return toHex(a.map((v, i) => v + (b[i] - v) * opacity))
}

const barBackground = theme => tint(theme.background?.base, theme.hue?.accent?.[500])

// Text nodes (<span>) only honour `style`: OpenCode's reconciler ignores `fg`/`attributes` props on them.
function styleOf(theme, part) {
  switch (part.tone) {
    case "pill": return { bg: theme.hue?.accent?.[500] || theme.text.base, fg: theme.background.base, bold: true }
    case "preset": return { fg: theme.text.base, bold: true }
    case "sep": return { fg: theme.text.faint }
    case "active": return { fg: roleColor(theme, part.role), bold: true }
    case "role": return { fg: roleColor(theme, part.role) }
    case "model": return { fg: theme.text.base }
    case "provider": return { fg: theme.text.faint }
    case "good": return { fg: theme.text.feedback.success.base }
    case "warn": return { fg: theme.text.feedback.warning.base, bold: true }
    case "saved": return { fg: theme.text.feedback.success.base, bold: true }
    case "muted": return { fg: theme.text.muted }
    default: return {}
  }
}

function Parts(props) {
  const ctx = usePlugin()
  return (
    <For each={props.parts()}>
      {part => <span style={styleOf(ctx.theme, part)}>{part.text}</span>}
    </For>
  )
}

/** The line above the composer: preset, running roles with a spinner, last route, done count, cost. */
function ComposerHud(props) {
  const snap = useSessionModel(props)
  // The spinner ticks only while a subagent runs, so an idle composer does not redraw.
  const [frame, setFrame] = createSignal(0)
  let spinner
  const running = createMemo(() => isRunning(snap().agents))
  createEffect(() => {
    if (running() && !spinner) spinner = setInterval(() => setFrame(n => n + 1), 100)
    if (!running() && spinner) { clearInterval(spinner); spinner = undefined }
  })
  onCleanup(() => { if (spinner) clearInterval(spinner) })
  const ctx = usePlugin()
  const parts = createMemo(() => hudParts(snap().preset, { ...snap(), frame: frame() }))
  return (
    <box flexDirection="row" width="100%" paddingRight={1} backgroundColor={barBackground(ctx.theme)}>
      <text truncate><Parts parts={parts} /></text>
    </box>
  )
}

/** The home-screen chip: visible before the first session of the day. */
function HomeChip() {
  const ctx = usePlugin()
  const [beat, setBeat] = createSignal(0)
  const timer = setInterval(() => setBeat(n => n + 1), 5000)
  onCleanup(() => clearInterval(timer))
  const dir = () => ctx.location?.directory || ctx.data.location.default()?.directory || ""
  const parts = createMemo(() => {
    beat()
    const cfg = configFor(dir())
    return hudChip(cfg.name, { errors: cfg.errors, unresolved: cfg.unresolved })
  })
  return <text><Parts parts={parts} /></text>
}

export default Plugin.define({
  id: "model-orchestrator.tui",
  setup(context) {
    const stops = []
    try {
      stops.push(context.ui.slot({
        append: "session.composer.top",
        render: input => <ComposerHud sessionID={input.sessionID} />,
      }))
    } catch { /* the server part must keep working without a TUI */ }
    try {
      stops.push(context.ui.slot({
        append: "home.footer.status",
        render: () => <HomeChip />,
      }))
    } catch { /* old host without the slot */ }
    return () => { for (const stop of stops) { try { stop() } catch { /* already disposed */ } } }
  },
})
