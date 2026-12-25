import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { globToRegExp, matchesAny, blockedCommand, isFullGoTest, largeReadCheck, recordCall, loopBlocked, segments, agentBashPrefixes, outsidePrefixes, substitutions, unsafeGitOption, unsafeOption, agentBashPolicy, READ_ONLY_DEFAULTS } from '../../lib/core/guards.mjs'

test('glob matching', () => {
  assert.ok(globToRegExp('vendor/**').test('vendor/a/b.go'))
  assert.ok(globToRegExp('**/*.pb.go').test('api/v1/x.pb.go'))
  assert.ok(globToRegExp('**/*.pb.go').test('x.pb.go'))
  assert.ok(!globToRegExp('**/*.pb.go').test('x.go'))
  assert.ok(globToRegExp('**/mocks/**').test('internal/mocks/m.go'))
  assert.ok(globToRegExp('.local.config*.yml').test('.local.config_prd.yml'))
  assert.ok(matchesAny('./go.sum', ['go.sum']))
  assert.ok(!matchesAny('go.mod', ['go.sum']))
})

test('segments split compound commands', () => {
  assert.deepEqual(segments('cd x && go test ./... | tail'), ['cd x', 'go test ./...', 'tail'])
})

test('full go test runs are detected, narrow ones are not', () => {
  assert.ok(isFullGoTest('go test ./...'))
  assert.ok(isFullGoTest('go test -race -v ./...'))
  assert.ok(isFullGoTest('go test -count=1 github.com/x/y/...', 'github.com/x/y'))
  assert.ok(!isFullGoTest('go test ./internal/x/...'))
  assert.ok(!isFullGoTest('go test ./app/a/... -run TestB'))
  assert.ok(!isFullGoTest('go build ./...'))
})

test('blockedCommand: go test variants and make targets', () => {
  const block = ['go test ./...', 'make test-unit', 'make test-e2e']
  assert.ok(blockedCommand('go test -race ./...', block))
  assert.ok(blockedCommand('cd repo && go test ./... 2>&1 | tail -20', block))
  assert.ok(blockedCommand('make test-unit', block))
  assert.ok(blockedCommand('make test-unit V=1', block))
  assert.equal(blockedCommand('make test-unit-selective', block), null)
  assert.equal(blockedCommand('make test-e2e-hbs', block), null)
  assert.equal(blockedCommand('go test ./internal/x/... -run TestY', block), null)
  assert.equal(blockedCommand('go vet ./...', block), null)
})

test('blockedCommand: ./... after cd into a repo subdirectory is scoped, not a full run', () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-cd-'))
  fs.mkdirSync(path.join(proj, 'app', 'foo'), { recursive: true })
  const block = ['go test ./...']
  assert.equal(blockedCommand('cd app/foo && go test ./...', block, 'example.com/m', proj), null)
  assert.equal(blockedCommand('cd ./app/foo/ && go test -v ./... | tail', block, 'example.com/m', proj), null)
  assert.ok(blockedCommand(`cd ${proj} && go test ./...`, block, 'example.com/m', proj))   // repo root
  assert.ok(blockedCommand('cd . && go test ./...', block, 'example.com/m', proj))
  assert.ok(blockedCommand('cd .. && go test ./...', block, 'example.com/m', proj))       // above the repo
  assert.ok(blockedCommand('cd missing && go test ./...', block, 'example.com/m', proj))  // unknown dir
  assert.ok(blockedCommand('cd app/foo && go test example.com/m/...', block, 'example.com/m', proj)) // module path is still full
})

