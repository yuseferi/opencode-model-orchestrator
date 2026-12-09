// Run one OpenCode benchmark trial. See benchmarks/README.md for the comparison protocol.
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { parseArgs } from 'node:util'

const tasks = {
  search: {
    files: {
      'src/routes.mjs': "import { charge } from './billing.mjs'\nexport const routes = { '/checkout': charge }\n",
      'src/billing.mjs': "export const charge = items => items.reduce((sum, item) => sum + item.price, 0)\n",
      'src/legacy.mjs': 'export const charge = () => { throw new Error("retired") }\n',
    },
    prompt: 'Use a read-only subagent to find which module and export implement the /checkout route. Verify its answer, then write answer.json with fields file (relative path) and symbol (export name). Leave src unchanged.',
    check: `const answer = JSON.parse(readFileSync('answer.json', 'utf8'))
assert.deepEqual(answer, { file: 'src/billing.mjs', symbol: 'charge' })`,
  },
  fix: {
    files: { 'src/cart.mjs': 'export const total = items => items.reduce((sum, item) => sum + item.price, 0)\n' },
    prompt: 'Fix total in src/cart.mjs so it multiplies price by quantity. An omitted quantity means one; zero means zero. Keep the same export and preserve empty-cart behavior.',
    check: `const { total } = await import('./src/cart.mjs')
assert.equal(total([]), 0)
assert.equal(total([{ price: 7, quantity: 3 }, { price: 9 }, { price: 4, quantity: 0 }]), 30)`,
  },
  change: {
    files: {
      'src/cart.mjs': 'export const total = items => items.reduce((sum, item) => sum + item.price, 0)\n',
      'src/checkout.mjs': "import { total } from './cart.mjs'\nexport const checkout = items => ({ total: total(items) })\n",
    },
    prompt: 'Add volume discount support to checkout. Keep the current total export in src/cart.mjs, add and export discount(subtotal) there, and have checkout return { subtotal, discount, total }. Discount is 10% rounded down to the nearest cent for subtotal >= 10000 cents and zero otherwise. Prices are integer cents.',
    check: `const { total, discount } = await import('./src/cart.mjs')
const { checkout } = await import('./src/checkout.mjs')
assert.equal(total([{ price: 5 }, { price: 7 }]), 12)
assert.equal(discount(9999), 0)
assert.equal(discount(10000), 1000)
assert.deepEqual(checkout([{ price: 10009 }]), { subtotal: 10009, discount: 1000, total: 9009 })
assert.deepEqual(checkout([]), { subtotal: 0, discount: 0, total: 0 })`,
  },
}

const { values: options } = parseArgs({ options: {
  task: { type: 'string' }, model: { type: 'string' }, agent: { type: 'string' },
  config: { type: 'string' }, label: { type: 'string' }, prepare: { type: 'boolean' },
} })
const task = tasks[options.task]
if (!Object.hasOwn(tasks, options.task) || (!options.prepare && !options.model)) {
  console.error('Usage: node scripts/benchmark.mjs --task search|fix|change --model provider/model [--config /path/to/xdg-config-home] [--agent name] [--label name]')
  process.exit(2)
}

const dir = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'mo-benchmark-'))
const workspace = path.join(dir, 'workspace')
mkdirSync(path.join(workspace, 'src'), { recursive: true })
for (const [name, text] of Object.entries(task.files)) writeFileSync(path.join(workspace, name), text)
const config = options.config ? path.resolve(options.config) : path.join(dir, 'config')
if (!options.config) mkdirSync(config)
if (options.prepare) {
  console.log(JSON.stringify({ workspace, prompt: task.prompt }))
} else {
  await run()
}

