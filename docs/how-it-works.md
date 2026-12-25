# How it works

<img src="https://raw.githubusercontent.com/yuseferi/opencode-model-orchestrator/main/assets/routing.svg" alt="Routing: the main session sends subagent calls through the MO router and guards to scout, builder, architect or reviewer, each on its preset model" width="100%" />

| Piece | OpenCode mechanism |
|---|---|
| Roles | Registers `scout`, `builder`, `architect`, `reviewer` as subagents via `ctx.agent.transform` |
| Model per role | Set on the agent from the preset, and resolved again when OpenCode's model catalog changes; caller per-call model overrides are stripped for pinned roles (an `upgrade_roles` role, by default `architect`, may keep one) |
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

## HUD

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
footer already shows it. `⚠ N config` appears when the config has a
problem, and `⚠ N roles without a model · /mo-doctor` when a role is not routed because no usable model was found. The bar sits on a 14% tint of the theme
accent (blended in the plugin, since terminals have no transparency). The spinner only ticks
while a subagent runs. Icons are plain Unicode, so no Nerd Font is needed.

The TUI part reads OpenCode's own session graph: child sessions carry `agent` and `model`, and their
status says whether they are running. It therefore stays correct without a state file, and it works
against a remote server. It needs an OpenCode release with TUI plugin slots (2.4+). Subagent token totals are
recorded for the savings report (see below).

## Savings estimate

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

What the estimate leaves out:

- It compares subagent tokens only. Main-session tokens, including what it costs to delegate and read the
  answer back, are not counted, so it does not predict your bill. See the [benchmark](../benchmarks/README.md).
- Token telemetry only records while the plugin runs. A subagent that finishes while the plugin is stopped
  is not logged.
- Prices are list prices. Discounts, batch pricing, subscriptions and long-context tiers are not modelled,
  and a $0 local model only counts as free once you declare it under `prices`.
