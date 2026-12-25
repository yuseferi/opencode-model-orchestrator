<div align="center">

<img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/logo.svg" alt="" width="96" height="96" />

# opencode-model-orchestrator

**Choose which model each OpenCode subagent runs on. Keep your main model, send searches to a cheaper one, and see the estimated savings.**

[![npm version](https://img.shields.io/npm/v/opencode-model-orchestrator.svg?style=flat-square&color=cb3837&logo=npm)](https://www.npmjs.com/package/opencode-model-orchestrator)
[![CI](https://img.shields.io/github/actions/workflow/status/yuseferi/opencode-model-orchestrator/ci.yml?style=flat-square&label=CI&logo=github)](https://github.com/yuseferi/opencode-model-orchestrator/actions/workflows/ci.yml)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-16A34A?style=flat-square)](./package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](./LICENSE)

<img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/demo.gif" alt="OpenCode demo: explore is routed to Scout on a cheaper model, the guard blocks go test ./..., and the targeted checkout test passes." width="100%" />

<em>Edited replay of a real session: the main model stays on GPT‑6 Sol while Scout searches on GPT‑6 Luna.</em>

</div>

## Install

Needs OpenCode V2 (2.4 or later for the HUD).

```bash
opencode plugin add opencode-model-orchestrator
```

Run `/reload` in OpenCode, then `/mo-doctor` to see which model each role got.

There is usually nothing to configure. The plugin looks at your default model and picks smaller ones from the
same provider and vendor:

| Your default model | scout, reviewer | builder | architect |
|---|---|---|---|
| Claude Opus 5.5 | Haiku 5.5 | Sonnet 5.5 | Opus 5.5 |
| GPT‑6.2 Sol | GPT‑6 Luna | GPT‑6.1 Terra | GPT‑6.2 Sol |
| Gemini 4 Neon | Gemini 3.8 Flash | Gemini 4 Neon | Gemini 4 Neon |

These are examples; the result depends on the models your provider offers. If there is no clear match, the role
is not routed and the HUD says so. Set any model yourself with [`model_map`](docs/configuration.md#which-model-a-tier-runs-on).

## What you get

- **Routing.** OpenCode's built-in `explore` and `general` subagents normally run on your main model. Here they
  go to `scout` and `builder`, each on its own model.
- **Guards.** Block full test runs, reads of generated files, and the same call repeated in a loop.
- **A HUD.** Shows which subagent is running, on which model, and the estimated saving.
- **Reports.** `/mo-status` shows routed subagents and estimated savings, for any provider with known prices.

<img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/hud.png" width="760" alt="Example of the HUD above the OpenCode composer, while subagents run and after they finish">

## The crew

<img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/crew.jpg" alt="The subagents of opencode-model-orchestrator, one card each: main session, a lion conductor (your main model, any provider, orchestrator); scout, a meerkat explorer (fast or light tier, read-only search); builder, a beaver engineer (mid or code tier, bounded code editing); architect, a great horned owl strategist (frontier or reasoning tier, design and escalation); reviewer, a raccoon inspector (fast tier, commit guard)" width="100%" />

| Role | Tier | What it does |
|---|---|---|
| **scout** | fast | Read-only search: "where is X", "who calls Y" |
| **builder** | balanced | A bounded change from a clear spec, plus narrow checks |
| **architect** | deep | Design questions and problems that survived two attempts |
| **reviewer** | fast | Checks a diff against the request before a commit |

Your main model stays in charge: it plans, delegates and checks the results.

## Does it save money?

**On subagent work, usually. On your whole bill, it depends on how much you delegate.**

- Over ten days of the author's own use, subagents cost an estimated **51% less** than the same tokens on the
  main model. That is a list-price estimate and leaves out main-session tokens.
- In our small [benchmark pilot](benchmarks/README.md), the delegated search itself cost about 80% less, but
  **total** cost was not lower than plain OpenCode: about the same for the search task, and higher for two small
  edits where nothing was delegated. It was one run per task, so treat it as a caution, not a ranking.

Expect the most from long sessions with a lot of searching on an expensive main model, and little from quick
edits. Check your own numbers with `/mo-status --days 30`.

## How it compares

| | Choose it if you want |
|---|---|
| **This plugin** | Your current main agent and workflow, with cheaper subagents, guards and a savings report. It adds one short note (345 bytes by default) to each main session. |
| [opencode-model-router](https://github.com/marco-jardim/opencode-model-router) | A routing protocol in the system prompt, budget modes, and automatic fallback to another provider. |
| [Oh My OpenCode Slim](https://github.com/alvinunreal/oh-my-opencode-slim) | A dedicated orchestrator agent that runs a team of specialists in the background. |

## Commands

| Command | What |
|---|---|
| `/mo-init` | Create `.opencode/model-orchestrator.json` with models you have installed and full-suite test guards for your project, plus the playbook file, `agent-memory/INDEX.md` and `.gitignore` entries. Never overwrites. |
| `/mo-preset [name] [--team\|--user]` | Show or switch the preset. |
| `/mo-status [--days N] [--all [--root DIR]]` | Preset, routed subagents and guard blocks from the local log; `--all` aggregates savings across projects. |
| `/mo-doctor` | Config, the model each role runs on (with suggestions when one is missing), registered agents and log path. |
| `/mo-handoff` | Ask the agent to write `.opencode/model-orchestrator/handoff.md`. |
| `/mo-resume [--discard]` | Continue from the pending handoff note, or discard it. |
| `/mo-remember [what]` | Ask the agent to save a team-memory note under `agent-memory/`. |
| `/mo-playbook [focus]` | Ask the agent to draft `.opencode/model-orchestrator/playbook.md`. |

## Docs

- [Configuration](docs/configuration.md): presets, models, guards and every other setting
- [How it works](docs/how-it-works.md): OpenCode hooks, the HUD and how savings are priced
- [Benchmark](benchmarks/README.md): method, results and how to run it yourself

**Status:** early (0.x). Handoff notes are not loaded automatically yet: run `/mo-resume` in the new session.

## Contributing

Bug reports, new guards and model picks that worked for you are welcome. Start with
[CONTRIBUTING.md](./CONTRIBUTING.md), and report security issues through [SECURITY.md](./SECURITY.md).

If the plugin is useful to you, a [star](https://github.com/yuseferi/opencode-model-orchestrator) helps other
OpenCode users find it. You can also [sponsor the project](https://github.com/sponsors/yuseferi).

## License

[MIT](LICENSE). The banner and crew images (`assets/banner.jpg`, `assets/crew.jpg`) were generated with Google
Gemini; the rest of `assets/` is original and under the same license.