async function run() {
  const password = randomBytes(24).toString('hex')
  const env = {
    ...process.env, XDG_CONFIG_HOME: config, OPENCODE_DB: ':memory:',
    OPENCODE_SERVER_USERNAME: 'opencode', OPENCODE_SERVER_PASSWORD: password,
  }
  // Prevent an ambient override from changing the selected profile.
  for (const key of ['OPENCODE_CONFIG', 'OPENCODE_CONFIG_DIR', 'OPENCODE_CONFIG_CONTENT']) delete env[key]
  const server = spawn('opencode', ['serve', '--hostname', '127.0.0.1', '--port', '0'], {
    cwd: workspace, env, stdio: ['ignore', 'pipe', 'inherit'],
  })
  const closed = once(server, 'close')
  // The startup promise handles spawn errors before the close event exists.
  closed.catch(() => {})
  try {
    const url = await serverURL(server)
    const start = performance.now()
    const result = await runTask(url, env)
    const seconds = (performance.now() - start) / 1000
    const auth = { Authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}` }
    const active = await getJSON(`${url}/api/session/active`, auth)
    const sessions = await readSessions(url, auth)
    const totals = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, hostCostUSD: 0 }
    const pending = Object.keys(active.data).length > 0
    const complete = result === 0 && !pending && sessions.length > 0 &&
      sessions.every(s => s.tokens && Number.isFinite(s.cost))
    if (complete) {
      for (const { tokens, cost } of sessions) {
        totals.input += tokens.input
        totals.output += tokens.output
        totals.reasoning += tokens.reasoning
        totals.cacheRead += tokens.cache.read
        totals.cacheWrite += tokens.cache.write
        totals.hostCostUSD += cost
      }
    }
    console.log(JSON.stringify({
      task: options.task, label: options.label ?? 'plain', model: options.model, agent: options.agent ?? null,
      seconds, exitCode: result, pending,
      passed: result === 0 && !pending && (options.task !== 'search' || sessions.some(s => s.parentID)) && score(),
      sessions: sessions.map(s => ({ id: s.id, parentID: s.parentID, agent: s.agent, model: s.model, tokens: s.tokens, cost: s.cost })),
      totals: complete ? totals : null, workspace,
    }))
    if (result !== 0) process.exitCode = 1
  } finally {
    server.kill()
    await closed.catch(() => {})
  }
}

async function serverURL(server) {
  const lines = createInterface({ input: server.stdout })
  const timeout = setTimeout(() => server.kill(), 15_000)
  try {
    for await (const line of lines) {
      const url = line.match(/server listening on (http:\/\/127\.0\.0\.1:\d+)/)?.[1]
      if (url) { server.stdout.resume(); return url }
    }
    throw new Error('OpenCode server did not start')
  } finally {
    clearTimeout(timeout)
    lines.close()
  }
}

async function runTask(url, env) {
  const args = ['run', '--server', url, '--model', options.model, '--format', 'json']
  if (options.agent) args.push('--agent', options.agent)
  args.push(`${task.prompt}\nWork only inside this fixture. Use built-in tools; do not use the network. Delegate investigation or implementation when appropriate. Finish after checking your answer.`)
  const child = spawn('opencode', args, { cwd: workspace, env, stdio: ['ignore', 'pipe', 'inherit'] })
  const lines = createInterface({ input: child.stdout })
  let failed = false
  lines.on('line', line => {
    try {
      const event = JSON.parse(line)
      if (event.type === 'error') {
        failed = true
        console.error(`OpenCode error: ${event.error?.name ?? event.error?.data?.message ?? event.error?.message ?? event.message ?? event.error?._tag ?? 'unknown error'}`)
      }
    } catch { /* non-event output */ }
  })
  const timeout = setTimeout(() => child.kill(), 180_000)
  try {
    const [code] = await once(child, 'close')
    return failed ? 1 : (code ?? 1)
  } finally {
    clearTimeout(timeout)
    lines.close()
  }
}

async function getJSON(url, headers) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`OpenCode session API returned HTTP ${response.status}`)
  return response.json()
}

async function readSessions(url, headers) {
  const sessions = []
  let cursor
  do {
    const query = new URLSearchParams(cursor ? { cursor } : {})
    const page = await getJSON(`${url}/api/session?${query}`, headers)
    sessions.push(...page.data)
    cursor = page.cursor?.next
  } while (cursor)
  return sessions
}

function score() {
  if (options.task === 'search' && Object.entries(task.files).some(([name, text]) => {
    try { return readFileSync(path.join(workspace, name), 'utf8') !== text } catch { return true }
  })) return false
  const source = `import assert from 'node:assert/strict'\nimport { readFileSync } from 'node:fs'\n${task.check}`
  return spawnSync(process.execPath, ['--input-type=module', '-e', source], { cwd: workspace, timeout: 5_000, stdio: 'ignore' }).status === 0
}