test('large-read shunt only triggers on whole-file reads of big files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-shunt-'))
  fs.writeFileSync(path.join(dir, 'big.go'), 'x\n'.repeat(500))
  fs.writeFileSync(path.join(dir, 'small.go'), 'x\n'.repeat(10))
  const opts = { min_lines: 400 }
  assert.ok(largeReadCheck(dir, { file_path: path.join(dir, 'big.go') }, opts))
  assert.equal(largeReadCheck(dir, { file_path: path.join(dir, 'big.go'), offset: 1, limit: 50 }, opts), null)
  assert.equal(largeReadCheck(dir, { file_path: path.join(dir, 'small.go') }, opts), null)
  assert.equal(largeReadCheck(dir, { file_path: path.join(dir, 'missing.go') }, opts), null)
  assert.equal(largeReadCheck(dir, { file_path: path.join(dir, 'big.go') }, false), null)
})

test('loop guard counts identical call + identical result only', () => {
  const s = {}
  const ti = { file_path: 'a.go' }
  assert.equal(recordCall(s, 'Read', ti, 'same'), 1)
  assert.equal(recordCall(s, 'Read', ti, 'same'), 2)
  assert.equal(recordCall(s, 'Read', ti, 'same'), 3)
  assert.equal(loopBlocked(s, 'Read', ti, 5), false)
  assert.equal(recordCall(s, 'Read', ti, 'same'), 4)
  assert.equal(loopBlocked(s, 'Read', ti, 5), true)
  assert.equal(loopBlocked(s, 'Read', { file_path: 'b.go' }, 5), false)
  // New output (file changed) resets the counter.
  assert.equal(recordCall(s, 'Read', ti, 'changed'), 1)
  assert.equal(loopBlocked(s, 'Read', ti, 5), false)
})

test('loop guard key ignores argument order', () => {
  const s = {}
  recordCall(s, 'Grep', { pattern: 'x', path: 'a' }, 'r')
  assert.equal(recordCall(s, 'Grep', { path: 'a', pattern: 'x' }, 'r'), 2)
})

test('full-suite guard sees through quoting, subshells, bash -c and wrappers', async () => {
  const { blockedCommand: blocked } = await import('../../lib/core/guards.mjs')
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-gs-'))
  fs.mkdirSync(path.join(proj, 'sub'))
  const BL = ['go test ./...', 'make test-unit']
  try {
    for (const c of [`bash -c "go test ./..."`, `sh -c 'go test ./...'`, `go test "./..."`, `(go test ./...)`, `go test ./...&`,
      `echo $(go test ./...)`, `echo "$(go test ./...)"`, 'go test all', 'cd sub && go test all', 'FOO=1 make test-unit',
      'make -j4 test-unit', 'sudo -E go test ./...', '{ go test ./...; }']) {
      assert.ok(blocked(c, BL, 'example.com/app', proj), `should block: ${c}`)
    }
    for (const c of ['echo go test ./...', 'git commit -m "skip go test ./... for now"', 'grep -r "go test ./..." .',
      'go test -C sub ./...', 'cd sub && go test ./...', 'make test-unit-selective', 'go build ./...']) {
      assert.equal(blocked(c, BL, 'example.com/app', proj), null, `should allow: ${c}`)
    }
  } finally { fs.rmSync(proj, { recursive: true, force: true }) }
})

test('git options that write files or run programs are detected', async () => {
  const { unsafeGitOption } = await import('../../lib/core/guards.mjs')
  for (const c of ['git diff --output=/tmp/x', 'git log -p --output /tmp/x', "git grep --open-files-in-pager='touch x' hi", 'git grep -Ovi hi', 'cd a && git diff --output=x']) {
    assert.ok(unsafeGitOption(c), c)
  }
  for (const c of ['git log -Oorder.txt', 'git diff HEAD~1', 'git grep -n foo', 'echo --output=x']) assert.equal(unsafeGitOption(c), null, c)
})

