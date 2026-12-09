// @ts-nocheck — loaded by the OpenCode runtime. The policy modules it imports are plain ESM and are
// covered by node:test (tests/unit/opencode.test.mjs); there is no TypeScript build step.
import { Plugin } from "@opencode/plugin"
import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { loadConfig, loadConfigCached, validateConfig } from "./lib/opencode/config.mjs"
import { resolveRoleModels } from "./lib/opencode/models.mjs"
import { roleDefs, READ_ONLY_ROLES } from "./lib/opencode/roles.mjs"
import { getState, logEvent, pruneLog, writePriceBook } from "./lib/opencode/session.mjs"
import { priceBook } from "./lib/core/pricing.mjs"
import { fillFromModelsDev } from "./lib/opencode/catalog.mjs"
import { beforeCall, afterCall, DEFAULT_SUBAGENTS } from "./lib/opencode/hooks.mjs"
import { trackUsage } from "./lib/opencode/usage.mjs"
import { initProject, setPreset, statusReport, doctorReport, resumeHandoff, handoffPrompt, rememberPrompt, playbookPrompt } from "./lib/opencode/commands.mjs"
import { buildPlaybook } from "./lib/core/playbook.mjs"
import { ROLES, activePreset } from "./lib/core/config.mjs"

// Promise-adapter API methods return the endpoint envelope ({ location, data }) unless the success
// schema has exactly one `data` field. Accept both shapes so this works as the API evolves.
function unwrap(value, key) {
  return value && typeof value === "object" && key in value ? value[key] : value
}

const stripRolePrefix = id => String(id || "").replace(/^model-orchestrator[/:]/, "")

