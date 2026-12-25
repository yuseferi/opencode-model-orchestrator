# Configuration

Everything here is optional. Config files are merged in this order, later ones win:

1. plugin defaults
2. `~/.config/opencode/model-orchestrator.json` (every project)
3. `.opencode/model-orchestrator.json` (this project; `/mo-init` creates it)
4. `.opencode/model-orchestrator.local.json` (this project, only you)

[`model-orchestrator.example.json`](../model-orchestrator.example.json) shows the main keys.

## Presets and tiers

A preset gives each role a tier: `fast`, `balanced`, `deep`, or `off`.

| Preset | scout | builder | architect | reviewer |
|---|---|---|---|---|
| `eco` | fast | fast | balanced | off |
| `standard` (default) | fast | balanced | deep | fast |
| `max` | balanced | balanced | deep | balanced |

Switch with `/mo-preset eco`. A preset value can also be a `provider/model` id.

## Which model a tier runs on

Your `model_map` decides first:

```jsonc
{
  "model_map": {
    "fast": "ollama/qwen3-coder:30b",
    "balanced": "openai/gpt-6.1-terra",
    "deep": "anthropic/claude-opus-5-5"
  }
}
```

A tier you don't map is picked from the models OpenCode lists for your **default model's provider**:

- On Claude, `fast`, `balanced` and `deep` are the newest Haiku, Sonnet and Opus. If your default is Sonnet,
  `architect` therefore runs on the more expensive Opus; map `deep` to change that.
- On other vendors, `fast` is the newest small model of the same vendor (for example Luna, Flash or Mini) and
  `balanced` the newest mid-size one. Neither is picked if it is listed at a higher price than your default
  model. With no mid-size model, `balanced` is your default model. `deep` is always your default model.
- Preview, deprecated, free and special-purpose models are skipped when there is another match, and Bedrock
  regions are kept.
- If there is no match, the role is not routed: OpenCode's built-in agents keep working as before, and the HUD
  and `/mo-doctor` tell you.

A mapped model that OpenCode doesn't list is treated the same way, because calls to it would fail.
Run `/mo-doctor` to see every role's model.

`haiku`, `sonnet` and `opus` are the older names of the three tiers. They still work in presets and in
`model_map`. `fable` works as a preset value too.

## Guards

```jsonc
{
  "guards": {
    "loop": true,
    "deny_generated": ["**/*.pb.go", "**/mocks/**"],
    "large_read_shunt": false,
    "narrow_tests": { "block": ["go test ./...", "npm test $", "pytest $"] }
  }
}
```

| Key | What it does |
|---|---|
| `loop` | Warns after 3 identical calls with identical results and blocks the 5th. |
| `deny_generated` | Blocks reading files that match these globs. |
| `large_read_shunt` | `true` blocks whole-file reads of 400 lines or more in the main session. `{ "min_lines": 800 }` changes the limit. |
| `narrow_tests.block` | Blocks full test runs. |

A `narrow_tests` pattern matches the start of a command: `make test-unit` also blocks `make test-unit V=1`.
End it with ` $` to block the command only when it has no arguments: `pytest $` blocks `pytest -q` but allows
`pytest tests/test_cart.py`. By default only `go test ./...` is blocked. `/mo-init` writes patterns for the
npm, pnpm, yarn, Bun, pytest, Cargo or Go setup it finds. Use `[]` to turn the guard off.

## Other keys

| Key | Default | What it does |
|---|---|---|
| `playbook` | `"short"` | The delegation note added to the first prompt of a main session. `"full"` is longer, `"off"` adds nothing. Routing and guards run either way. |
| `playbook_append` | `.opencode/model-orchestrator/playbook.md` | Your own rules for this repo, added to the playbook. |
| `route_builtin_explore` | `true` | Send OpenCode's `explore` calls to `scout`. |
| `route_general_purpose` | `"builder"` | The role that gets OpenCode's `general` calls. |
| `disabled_agents` | `[]` | Roles to turn off in every preset. |
| `router.upgrade_roles` | `["architect"]` | Roles that may keep a model the caller asked for. |
| `prices` | `{}` | Prices for the [savings estimate](how-it-works.md#savings-estimate). |

Changes apply on the next tool or subagent call, role models included; no `/reload` needed. Invalid settings are reported in the HUD, in `/mo-doctor` and in the OpenCode log.