test('deny_generated: brace globs, symlinked paths and (on macOS/Windows) case', async () => {
  const { relToProject } = await import('../../lib/core/guards.mjs')
  assert.ok(matchesAny('api/x.pb.go', ['**/*.{pb,gen}.go']))
  assert.ok(matchesAny('api/x.gen.go', ['**/*.{pb,gen}.go']))
  assert.ok(!matchesAny('api/x.go', ['**/*.{pb,gen}.go']))
  if (process.platform === 'darwin' || process.platform === 'win32') assert.ok(matchesAny('Vendor/x.go', ['vendor/**']))
  const real = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-real-'))
  const link = `${real}-link`
  try {
    fs.mkdirSync(path.join(real, 'vendor'))
    fs.writeFileSync(path.join(real, 'vendor', 'a.go'), 'x')
    fs.symlinkSync(real, link)
    assert.equal(relToProject(link, path.join(real, 'vendor', 'a.go')), path.join('vendor', 'a.go'))
  } finally { fs.rmSync(link, { force: true }); fs.rmSync(real, { recursive: true, force: true }) }
})

test('read-only roles: Bash prefixes come from agent frontmatter; plain Bash is unrestricted', () => {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'agents')
  assert.deepEqual(agentBashPrefixes(dir, 'scout'), ['graphify query', 'git log'])
  assert.deepEqual(agentBashPrefixes(dir, 'reviewer'), ['git diff', 'git status', 'git log'])
  assert.equal(agentBashPrefixes(dir, 'builder'), null)
  assert.equal(agentBashPrefixes(dir, 'no-such-role'), null)
})

test('outsidePrefixes allows listed commands and read-only filters, nothing else', () => {
  const p = ['git log', 'git diff']
  assert.equal(outsidePrefixes('git log -1 --format=%s', p), null)
  assert.equal(outsidePrefixes('git log --oneline | head -5', p), null)
  assert.equal(outsidePrefixes('git diff HEAD~1 2>&1 | grep -n foo', p), null)
  assert.equal(outsidePrefixes('git diff 2>/dev/null', p), null)
  assert.equal(outsidePrefixes('git status --short', p), 'git status --short')
  assert.ok(outsidePrefixes('git log && rm -rf x', p))
  assert.ok(outsidePrefixes('git log $(touch y)', p))
  // Review findings: substitutions inside double quotes, nested, backticks, process substitution.
  assert.ok(outsidePrefixes('git log "$(rm -rf ~; echo $(git log))"', p))
  assert.ok(outsidePrefixes('git log "$(git log -1 > out.txt)"', p))
  assert.ok(outsidePrefixes('git log `id`', p))
  assert.ok(outsidePrefixes('git diff <(cat /etc/passwd)', p))
  assert.equal(outsidePrefixes("git log --grep='$(literal)'", p), null)
  assert.equal(outsidePrefixes('GIT_EXTERNAL_DIFF="touch /tmp/x" git diff', p), 'an environment variable assignment')
  assert.equal(outsidePrefixes('git log | PAGER=x head', p), 'an environment variable assignment')
  // Plain words only: a backslash inside double quotes is refused too (stricter than needed, never unsafe).
  assert.ok(outsidePrefixes('git log --grep="a\\"b > c"', p))
  assert.ok(outsidePrefixes('git log > out.txt', p))
  assert.equal(outsidePrefixes('git log --grep="a>b"', p), null)
  assert.equal(outsidePrefixes('ls', []), 'ls')
})

test('substitutions finds outermost $(…) and backticks at any position, skipping single quotes', () => {
  assert.deepEqual(substitutions('git log "$(rm -rf ~; echo $(git log))"'), ['rm -rf ~; echo $(git log)'])
  assert.deepEqual(substitutions("a `b` '$(c)' $(d)"), ['b', 'd'])
})

test('full-suite guard sees past wrapper options that take a value (review finding)', () => {
  for (const cmd of ['env -u GOFLAGS go test ./...', 'nice -n 10 go test ./...', 'sudo -u ci go test ./...', 'env -S "go test ./..."', 'echo "$(go test ./...)"']) {
    assert.ok(blockedCommand(cmd, ['go test ./...'], 'example.com/app', null), cmd)
  }
  assert.equal(blockedCommand('nice -n 10 go test ./pkg/x/...', ['go test ./...'], 'example.com/app', null), null)
})