export default Plugin.define({
  id: "model-orchestrator",
  async setup(ctx) {
    const dir = ctx.location.directory
    const { cfg, invalid } = loadConfig(dir)
    const configErrors = validateConfig(cfg)

    // Prefer the default provider when auto-detecting a family from installed models.
    let preferredProviderID
    try { preferredProviderID = unwrap(await ctx.model.default(), "data")?.providerID } catch { /* no default */ }
    let models = []
    try {
      models = unwrap(await ctx.model.list(), "data")
      if (!Array.isArray(models)) models = []
    } catch { /* no model list */ }

    const resolved = resolveRoleModels(cfg, models, preferredProviderID)
    // Prices for any provider: the `prices` config, then OpenCode's model catalog, then models.dev (from
    // OpenCode's local cache) for models listed at $0. Rebuilt at startup and whenever a subagent finishes
    // (re-listing models and re-reading the config), and written to disk for the TUI, which has no catalog
    // access. Pricing is best effort: any failure keeps the last book and never breaks the session.
    const refOf = m => (m?.providerID && m?.id ? `${m.providerID}/${m.id}` : null)
    let lastBook = {}
    const currentBook = async (extra = []) => {
      try {
        let list = models
        try {
          const fresh = unwrap(await ctx.model.list(), "data")
          if (Array.isArray(fresh)) list = models = fresh
        } catch { /* keep the previous list */ }
        const book = priceBook(list, loadConfigCached(dir).cfg.prices)
        const refs = [...list.map(refOf), ...Object.values(resolved.roles || {}).map(refOf), ...extra].filter(Boolean)
        fillFromModelsDev(book, refs)
        writePriceBook(dir, book)
        lastBook = book
      } catch (err) {
        logEvent(dir, { event: "hook_error", hook: "prices", message: String(err?.message || err) })
      }
      return lastBook
    }
    await currentBook()
    // A bundle (or an install outside this repo) can point at its own agents directory. The published
    // package ships dist/agents; in the source tree that path does not exist, so the shared agents/
    // directory is used via roleDefs' default.
    const packagedAgents = fileURLToPath(new URL("./agents", import.meta.url))
    const agentsDir = ctx.options?.agentsDir || process.env.MODEL_ORCHESTRATOR_AGENTS_DIR ||
      (existsSync(packagedAgents) ? packagedAgents : undefined)
    const defs = roleDefs(agentsDir)
    const examplePath = [
      fileURLToPath(new URL("./model-orchestrator.example.json", import.meta.url)),
      fileURLToPath(new URL("../model-orchestrator.example.json", import.meta.url)),
    ].find(p => existsSync(p))

    // Register scout / builder / architect / reviewer as OpenCode subagents with the preset model.
    const registrationFailed = new Set()
    try {
      await ctx.agent.transform((editor) => {
        for (const def of defs) {
          editor.update(def.id, (agent) => {
            if (!agent) { registrationFailed.add(def.id); return }
            agent.mode = "subagent"
            agent.description = def.description
            agent.system = def.system
            const ref = resolved.roles[def.id]
            if (ref) agent.model = ref
            if (READ_ONLY_ROLES.has(def.id)) {
              // Last match wins in OpenCode: append after any default allow rule so these actually deny.
              agent.permissions = [
                ...(agent.permissions || []),
                { action: "edit", resource: "*", effect: "deny" },
                { action: "subagent", resource: "*", effect: "deny" },
                { action: "webfetch", resource: "*", effect: "deny" },
                { action: "websearch", resource: "*", effect: "deny" },
              ]
            }
          })
        }
        // `update` creates missing agents; verify rather than assuming it did.
        for (const def of defs) if (!editor.get(def.id)) registrationFailed.add(def.id)
      })
    } catch (err) {
      // Registration is best-effort: never let it stop the guard hooks from being installed.
      for (const def of defs) registrationFailed.add(def.id)
      logEvent(dir, { event: "role_registration_failed", roles: [...registrationFailed], message: String(err?.message || err) })
    }

    // Main-vs-subagent classification from the agent registry, not only a fixed name list.
    // Normalize ids the same way the hooks do, so a namespaced entry still matches.
    const subagents = new Set(DEFAULT_SUBAGENTS)
    try {
      const list = unwrap(await ctx.agent.list(), "data")
      for (const a of Array.isArray(list) ? list : []) {
        if (a?.mode === "subagent" && a.id) subagents.add(stripRolePrefix(a.id))
      }
    } catch { /* registry unavailable */ }

    // Only route to roles that registered and have a resolved model; otherwise a role would silently
    // inherit the session model and defeat the routing.
    const available = new Set([...defs.map(d => d.id)].filter(id => !registrationFailed.has(id) && resolved.roles[id]))

    if (registrationFailed.size) {
      const roles = [...registrationFailed]
      logEvent(dir, { event: "role_registration_failed", roles })
      console.warn(`model-orchestrator: could not register roles: ${roles.join(", ")}`)
    }

    const start = { event: "plugin_start", preset: resolved.name, unresolved: resolved.unresolved, models: resolved.roles, routable: [...available] }
    if (configErrors.length) start.errors = configErrors
    if (invalid?.length) start.invalid = invalid
    logEvent(dir, start)
    if (configErrors.length || invalid?.length) {
      const lines = [...configErrors, ...(invalid || []).map(i => `${i.path}: ${i.message}`)]
      console.warn(`model-orchestrator: OpenCode config problems:\n  ${lines.join("\n  ")}`)
    }
    try { pruneLog(dir) } catch { /* no log yet */ }

    // A missing session id must not put unrelated sessions into one shared state bucket.
    let missingSessionLogged = false
    const stateFor = (event) => {
      if (event?.sessionID) return getState(event.sessionID)
      if (!missingSessionLogged) {
        missingSessionLogged = true
        logEvent(dir, { event: "hook_error", hook: "state", message: "tool event without sessionID; stateful guards skipped" })
      }
      return {}
    }

    await ctx.tool.hook("execute.before", (event) => {
      let decision
      try {
        decision = beforeCall(event, { cfg: loadConfigCached(dir).cfg, dir, state: stateFor(event), subagents, available, agentsDir })
        for (const e of decision.events || []) logEvent(dir, { ...e, session_id: event.sessionID })
      } catch (err) {
        logEvent(dir, { event: "hook_error", hook: "before", session_id: event.sessionID, message: String(err?.message || err) })
        // Cost guards fail open; the read-only shell boundary must not.
        const agent = stripRolePrefix(event?.agent)
        if (event?.tool === "shell" && READ_ONLY_ROLES.has(agent)) {
          throw new Error(`model-orchestrator: ${agent} is read-only and its shell policy could not be checked; the command was not run.`)
        }
        return
      }
      // OpenCode fails this one call with the message; the model sees it and continues.
      if (decision.deny) throw new Error(decision.deny)
      if (decision.input) event.input = decision.input
    })

    await ctx.tool.hook("execute.after", (event) => {
      try {
        const decision = afterCall(event, { cfg: loadConfigCached(dir).cfg, state: stateFor(event), subagents })
        for (const e of decision.events || []) logEvent(dir, { ...e, session_id: event.sessionID })
        if (!decision.warn) return
        logEvent(dir, { event: "loop_warning_text", session_id: event.sessionID, text: decision.warn })
        // The host ignores this hook's return value; append the warning to the result the model sees.
        if (event.status !== "completed" || !event.result) return
        const extra = { type: "text", text: decision.warn }
        if (typeof event.result === "string") {
          event.result = { content: [{ type: "text", text: event.result }, extra] }
        } else if (event.result && typeof event.result === "object") {
          const current = event.result.content
          const content = typeof current === "string"
            ? [{ type: "text", text: current }, extra]
            : Array.isArray(current) ? [...current, extra]
              : current && typeof current === "object" ? [current, extra]
                : [extra]
          event.result = { ...event.result, content }
        }
      } catch (err) {
        logEvent(dir, { event: "hook_error", hook: "after", session_id: event.sessionID, message: String(err?.message || err) })
      }
    })

    // Inject the playbook once per main session, before the first real prompt.
    const playbookInjected = new Set()
    try {
      await ctx.session.hook("prompt", async (event) => {
        const sessionID = String(event?.sessionID || "")
        if (!sessionID || playbookInjected.has(sessionID)) return
        const text = event?.prompt?.text || ""
        if (!text || text.trimStart().startsWith("/")) return
        const { cfg } = loadConfigCached(dir)
        if (cfg.playbook === "off") return
        // Subagent child sessions already carry their role system prompt.
        try {
          const info = unwrap(await ctx.session.get({ sessionID }), "data")
          if (info?.parentID) return
        } catch { /* session lookup unavailable */ }
        playbookInjected.add(sessionID)
        event.prompt.text = `${buildPlaybook(cfg, dir, { roleName: r => r, tool: 'subagent', handoff: '/mo-handoff' })}\n\n${text}`
      })
    } catch (err) {
      logEvent(dir, { event: "hook_error", hook: "prompt", message: String(err?.message || err) })
    }

    // The /mo-* commands.
    try {
      await ctx.command.transform((editor) => {
        editor.add({
          name: "mo-init",
          description: "Create the base config, playbook, memory index and .gitignore entries.",
          execute: async ({ sessionID }) => {
            let modelMap = {}
            try {
              const list = unwrap(await ctx.model.list(), "data")
              const def = unwrap(await ctx.model.default(), "data")
              const { cfg } = loadConfigCached(dir)
              const r = resolveRoleModels(cfg, Array.isArray(list) ? list : [], def?.providerID)
              const { preset } = activePreset(cfg)
              for (const role of ROLES) {
                const value = preset[role]
                const ref = r.roles[role]
                if (value && value !== "off" && ref && !String(value).includes("/")) modelMap[value] = `${ref.providerID}/${ref.id}`
              }
            } catch { /* fall back to the shipped example */ }
            await ctx.session.synthetic({ sessionID, text: initProject(dir, { examplePath, modelMap }) })
          },
        })
        editor.add({
          name: "mo-preset",
          description: "Show or switch the active preset (eco | standard | max).",
          execute: async ({ sessionID, prompt }) => {
            await ctx.session.synthetic({ sessionID, text: setPreset(dir, prompt?.text || "") })
          },
        })
        editor.add({
          name: "mo-status",
          description: "Show the preset and routed subagents from the local log, or savings across projects with --all [--root DIR].",
          execute: async ({ sessionID, prompt }) => {
            await ctx.session.synthetic({ sessionID, text: statusReport(dir, prompt?.text || "") })
          },
        })
        editor.add({
          name: "mo-doctor",
          description: "Check config, model mappings, agent registration and the log path.",
          execute: async ({ sessionID }) => {
            await ctx.session.synthetic({ sessionID, text: await doctorReport(dir, ctx) })
          },
        })
        editor.add({
          name: "mo-handoff",
          description: "Write a handoff note so a fresh session can continue this work.",
          execute: async ({ sessionID, delivery }) => {
            await ctx.session.prompt({ sessionID, text: handoffPrompt(dir), delivery: delivery || "steer" })
          },
        })
        editor.add({
          name: "mo-resume",
          description: "Continue from the pending handoff note; --discard drops it.",
          execute: async ({ sessionID, prompt, delivery }) => {
            const result = resumeHandoff(dir, prompt?.text || "")
            if (result.note) await ctx.session.prompt({ sessionID, text: result.text, delivery: delivery || "steer" })
            else await ctx.session.synthetic({ sessionID, text: result.text })
          },
        })
        editor.add({
          name: "mo-remember",
          description: "Save a non-obvious finding as a team-memory note for review.",
          execute: async ({ sessionID, prompt, delivery }) => {
            await ctx.session.prompt({ sessionID, text: rememberPrompt(dir, prompt?.text || ""), delivery: delivery || "steer" })
          },
        })
        editor.add({
          name: "mo-playbook",
          description: "Draft this repo's playbook append (narrow checks, generated code, roles).",
          execute: async ({ sessionID, prompt, delivery }) => {
            await ctx.session.prompt({ sessionID, text: playbookPrompt(dir, prompt?.text || ""), delivery: delivery || "steer" })
          },
        })
      })
    } catch (err) {
      logEvent(dir, { event: "hook_error", hook: "commands", message: String(err?.message || err) })
    }

    // Record subagent token totals for the savings report. The subscription is live-only: sessions
    // that finish while the plugin is stopped are not recorded.
    let stopUsage
    try {
      stopUsage = trackUsage(ctx, dir, currentBook)
    } catch (err) {
      logEvent(dir, { event: "hook_error", hook: "usage_setup", message: String(err?.message || err) })
    }

    return () => {
      try { stopUsage?.() } catch { /* already stopped */ }
    }
  },
})
