<div align="center">

<img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/logo.svg" alt="opencode-model-orchestrator logo: a diamond routing into three model nodes" width="128" height="128" />

# opencode-model-orchestrator

**Your main model conducts. Faster, cheaper models play the easy parts. Stop burning frontier tokens on `grep`.**

[![Works with OpenCode](https://img.shields.io/badge/works%20with-OpenCode-7C5CFF?style=flat-square)](https://opencode.ai)
[![npm version](https://img.shields.io/npm/v/opencode-model-orchestrator.svg?style=flat-square&color=cb3837&logo=npm)](https://www.npmjs.com/package/opencode-model-orchestrator)
[![npm downloads](https://img.shields.io/npm/dm/opencode-model-orchestrator.svg?style=flat-square&color=cb3837)](https://www.npmjs.com/package/opencode-model-orchestrator)
[![CI](https://img.shields.io/github/actions/workflow/status/yuseferi/opencode-model-orchestrator/ci.yml?style=flat-square&label=CI&logo=github)](https://github.com/yuseferi/opencode-model-orchestrator/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](./LICENSE)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-16A34A?style=flat-square)](./package.json)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square)](./CONTRIBUTING.md)
[![Sponsor](https://img.shields.io/badge/sponsor-GitHub%20Sponsors-ea4aaa?style=flat-square&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/yuseferi)

<img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/banner.jpg" alt="opencode-model-orchestrator: a lion conductor in a tuxedo (your main model) stands on a glowing podium and routes work to four animal specialists: a meerkat explorer with a spyglass (scout, fast search, light tier), a great horned owl with glasses, a lightbulb and blueprints (architect, deep reasoning, frontier tier), a beaver engineer in goggles with a wrench (builder, code and edits, mid tier) and a raccoon inspector in a deerstalker with a magnifying glass and a clipboard (reviewer, diff guard, fast tier). Badges: OpenCode compatible, all providers supported, routing active, 57% saved." width="100%" />

[Quickstart](#-quickstart) · [Meet the crew](#-meet-the-crew) · [Configure](#%EF%B8%8F-configure) · [HUD](#-hud) · [Commands](#-commands) · [Contributing](./CONTRIBUTING.md) · [Sponsor](https://github.com/sponsors/yuseferi)

**Enjoying the plugin? [⭐ Star the repo](https://github.com/yuseferi/opencode-model-orchestrator)**: stars are how other OpenCode users find it.

</div>

---

## ✨ Why this plugin?

One strong model doing everything is expensive. Most of a coding session is searching files, making
small edits and running checks, and a cheap model does those fine. `opencode-model-orchestrator` gives
your main model a team of subagents, each pinned to the right model. It routes OpenCode's built-in
`explore` and `general` agents to that team, and it blocks the classic money pits: reading generated
files, running the full test suite, and calling the same tool in a loop.

Choose MO for routing, tool guards, and usage estimates in your existing OpenCode workflow.
[Oh My OpenCode Slim](https://github.com/alvinunreal/oh-my-opencode-slim) provides a dedicated
orchestrator and background specialist workflows. [OmO](https://github.com/code-yeongyu/oh-my-openagent)
also offers a standalone harness. See the [benchmark pilot](benchmarks/README.md) for what we measured.

> **Status:** early (0.x). Routing, guards, loop protection, the playbook, the `/mo-*` commands and the
> TUI HUD work against the OpenCode V2 plugin API (server and TUI parts). Automatic handoff loading after
> a new session is not implemented yet. Try it on your own sessions before you rely on it.

![Edited OpenCode demo: Explore routes to Scout on a lower-cost model, the guard blocks go test ./..., and the targeted checkout test passes.](./assets/demo.gif)

*Edited replay of a real OpenCode V2 session: the main model stays on GPT‑6 Sol while Scout searches on GPT‑6 Luna.*

## 🎬 Meet the crew

<img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/crew.jpg" alt="The subagents of opencode-model-orchestrator, one card each: main session, a lion conductor (your main model, any provider, orchestrator); scout, a meerkat explorer (fast or light tier, read-only search); builder, a beaver engineer (mid or code tier, bounded code editing); architect, a great horned owl strategist (frontier or reasoning tier, design and escalation); reviewer, a raccoon inspector (fast tier, commit guard)" width="100%" />

| Role | Tier | Default alias¹ | What it does |
|---|---|---|---|
| **main session** | orchestrator | your model | 🦁 The conductor: plans, delegates bounded work, checks the results |
| **scout** | fast · read-only | `haiku` | 🔭 The explorer: read-only search, "where is X / who calls Y"; looks everywhere, touches nothing |
| **builder** | balanced · code | `sonnet` | 🦫 The engineer: bounded change from a clear spec, plus narrow checks |
| **architect** | deep · reasoning | `opus` | 🦉 The strategist: escalation only; design, races, problems still failing after two tries |
| **reviewer** | fast · diff guard | `haiku` | 🦝 The inspector: checks a diff against the intent before a commit |

¹ **Any provider, any model.** `haiku`, `sonnet` and `opus` are only the default tier aliases (lightweight,
mid, frontier). OpenCode can talk to any provider, so point each alias at whatever you run with
`model_map` (`openai/*`, `google/*`, `deepseek/*`, `openrouter/*`, `ollama/*`, a LiteLLM proxy,
`anthropic/*`, ...), or put a `provider/model` id straight into a preset. Models come from the active
preset (`eco`, `standard`, `max`). See [Configure](#%EF%B8%8F-configure).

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

Reload OpenCode (`/reload`). That's it: no dependencies to install. Working on the plugin itself? See [CONTRIBUTING.md](./CONTRIBUTING.md).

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

The aliases are tier names, not a vendor lock-in. Any provider OpenCode can reach works, and you can mix
them, for example a local model for the fast tier and a hosted one for the frontier tier:

```jsonc
{
  "model_map": {
    "haiku": "ollama/qwen3-coder",
    "sonnet": "openai/gpt-5",
    "opus": "google/gemini-2.5-pro"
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
- Changes to `guards`, `preset` or `route_*` apply on the next tool call. After changing a role's model, run `/reload`.
- New main sessions get a short delegation playbook. Set `"playbook": "full"` for the original guidance
  or `"playbook": "off"` to skip prompt injection entirely, including `playbook_append`. Routing and guards still run.
- Invalid presets/models and malformed config files are reported at plugin start (`plugin_start` in the
  log and a `console.warn` in the OpenCode log), not silently ignored.

## 📟 HUD

<img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/hud.png" width="760" alt="The HUD above the OpenCode composer while subagents run and after they finish">

Two theme-aware TUI surfaces:

```text
 ◆ MO  threeway  │  ⠸ ◎ scout haiku·go ×2   ⠸ ▣ builder sonnet·litellm  │  ✓ 1 done  │  ▼ 57% cheaper · subagents   (composer)
 ◆ MO  threeway                                                                                (home chip)
```

The `◆ MO` pill uses the theme accent. Each role has an icon (`◎` scout, `▣` builder, `◈` architect,
`✔` reviewer) and a theme colour; running roles are bold with a spinner, `×N` counts parallel calls, and
the provider tag shows where the role ran. With nothing running it shows the most recent route
(`◈ last architect opus·bedrock`) or `● ready`. `✓ N done` counts finished subagents. `▼ N% cheaper · subagents` compares the MO subagents' tokens on their own
model with the same tokens on the main session's model (list prices); `▲ N% extra · subagents` means routing
used a stronger model,
and it is left out when the main model has no list price. The session total is not repeated: OpenCode's
footer already shows it. `⚠ N config` appears when the config has a problem. The bar sits on a 14% tint of the theme
accent (blended in the plugin, since terminals have no transparency). The spinner only ticks
while a subagent runs. Icons are plain Unicode, so no Nerd Font is needed.

The TUI part reads OpenCode's own session graph: child sessions carry `agent` and `model`, and their
status says whether they are running. It therefore stays correct without a state file, and it works
against a remote server. It needs an OpenCode release with TUI plugin slots (2.4+). Subagent token totals are
recorded for the savings report (see below).

## 💸 Savings

<img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/savings.svg" alt="Routing savings: 51% lower subagent spend overall, 96–97% on delegation-heavy projects (list-price estimate)" width="100%" />

**In real OpenCode V2 usage over ten days, routing cut subagent spend by 51% overall, reaching 96–97% on delegation-heavy projects** (list-price estimate; main-session tokens excluded).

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
Logs written before token telemetry contain spawns only.

**Prices work for any provider.** Each model's price (USD per million tokens) comes from, in order:

1. `prices` in your config, for models nothing else knows or that you want to count as free:
   ```jsonc
   { "prices": { "ollama/qwen3-coder": { "input": 0, "output": 0 } } }
   ```
2. OpenCode's model catalog (the `cost` OpenCode already shows for each model).
3. [models.dev](https://models.dev), read from OpenCode's local cache (`~/.cache/opencode/models.json`,
   no network call), for models a proxy or custom provider lists at $0. `litellm/claude-sonnet-5-5`,
   `openrouter/anthropic/…` and Bedrock-style ids like `global.anthropic.claude-opus-5-5` are matched
   to the first-party price. Local providers (Ollama, LM Studio, vLLM, …) are never matched this way:
   a local `mistral` isn't billed at Mistral's API price.
4. Built-in Claude list prices, as a last resort.

Rates are stored with each subagent run, so `--all` reports stay correct later. A model with no price
anywhere is counted but left out of the estimate.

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

## 🗺️ Roadmap

- Automatic handoff loading after a new session (run `/mo-resume` yourself).

## ⚠️ Known limits

- Token telemetry only records while the plugin runs. A subagent that finishes while the plugin is stopped is not logged.
- Savings are list-price estimates. Discounts, batch pricing, subscriptions and long-context tiers are
  not modelled, and a $0 local model only counts as free once you declare it under `prices`.

## 🤝 Contributing

Bug reports, presets that worked for you, new guards and new characters are all welcome. Start with
[CONTRIBUTING.md](./CONTRIBUTING.md). Security issues go through [SECURITY.md](./SECURITY.md), not public issues.

## 💖 Sponsor

If routing saves you money, consider [sponsoring the project](https://github.com/sponsors/yuseferi).

## 📄 License

[MIT](LICENSE). The banner and crew images (`assets/banner.jpg`, `assets/crew.jpg`) were generated with Google Gemini; the rest of `assets/` is original and under the same license.