test('unsafeGitOption: abbreviated long options and config overrides (review finding)', () => {
  assert.equal(unsafeGitOption('git diff --outp=/tmp/x'), '--outp=/tmp/x')
  assert.equal(unsafeGitOption('git grep --open=sh pat'), '--open=sh')
  assert.equal(unsafeGitOption("git -c core.pager='sh -c id' log"), '-c')
  assert.equal(unsafeGitOption('git --config-env=core.pager=X log'), '--config-env=core.pager=X')
  assert.equal(unsafeGitOption('git --exec-path=/tmp log'), '--exec-path=/tmp')
  assert.equal(unsafeGitOption('git diff --ours'), null)
  assert.equal(unsafeGitOption('git -C sub log -1'), null)
  assert.equal(unsafeGitOption('git log -c'), null)
})

test('review round 2: single quotes inside double quotes do not hide a substitution', () => {
  const p = ['git log']
  assert.ok(outsidePrefixes(`git log --grep="it's" "--grep=$(touch /tmp/pwned)" --grep="'"`, p))
  assert.ok(outsidePrefixes(`git log --format="'$(touch /tmp/x)'"`, p))
  assert.equal(outsidePrefixes(`git log --grep="it's fine"`, p), null)
  assert.equal(outsidePrefixes(`git log --grep="a > b"`, p), null)
  assert.deepEqual(substitutions(`echo "it's $(id)"`), ['id'])
})

test('review round 2: wrappers and leading assignments only; = in arguments is fine', () => {
  const p = ['git log']
  for (const cmd of ['time -o /tmp/out git log', 'env time -o /tmp/x git log -1', 'sudo git log', 'exec git log', 'env -C /elsewhere git log', 'nohup git log']) {
    assert.match(outsidePrefixes(cmd, p), /wrapper/, cmd)
  }
  assert.equal(outsidePrefixes('git log --author="name=John"', p), null)
  assert.equal(outsidePrefixes('git log | GREP_COLORS=x grep a', p), 'an environment variable assignment')
})

test('review round 2: go vet options that run programs are unsafe', () => {
  assert.equal(unsafeOption('go vet -vettool=/tmp/x ./...'), 'go -vettool=/tmp/x')
  assert.equal(unsafeOption("go vet -toolexec 'sh -c id' ./pkg"), 'go -toolexec')
  assert.equal(unsafeOption('go vet -overlay=o.json ./pkg'), 'go -overlay=o.json')
  assert.equal(unsafeOption('git diff --outp=x'), 'git --outp=x')
  assert.equal(unsafeOption('go vet ./pkg/x/...'), null)
})

test('review round 2: flags named in a block pattern must be present', () => {
  const block = ['cargo test --workspace', 'make test-unit']
  assert.ok(blockedCommand('cargo test --workspace -q', block, null, null))
  assert.equal(blockedCommand('cargo test -p my_crate', block, null, null), null)
  assert.ok(blockedCommand('make -j4 test-unit', block, null, null))
  assert.equal(blockedCommand('make test-unit-selective', block, null, null), null)
})

test('review round 3: plain words only for read-only roles (ANSI-C quoting, globs, any $)', () => {
  const p = ['git log']
  assert.ok(outsidePrefixes("git log $'\\'' $(touch /tmp/pwned) $'\\''", p))
  assert.ok(outsidePrefixes("git log -1 $'--output=README.md'", p))
  assert.ok(outsidePrefixes('git log $HOME', p))
  assert.ok(outsidePrefixes('git log -- *.go', p))
  assert.ok(outsidePrefixes('git log || id', p))
  assert.ok(outsidePrefixes('git log\nid', p))
  assert.equal(outsidePrefixes('git log -- "*.go"', p), null)
  assert.equal(outsidePrefixes("git log --grep='$x'", p), null)
  assert.equal(outsidePrefixes('git log --author="it\'s me"', p), null)
})

