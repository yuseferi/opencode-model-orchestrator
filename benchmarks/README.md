# OpenCode routing benchmark

Compare **plain OpenCode**, **Model Orchestrator**, and **Oh My OpenCode Slim** on the same tasks. The original OmO's current standalone harness is a separate comparison: OpenCode's session API cannot measure it. To compare with the legacy OpenCode edition, pin it as a fourth profile on an OpenCode version it supports and disclose any host-version difference.

## Run a trial

Requires Node.js 20+, OpenCode V2, and credentials for the chosen models. Create one isolated XDG config directory per profile, with `opencode/opencode.json` inside it. Use the same provider credentials and settings for all profiles. Start from the same minimal config and add only the plugin under test to `plugins` (pin the version). For MO, put your role model mapping in `opencode/model-orchestrator.json`. For Slim, put your preset in `opencode/oh-my-opencode-slim.json` and select its `orchestrator` agent explicitly.

```sh
node scripts/benchmark.mjs --task search --model "$MAIN_MODEL" --config "$PLAIN_CONFIG" --label plain
node scripts/benchmark.mjs --task search --model "$MAIN_MODEL" --config "$MO_CONFIG" --label mo
node scripts/benchmark.mjs --task search --model "$MAIN_MODEL" --config "$SLIM_CONFIG" --agent orchestrator --label slim
```

Each invocation starts a private loopback OpenCode server with an in-memory session database and a fresh fixture. The config directory isolates user settings; machine-managed settings and provider authentication still apply. Each run uses live model calls. The fixture directory is left in the temp directory for inspection. `--prepare` creates a fixture without starting OpenCode or calling a model.

## Evaluate

Run each profile on `search` (delegated read-only discovery), `fix` (a bounded bug fix), and `change` (a two-file change). Assertions are held outside the fixture. Use the same root model and comparable specialist models where both plugins offer the role. Keep the exact profiles and enabled integrations with the results, excluding credentials. Rotate profile order and run at least three trials per task and profile to expose cache and provider variance.

Each trial emits one JSON record with elapsed seconds, assertion result, root and child session usage, and OpenCode's reported USD total. Failed or still-running sessions don't receive a comparable total. A zero cost can mean the host didn't price a model; treat it as unknown unless independently confirmed. Report pass rate, median elapsed time and cost for passing runs, and input, output, reasoning and cache tokens separately. Disclose provider failures and verify that the expected specialist and model actually ran. These are small integration tasks; results do not establish performance on larger workloads or validate the HUD's counterfactual savings percentage.

## Pilot results

OpenCode `2.5.0`, MO `0.2.0`, Slim `3.0.9`. All three used the same LiteLLM provider and `litellm/openai/gpt-6-sol` as the main model. Plain OpenCode's `explore` inherited Sol; MO's `scout` and Slim's `explorer` used `litellm/openai/gpt-6-luna`. One sequential run per profile, in the order shown. Costs are OpenCode's reported estimates in USD.

| Profile | Passed | Seconds | Child cost | Total cost | Input / output / reasoning tokens | Cache read / write tokens |
|---|---|---:|---:|---:|---:|---:|
| Plain | Yes | 19.25 | $0.00868 | $0.06176 | 541 / 784 / 217 | 80,364 / 13,837 |
| MO | Yes | 23.01 | $0.00171 | $0.06210 | 920 / 987 / 337 | 122,803 / 21,970 |
| Slim | Yes | 30.10 | $0.00072 | $0.05802 | 541 / 699 / 207 | 94,300 / 17,104 |

MO's child cost about 80% less than plain OpenCode's in this setup, where the two children used different models. That gap does not isolate orchestration overhead. MO cost about 0.6% more on the full run. Slim had the lowest full-run cost for search, and plain OpenCode finished fastest.

For the two edit tasks, delegation was optional. Every profile made the edits directly in the main session. These runs measure behavior with the plugin loaded, without exercising cheaper worker routing or the guards. The profile order was MO → Slim → plain for `fix` and Slim → plain → MO for `change`.

