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
```

## Testing against your OpenCode

Point OpenCode at your checkout (the directory, not `plugin.ts`) and rebuild after each change:

```jsonc
// opencode.jsonc
{ "plugins": ["/path/to/opencode-model-orchestrator"] }
```

Then `/reload` in OpenCode and run `/mo-doctor`. Events go to `.opencode/model-orchestrator/log.jsonl` in
the project; warnings are prefixed with `model-orchestrator:` in the OpenCode log.

## Artwork

The monsters live in `scripts/art/characters.mjs`; the banner, logo and role cards in `scripts/art/gen.mjs`.
Run `scripts/art/render.sh` to rebuild the SVGs and PNGs in `assets/`. New monsters and poses are very
welcome. Keep them original, with thick ink outlines and the role colours from the HUD (◆ main teal,
◎ scout cyan, ▣ builder lime, ◈ architect pink, ✔ reviewer amber).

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

One-time setup, already done for this repo once it's live:

1. Publish the first version by hand: `npm login && npm publish` (prepack builds `dist/`).
2. On npmjs.com → package settings → **Trusted Publisher**: GitHub Actions, repo
   `yuseferi/opencode-model-orchestrator`, workflow `release.yml`.
3. In the GitHub repo settings → Variables → Actions, set `RELEASE_ENABLED` to `true`.

## Code of conduct

Be kind. Assume good intent. We follow the [Contributor Covenant](https://www.contributor-covenant.org/).