test('review round 3: a cd inside a subshell does not scope a later root-level go test', () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-sub-'))
  fs.mkdirSync(path.join(proj, 'sub'))
  assert.ok(blockedCommand('(cd sub); go test ./...', ['go test ./...'], 'm', proj))
  assert.equal(blockedCommand('cd sub && go test ./...', ['go test ./...'], 'm', proj), null)
})

test('review round 3: an unreadable agent file falls back to the built-in read-only prefixes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-agents-'))
  fs.writeFileSync(path.join(dir, 'scout.md'), '---\nname: scout\ntools:\n  - Read\n  - Bash(git log:*)\n---\n')
  fs.writeFileSync(path.join(dir, 'reviewer.md'), 'no frontmatter')
  assert.deepEqual(agentBashPolicy(dir, 'scout'), { prefixes: ['git log'], source: 'frontmatter' })
  assert.deepEqual(agentBashPolicy(dir, 'reviewer').source, 'fallback')
  assert.deepEqual(agentBashPolicy(dir, 'architect').prefixes, READ_ONLY_DEFAULTS.architect)
  assert.equal(agentBashPolicy(dir, 'builder').prefixes, null)
})

test('review round 4: go test -C only scopes for a real subdirectory; stderr inside quotes is literal; filters not first', () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-c-'))
  fs.mkdirSync(path.join(proj, 'sub'))
  const block = ['go test ./...']
  assert.equal(blockedCommand('go test -C sub ./...', block, 'm', proj), null)
  assert.ok(blockedCommand(`go test -C ${proj} ./...`, block, 'm', proj))
  assert.ok(blockedCommand('go test -C sub/.. ./...', block, 'm', proj))
  assert.ok(blockedCommand('go test -C missing ./...', block, 'm', proj))
  const p = ['git log']
  assert.equal(outsidePrefixes('git log --grep="errors 2>&1"', p), null)
  assert.equal(outsidePrefixes('git log 2>&1 | head', p), null)
  for (const cmd of ['head ~/.ssh/id_rsa', 'grep -r token .', 'tail .env']) assert.equal(outsidePrefixes(cmd, p), cmd)
  assert.equal(outsidePrefixes('head x', []), 'head x')
})

test('a `$` pattern blocks a bare test run but not a narrowed one', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-guard-'))
  fs.mkdirSync(path.join(repo, 'api'))
  const blocked = (cmd, pattern, opts) => !!blockedCommand(cmd, [pattern], null, repo, opts)
  for (const cmd of ['npm test', 'npm test --silent', 'CI=1 npm test | tail -5', 'npm test --', 'npm test 2>&1 | tail -20', 'npm test > out.txt', 'npm test --reporter=dot']) assert.ok(blocked(cmd, 'npm test $'), cmd)
  for (const cmd of ['npm test -- cart.test.js', 'npm test --workspace=api', 'npm test -- --grep=total', 'npm run lint', 'cd api && npm test']) assert.ok(!blocked(cmd, 'npm test $'), cmd)
  assert.ok(!blocked('npm test', 'npm test $', { workdir: 'api' }))
  assert.ok(blocked('pytest -q', 'pytest $'))
  assert.ok(!blocked('pytest tests/test_a.py', 'pytest $'))
  assert.ok(blocked('pytest --maxfail=1', 'pytest $'))
  assert.ok(!blocked('pytest --lf', 'pytest $'))
  assert.ok(!blocked('pytest -k total', 'pytest $'))
  assert.ok(blocked('python -m pytest', 'python -m pytest $'))
  assert.ok(blocked('cargo test', 'cargo test $'))
  assert.ok(!blocked('cargo test -p one', 'cargo test $'))
})
