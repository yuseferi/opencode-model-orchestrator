<div align="center">

<img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/logo.svg" alt="opencode-model-orchestrator logo: a diamond routing into three model nodes" width="128" height="128" />

# opencode-model-orchestrator

**Your main model conducts. Cheaper models play the easy parts. You stop paying Opus prices for `grep`.**

[![Works with OpenCode](https://img.shields.io/badge/works%20with-OpenCode-7C5CFF?style=flat-square)](https://opencode.ai)
[![npm version](https://img.shields.io/npm/v/opencode-model-orchestrator.svg?style=flat-square&color=cb3837&logo=npm)](https://www.npmjs.com/package/opencode-model-orchestrator)
[![npm downloads](https://img.shields.io/npm/dm/opencode-model-orchestrator.svg?style=flat-square&color=cb3837)](https://www.npmjs.com/package/opencode-model-orchestrator)
[![CI](https://img.shields.io/github/actions/workflow/status/yuseferi/opencode-model-orchestrator/ci.yml?style=flat-square&label=CI&logo=github)](https://github.com/yuseferi/opencode-model-orchestrator/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](./LICENSE)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-16A34A?style=flat-square)](./package.json)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square)](./CONTRIBUTING.md)
[![Sponsor](https://img.shields.io/badge/sponsor-GitHub%20Sponsors-ea4aaa?style=flat-square&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/yuseferi)

<img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/banner.svg" alt="Five cartoon monsters run an OpenCode session: the teal main session shouts the plan through a megaphone, scout (haiku) sits on the window with a spyglass, architect (opus) has a lightbulb idea, builder (sonnet) raises a wrench and reviewer (haiku) inspects the guard line with a magnifying glass" width="100%" />

[Quickstart](#-quickstart) · [Meet the monsters](#-meet-the-monsters) · [Configure](#%EF%B8%8F-configure) · [HUD](#-hud) · [Commands](#-commands) · [Contributing](./CONTRIBUTING.md) · [Sponsor](https://github.com/sponsors/yuseferi)

**Enjoying the plugin? [⭐ Star the repo](https://github.com/yuseferi/opencode-model-orchestrator)**: stars are how other OpenCode users find it.

</div>

---

## ✨ Why this plugin?

One strong model doing everything is expensive. Most of a coding session is searching files, making
small edits and running checks, and a cheap model does those fine. `opencode-model-orchestrator` gives
your main model a team of subagents, each pinned to the right model. It routes OpenCode's built-in
`explore` and `general` agents to that team, and it blocks the classic money pits: reading generated
files, running the full test suite, and calling the same tool in a loop.

> **Status:** early (0.x). Routing, guards, loop protection, the playbook, the `/mo-*` commands and the
> TUI HUD work against the OpenCode V2 plugin API (server and TUI parts). Automatic handoff loading after
> a new session is not implemented yet. Try it on your own sessions before you rely on it.

## 👾 Meet the monsters

| | Role | Default model | What it does |
|:-:|---|---|---|
| <img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/roles/main.svg" width="96" alt="main"> | **main session** | your model | Plans, delegates bounded work, checks the results |
| <img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/roles/scout.svg" width="96" alt="scout"> | **scout** | haiku | Read-only search: "where is X / who calls Y" |
| <img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/roles/builder.svg" width="96" alt="builder"> | **builder** | sonnet | Bounded change from a clear spec, plus narrow checks |
| <img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/roles/architect.svg" width="96" alt="architect"> | **architect** | opus | Escalation only: design, races, problems still failing after two tries |
| <img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/roles/reviewer.svg" width="96" alt="reviewer"> | **reviewer** | haiku | Checks a diff against the intent before a commit |

Models come from the active preset (`eco`, `standard`, `max`) and resolve to whatever providers you have
installed. See [Configure](#%EF%B8%8F-configure).

<img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/routing.svg" alt="Routing: the main session sends subagent calls through the MO router and guards to scout, builder, architect or reviewer, each on its preset model" width="100%" />

## 🚀 Quickstart

```bash
opencode plugin add opencode-model-orchestrator
```

Or add it to your config by hand:

```jsonc
// opencode.jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["opencode-model-orchestrator"]
}
```

Reload OpenCode (`/reload`). The package is self-contained. It ships the bundled server plugin, the TUI source (OpenCode compiles it with its own Solid/OpenTUI runtime) and the four role prompts. The OpenCode host provides `@opencode/plugin`, `solid-js` and `@opentui/*`, so the package declares none of them as dependencies. It is not meant to be installed outside OpenCode.

## 🧑‍💻 Install (local development)

```bash
git clone https://github.com/yuseferi/opencode-model-orchestrator.git
cd opencode-model-orchestrator
npm run build   # needs Bun (https://bun.sh)
```

```jsonc
// opencode.jsonc: path to the repository directory, not to plugin.ts
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/path/to/opencode-model-orchestrator"]
}
```

Reload OpenCode (`/reload`) after you change the plugin or a role's model. Guard and routing config is
re-read on every tool call, so changes to `guards`, `preset` or `route_*` don't need a reload. The local
plugin loads the built `dist/plugin.js` (via `exports`), so rerun `npm run build` after you change
`plugin.ts`, `lib/core` or `lib/opencode`.

## ⚙️ Configure

Create `.opencode/model-orchestrator.json` in the project (or
`~/.config/opencode/model-orchestrator.json` for every project). Start from
[`model-orchestrator.example.json`](model-orchestrator.example.json); it adds a `model_map` to the
shared preset config:

```jsonc
{
  "preset": "standard",
  "model_map": {
    "haiku": "anthropic/claude-haiku-4-5",
    "sonnet": "anthropic/claude-sonnet-5-5",
    "opus": "anthropic/claude-opus-5-5"
  },
  "guards": {
    "deny_generated": ["**/*.pb.go", "**/mocks/**"],
    "narrow_tests": { "block": ["go test ./..."] }
  }
}
```

- A preset value may be a family alias (`haiku`, `sonnet`, `opus`, `fable`), a `provider/model` id, or `off`.
- Aliases resolve through `model_map` first. With no entry, the adapter picks an installed model whose id
  or name contains the family, **from the default provider only**. If that provider has no match the role
  stays unresolved (set `model_map`); it is not routed to, so a built-in call is left untouched rather
  than sent to a role that would inherit the session model.
- Roles that stay unresolved are logged as `plugin_start` with an `unresolved` list.
- Merge order: plugin defaults < OpenCode defaults < user < project < `.local.json`.
- Invalid presets/models and malformed config files are reported at plugin start (`plugin_start` in the
  log and a `console.warn` in the OpenCode log), not silently ignored.

## 📟 HUD

<img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/hud.png" width="760" alt="The HUD above the OpenCode composer while subagents run and after they finish">

Two theme-aware TUI surfaces:

```text
 ◆ MO  threeway  │  ⠸ ◎ scout haiku·go ×2   ⠸ ▣ builder sonnet·litellm  │  ✓ 1 done  │  ▼ 57% saved   (composer)
 ◆ MO  threeway                                                                                (home chip)
```

The `◆ MO` pill uses the theme accent. Each role has an icon (`◎` scout, `▣` builder, `◈` architect,
`✔` reviewer) and a theme colour; running roles are bold with a spinner, `×N` counts parallel calls, and
the provider tag shows where the role ran. With nothing running it shows the most recent route
(`◈ last architect opus·bedrock`) or `● ready`. `✓ N done` counts finished subagents. `▼ N% saved` is the share of the MO subagents' cost on the main session's
model that routing avoided (list prices); `▲ N% extra` means routing used a stronger model,
and it is left out when the main model has no list price. The session total is not repeated: OpenCode's
footer already shows it. `⚠ N config` appears when the config has a problem. The bar sits on a 14% tint of the theme
accent (blended in the plugin, since terminals have no transparency). The spinner only ticks
while a subagent runs. Icons are plain Unicode, so no Nerd Font is needed.

The TUI part reads OpenCode's own session graph: child sessions carry `agent` and `model`, and their
status says whether they are running. It therefore stays correct without a state file, and it works
against a remote server. It needs an OpenCode release with TUI plugin slots (2.4+). Subagent token totals are
recorded for the savings report (see below).

## 💸 Savings

The server subscribes to `session.execution.*` events. When a child session ends, it reads that
session's cumulative tokens and cost and appends a `subagent_stop` event to the local log. Only MO roles
(`scout`, `builder`, `architect`, `reviewer`) are priced, so other orchestration plugins' subagents do
not inflate the number.

```text
/mo-status --days 30
/mo-status --all --root ~/code --days 30
```

`--all` walks the root (default: home, up to 6 levels) for `.opencode/model-orchestrator/log.jsonl`,
prices each session against its parent session's model, and prints per-project rows plus a grand total.
Claude-family models are priced from `lib/core/pricing.mjs`; non-Claude models are counted but left
unpriced. Logs written before token telemetry contain spawns only.

## 🪄 Commands

All commands use the `/mo-*` prefix:

| Command | What |
|---|---|
| `/mo-init` | Create `.opencode/model-orchestrator.json`, the playbook file, `agent-memory/INDEX.md` and `.gitignore` entries. Never overwrites. |
| `/mo-preset [name] [--team\|--user]` | Show or switch the preset. |
| `/mo-status [--days N] [--all [--root DIR]]` | Preset, routed subagents and guard blocks from the local log; `--all` aggregates savings across projects. |
| `/mo-doctor` | Config, resolved models, registered agents and log path. |
| `/mo-handoff` | Ask the agent to write `.opencode/model-orchestrator/handoff.md`. |
| `/mo-resume [--discard]` | Continue from the pending handoff note, or discard it. |
| `/mo-remember [what]` | Ask the agent to save a team-memory note under `agent-memory/`. |
| `/mo-playbook [focus]` | Ask the agent to draft `.opencode/model-orchestrator/playbook.md`. |

## 🔧 How it works

| Piece | OpenCode mechanism |
|---|---|
| Roles | Registers `scout`, `builder`, `architect`, `reviewer` as subagents via `ctx.agent.transform` |
| Model per role | Set on the agent from the preset; caller per-call model overrides are stripped for pinned roles (an `upgrade_roles` role, by default `architect`, may keep one) |
| Built-in routing | `subagent` calls to `explore` → `scout`, `general` → `route_general_purpose` (default `builder`) |
| Role off | Rejects the `subagent` call with a message the model sees |
| Guards | `ctx.tool.hook("execute.before")` for generated files, large reads, full test suites, read-only shells |
| Loop block | `execute.before` / `execute.after` with the shared guard functions |
| Playbook | Injected once into the first prompt of each main session; `/mo-playbook` drafts the append |
| Commands | `ctx.command.transform` registers `/mo-init`, `/mo-preset`, `/mo-status`, `/mo-doctor`, `/mo-handoff`, `/mo-resume`, `/mo-remember`, `/mo-playbook` |
| HUD | `tui.tsx` appends to `session.composer.top` and `home.footer.status`; OpenCode compiles the source with its own Solid runtime |
| Token telemetry | `ctx.event.subscribe("session.execution.*")` reads the child session's tokens/cost and logs `subagent_stop` |
| Savings | `/mo-status` and `/mo-status --all --root DIR` price MO subagent tokens against the parent session model |
| Log | `.opencode/model-orchestrator/log.jsonl` (events only: no prompts or responses); the directory writes its own `.gitignore` with `*` |

The plugin owns the four agent ids `scout`, `builder`, `architect` and `reviewer`: it updates them at
load with the preset model and role prompt. Do not define your own agents with those ids.

The published package ships `dist/agents`; if you install it somewhere unusual, override the directory
with the plugin option `agentsDir` or `MODEL_ORCHESTRATOR_AGENTS_DIR`.

## 🛠️ Development

```bash
npm install          # release tooling only; the plugin has no runtime dependencies
npm test             # unit tests (node --test)
npm run build        # writes dist/plugin.js, dist/tui-data.js and dist/agents/
npm run smoke        # packs the real tarball and loads it from a fake node_modules
npm pack --dry-run   # check that only dist/, tui.tsx, README, LICENSE and the example ship
```

`dist/` is generated and git-ignored. `prepack` builds it for `npm pack` and `npm publish`.

## 🗂️ Layout

| Path | What |
|---|---|
| `plugin.ts` | Server part: `Plugin.define`, agent registration, tool hooks, commands |
| `tui.tsx` | TUI part: the composer line and the home chip. Ships as source so OpenCode uses its own Solid runtime |
| `tui-data.ts` | Entry for the bundled policy behind the TUI (`dist/tui-data.js`) |
| `agents/*.md` | Role prompts and read-only shell allow-lists for scout, builder, architect and reviewer |
| `lib/core/` | Host-neutral policy: router, guards, signals, pricing, playbook, config, lock, logs |
| `lib/opencode/config.mjs` | `.opencode/` paths, config merge (with mtime cache), validation |
| `lib/opencode/models.mjs` | `provider/model` parsing, family resolution and auto-detection |
| `lib/opencode/roles.mjs` | Role descriptions and prompts read from `agents/*.md`; read-only shell lists |
| `lib/opencode/hooks.mjs` | Pure `beforeCall` / `afterCall` decisions (unit-tested) |
| `lib/opencode/session.mjs` | In-process session state and the JSONL log |
| `lib/opencode/usage.mjs` | Subagent token telemetry: terminal events → `subagent_stop` log records |
| `lib/opencode/tui.mjs` | Pure HUD model: subagent extraction, grouping, parts and chip (unit-tested) |
| `lib/opencode/commands.mjs` | `mo-init`, `mo-preset`, `mo-status`, `mo-doctor`, `mo-resume` and the model-driven prompts |
| `scripts/build.mjs` | Bundles the server part and the TUI policy data, copies the agent files |
| `scripts/package-smoke.mjs` | Loads the packed tarball the way a consumer would |
| `scripts/art/` | The monsters (`characters.mjs`), the logo, banner and role cards (`gen.mjs`), PNG rendering (`render.sh`) |

## 🗺️ Roadmap

- Automatic handoff loading after a new session (run `/mo-resume` yourself).

## ⚠️ Known limits

- Token telemetry only records while the plugin runs. A subagent that finishes while the plugin is stopped is not logged.
- Only Claude-family models have list prices. Other models are counted but left out of the savings
  estimate.

## 🤝 Contributing

Bug reports, presets that worked for you, new guards and new monsters are all welcome. Start with
[CONTRIBUTING.md](./CONTRIBUTING.md). Security issues go through [SECURITY.md](./SECURITY.md), not public issues.

## 💖 Sponsor

If routing saves you money, consider [sponsoring the project](https://github.com/sponsors/yuseferi).

## 📄 License

[MIT](LICENSE). The artwork in `assets/` is original and under the same license.
