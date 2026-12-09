# Contributing to opencode-model-orchestrator

Thanks for your interest! The project is small and focused, and it should stay that way, so
please read this short guide before you open a PR.

## Project philosophy

- **One job.** The plugin routes subagent work to the right model and keeps the session from wasting
  tokens. Features that drift from that belong in a sibling plugin.
- **Zero runtime dependencies.** The OpenCode host provides `@opencode/plugin`, `solid-js` and
  `@opentui/*`. Everything else is plain Node. A new runtime dependency needs a very strong reason.
- **Pure policy, thin glue.** Decisions live in pure, unit-tested functions (`lib/core/`,
  `lib/opencode/hooks.mjs`, `lib/opencode/tui.mjs`). `plugin.ts` and `tui.tsx` only wire them to the
  OpenCode API.
- **Fail open, never crash the host.** A broken config or a missing file is reported (log + `/mo-doctor`),
  and the session keeps working. The one exception: read-only roles fail closed when their shell
  policy can't be checked.
- **Cache-stable playbook.** The injected playbook must be byte-identical for the same config: no
  timestamps, no ordering drift. `tests/cache-stability/` guards this.

## Development setup

Requires Node.js ≥ 20 and [Bun](https://bun.sh) (only for building the bundle).

```bash
git clone https://github.com/yuseferi/opencode-model-orchestrator.git
cd opencode-model-orchestrator
npm install      # release tooling only; the plugin itself has no dependencies
npm test         # node:test, no build needed
npm run build    # dist/plugin.js, dist/tui-data.js, dist/agents/
npm run smoke    # pack the tarball and load it like a consumer would
npm pack --dry-run  # only dist/, tui.tsx, README, LICENSE and the example should ship
```

`dist/` is generated and git-ignored; `prepack` builds it for `npm pack` and `npm publish`.

### Where things live

| Path | What |
|---|---|
| `plugin.ts` | Server part: agent registration, tool hooks, commands |
| `tui.tsx` | TUI part (HUD). Ships as source so OpenCode compiles it with its own Solid runtime |
| `agents/*.md` | Role prompts and read-only shell allow-lists |
| `lib/core/` | Host-neutral policy: router, guards, pricing, playbook, config |
| `lib/opencode/` | OpenCode glue: config, model resolution, hooks, session log, telemetry, HUD model, commands |
| `scripts/` | Build, package smoke test, logo/diagram rendering (`art/`) |
| `tests/` | `node:test` unit tests and playbook cache-stability checks |

## Testing against your OpenCode

Point OpenCode at your checkout (the directory, not `plugin.ts`) and rebuild after each change:

```jsonc
// opencode.jsonc
{ "plugins": ["/path/to/opencode-model-orchestrator"] }
```

Then `/reload` in OpenCode and run `/mo-doctor`. Events go to `.opencode/model-orchestrator/log.jsonl` in
the project; warnings are prefixed with `model-orchestrator:` in the OpenCode log.

## Artwork

The README banner and crew images (`assets/banner.jpg`, `assets/crew.jpg`) were generated with Google
Gemini; replace them with a 1920×1080 JPEG of similar weight (~0.5 MB). The logo comes from
`scripts/art/gen.mjs`; the routing diagram is hand-written `assets/routing.svg`. Run
`scripts/art/render.sh` to rebuild the logo and the PNGs. Keep the crew's role colours (◆ main teal,
◎ scout amber, ▣ builder orange, ◈ architect violet, ✔ reviewer emerald), and label roles by tier, never by
a vendor's model name: OpenCode can route any role to any provider.

## Pull request checklist

- [ ] `npm test` passes; behaviour changes come with tests
- [ ] `npm run smoke` passes if you touched `plugin.ts`, `tui.tsx`, the build or `package.json`
- [ ] No new runtime dependencies (or a strong reason in the PR description)
- [ ] README updated if config, commands or behaviour changed
- [ ] Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `chore:`…). They drive the version bump and the changelog.

## Reporting bugs

Use the bug-report template and include:

- the plugin version and OpenCode version (`opencode --version`)
- the output of `/mo-doctor`
- your `.opencode/model-orchestrator.json` (no secrets in it, but check)
- relevant lines from `.opencode/model-orchestrator/log.jsonl`. It holds events only, never prompts or
  responses.

## Releasing (maintainers)

Releases are automated with `semantic-release` on every push to `main` (`release.yml`): it picks the
version from the commit messages, updates `CHANGELOG.md`, tags, creates the GitHub Release and publishes
to npm with OIDC Trusted Publishing and provenance. No npm token is stored in the repo.

Use [Conventional Commits](https://www.conventionalcommits.org): `feat:` → minor, `fix:` → patch,
`feat!:` / `BREAKING CHANGE:` → major; `docs:`, `ci:`, `chore:`, `test:` don't release.

One-time setup (done):

1. Publish the first version by hand: `npm login && npm publish --no-provenance` (prepack builds
   `dist/`; provenance only works from CI).
2. Make this repo's `release.yml` the package's Trusted Publisher:
   `npm trust github opencode-model-orchestrator --repo yuseferi/opencode-model-orchestrator --file release.yml --allow-publish`
   (or npmjs.com → package settings → Trusted Publisher).

`plugin-scan.yml` runs the AI plugin security scanner on every push and pull request.

## Code of conduct

Be kind. Assume good intent. We follow the [Contributor Covenant](https://www.contributor-covenant.org/).