| Task | Profile | Passed | Seconds | Total cost | Input / output / reasoning tokens | Cache read / write tokens |
|---|---|---|---:|---:|---:|---:|
| Fix | Plain | Yes | 10.23 | $0.04276 | 515 / 434 / 104 | 43,029 / 11,097 |
| Fix | MO | Yes | 11.00 | $0.04554 | 888 / 391 / 92 | 46,012 / 11,894 |
| Fix | Slim | Yes | 10.31 | $0.04888 | 515 / 397 / 30 | 51,069 / 13,347 |
| Change | Plain | Yes | 14.27 | $0.04753 | 545 / 749 / 112 | 43,893 / 11,620 |
| Change | MO | Yes | 20.55 | $0.10305 | 927 / 884 / 260 | 132,959 / 25,265 |
| Change | Slim | Yes | 18.31 | $0.05704 | 548 / 718 / 117 | 63,826 / 13,931 |

All nine runs passed. The differing cache counts and one run per task/profile make this a measurement check, not a ranking. The current fixtures do not establish that MO lowers end-to-end cost. A follow-up should repeat the direct-edit runs, then use a larger fixture with a predictable guard trigger to measure whether the avoided work offsets the overhead.

## Playbook overhead

To isolate the prompt change, build the same MO checkout once (`npm run build`). For this experiment use the checkout's absolute directory in all three profiles' `plugins` arrays instead of a published package. Keep provider settings, preset, model map, and guards identical; change only the `playbook` value in `opencode/model-orchestrator.json` (`full`, `short`, `off`). Leave `playbook_append` unset or absent in the fixture. Run `fix` to observe direct editing and `search` to check that the Scout still handles delegated work.

With the standard preset and no appended team rules, the original OpenCode playbook is **1,692 UTF-8 bytes**, the short version is **345 bytes**, and off adds **0 bytes**. This counts the rendered playbook text, excluding the separator before the user prompt. It does not measure provider tokens or billable cost.

```sh
node --input-type=module <<'EOF'
import { DEFAULTS } from './lib/core/config.mjs'
import { buildPlaybook } from './lib/core/playbook.mjs'
const host = { roleName: role => role, tool: 'subagent', handoff: '/mo-handoff' }
for (const playbook of ['full', 'short', 'off']) {
  console.log(playbook, Buffer.byteLength(buildPlaybook({ ...DEFAULTS, playbook }, process.cwd(), host)))
}
EOF
```

One run per mode and task on OpenCode `2.5.0`, with Sol as the main model and Luna as Scout via LiteLLM. The run order was full → short → off for `fix` and off → short → full for `search`.

| Task | Mode | Seconds | Total cost (USD) | Input / output / reasoning tokens | Cache read / write tokens |
|---|---|---:|---:|---:|---:|
| Fix | Full | 11.18 | $0.04478 | 888 / 388 / 22 | 45,998 / 11,883 |
| Fix | Short | 9.90 | $0.08255 | 584 / 342 / 92 | 82,677 / 24,203 |
| Fix | Off | 10.60 | $0.04107 | 512 / 427 / 92 | 32,924 / 11,308 |
| Search | Full | 19.28 | $0.06182 | 926 / 704 / 409 | 140,933 / 21,642 |
| Search | Short | 19.01 | $0.06182 | 628 / 599 / 435 | 158,722 / 21,250 |
| Search | Off | 18.29 | $0.05199 | 547 / 670 / 314 | 113,273 / 21,235 |

All six trials passed. The recorded sessions showed no child for any fix and a `scout` child using `litellm/openai/gpt-6-luna` for each search. Short reduced reported input tokens in both tasks, but it did not reduce whole-session cost in this sample. Search costs for full and short were effectively tied. Off cost the least in both single runs; the search prompt explicitly asked for delegation, so this does not show that off will delegate as reliably on unprompted tasks.
