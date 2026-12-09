# Security Policy

## Supported versions

Security fixes land in the latest published release of `opencode-model-orchestrator`.

| Version      | Supported |
| ------------ | --------- |
| 0.x (latest) | ✅        |

## Reporting a vulnerability

Please report suspected vulnerabilities privately through GitHub's
[private vulnerability reporting](https://github.com/yuseferi/opencode-model-orchestrator/security/advisories/new).
Please do not open a public issue for a security problem.

Include as much of the following as you can:

- the plugin version and the OpenCode version (`opencode --version`),
- your `.opencode/model-orchestrator.json` and the output of `/mo-doctor`,
- a minimal reproduction, and the impact you believe it has.

## What to expect

- A first response within a few business days.
- An initial assessment (severity, affected versions) after triage.
- A patch release plus a published GitHub Security Advisory once a fix is available, crediting you unless
  you ask to stay anonymous.

## What matters most in this project

The plugin runs inside OpenCode, rewrites subagent calls and decides which shell commands read-only
roles may run. Reports in these areas are the most valuable:

- a read-only role (`scout`, `architect`, `reviewer`) getting around its shell allow-list, writing files
  or running programs,
- a guard (generated files, large reads, full test suites, loop block) being bypassed in a way that a
  model could exploit,
- path traversal or symlink tricks that make the plugin read or write outside the project
  (config, playbook append, handoff notes, logs),
- prompts, responses or secrets ending up in `.opencode/model-orchestrator/log.jsonl`, which should hold
  events only,
- code execution triggered by a config file, an agent file or model metadata.

Out of scope: vulnerabilities in OpenCode itself, in model providers, or in the npm toolchain. Please
report those upstream.
