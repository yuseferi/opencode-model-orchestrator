// Pricing for any provider: price book precedence, models.dev lookup, and the reports that use them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { normaliseRates, priceBook, priceFor, costAt, modelName, PRICES } from '../../lib/core/pricing.mjs'
import { indexModelsDev, lookupModelsDev, fillFromModelsDev, loadModelsDev, modelsDevPath } from '../../lib/opencode/catalog.mjs'
import { writePriceBook, readPriceBook, logPath, pricesPath } from '../../lib/opencode/session.mjs'
import { statusReport } from '../../lib/opencode/commands.mjs'
import { routingSavings } from '../../lib/opencode/tui.mjs'
import { validateConfig, loadConfig } from '../../lib/opencode/config.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mo-price-'))
const R = (input, output, cache_read = input, cache_write = input) => ({ input, output, cache_read, cache_write })

// A slice of models.dev in its real shape.
const MODELS_DEV = {
  anthropic: { models: { 'claude-sonnet-5-5': { cost: { input: 2, output: 10, cache_read: 0.1, cache_write: 2.5 } } } },
  openai: { models: { 'gpt-6-luna': { cost: { input: 0.5, output: 4, cache_read: 0.05 } } } },
  deepseek: { models: { 'deepseek-v4.1-flash': { cost: { input: 0.2, output: 0.8 } } } },
  openrouter: { models: { 'anthropic/claude-sonnet-5-5': { cost: { input: 2.2, output: 11 } } } },
  ollama: { models: { 'qwen3-coder': { cost: { input: 0, output: 0 } } } },
}

test('normaliseRates accepts the config and the OpenCode catalog shapes and rejects bad input', () => {
  assert.deepEqual(normaliseRates({ input: 1, output: 2, cache_read: 0.1, cache_write: 1.25 }), R(1, 2, 0.1, 1.25))
  assert.deepEqual(normaliseRates({ input: 1, output: 2, cache: { read: 0.1, write: 1.25 } }), R(1, 2, 0.1, 1.25))
  assert.deepEqual(normaliseRates({ input: 1, output: 2 }), R(1, 2), 'missing cache rates fall back to input')
  assert.equal(normaliseRates({ input: 1 }), null)
  assert.equal(normaliseRates({ input: -1, output: 2 }), null)
  assert.equal(normaliseRates({ input: 'x', output: 2 }), null)
  assert.equal(normaliseRates(null), null)
})

test('priceBook takes catalog prices, skips $0 entries and lets overrides win (zeros included)', () => {
  const models = [
    { providerID: 'openai', id: 'gpt-6-luna', cost: { input: 0.5, output: 4, cache: { read: 0.05, write: 0 } } },
    { providerID: 'ollama', id: 'qwen3-coder', cost: { input: 0, output: 0, cache: { read: 0, write: 0 } } },
    { providerID: 'litellm', id: 'claude-sonnet-5-5' },
  ]
  const book = priceBook(models, { 'ollama/qwen3-coder': { input: 0, output: 0 }, 'openai/gpt-6-luna#high': { input: 1, output: 8 } })
  assert.deepEqual(book['openai/gpt-6-luna'], R(1, 8), 'override wins and its #variant is ignored')
  assert.deepEqual(book['ollama/qwen3-coder'], R(0, 0), 'an explicit override can declare a model free')
  assert.equal(book['litellm/claude-sonnet-5-5'], undefined, 'no cost in the catalog: left for models.dev')
  assert.deepEqual(priceBook([{ providerID: 'ollama', id: 'qwen3-coder', cost: { input: 0, output: 0 } }]), {}, '$0 in the catalog means unknown')
})

test('priceFor uses the book first, then the built-in Claude table', () => {
  const book = { 'openai/gpt-6-luna': R(0.5, 4) }
  assert.deepEqual(priceFor('openai/gpt-6-luna#low', book), R(0.5, 4))
  assert.deepEqual(priceFor('litellm/global.anthropic.claude-sonnet-5-5', book), PRICES.sonnet)
  assert.deepEqual(priceFor('anthropic/claude-opus-5-5', { 'anthropic/claude-opus-5-5': R(9, 9) }), R(9, 9), 'the book beats the table')
  assert.equal(priceFor('deepseek/deepseek-v4.1-flash', book), null)
  assert.equal(costAt(R(1, 2, 0.5, 1), { input: 1e6, output: 1e6, cache_read: 1e6, cache_write: 1e6 }), 4.5)
  assert.equal(costAt(null, { input: 1 }), null)
})

test('modelName names Claude models by family and others by their id', () => {
  assert.equal(modelName('amazon-bedrock/global.anthropic.claude-opus-5-5'), 'opus')
  assert.equal(modelName('openai/gpt-6-luna#high'), 'gpt-6-luna')
  assert.equal(modelName(''), 'unknown')
})

test('lookupModelsDev matches exact refs, proxy refs, bare ids and gateway spellings', () => {
  const index = indexModelsDev(MODELS_DEV)
  assert.equal(index.has('ollama/qwen3-coder'), false, 'zero prices are not indexed')
  assert.deepEqual(lookupModelsDev('openrouter/anthropic/claude-sonnet-5-5', index), R(2.2, 11), 'exact provider/model wins')
  assert.deepEqual(lookupModelsDev('litellm/anthropic/claude-sonnet-5-5', index), R(2, 10, 0.1, 2.5), 'vendor-qualified id in a proxy')
  assert.deepEqual(lookupModelsDev('litellm/claude-sonnet-5-5', index), R(2, 10, 0.1, 2.5), 'bare id under a first-party vendor')
  assert.deepEqual(lookupModelsDev('litellm/global.anthropic.claude-sonnet-5-5', index), R(2, 10, 0.1, 2.5), 'Bedrock-style prefix')
  assert.deepEqual(lookupModelsDev('my-gw/gpt-6-luna#high', index), R(0.5, 4, 0.05, 0.5), 'variant ignored')
  assert.deepEqual(lookupModelsDev('claude-code/claude-sonnet-5-5[1m]', index), R(2, 10, 0.1, 2.5), 'context suffix ignored')
  assert.equal(lookupModelsDev('litellm/some-private-model', index), null)
  assert.equal(lookupModelsDev('openai/gpt-6-luna', new Map()), null)
})

test('fillFromModelsDev adds missing prices only and loadModelsDev reads OpenCode\'s cache file', () => {
  const index = indexModelsDev(MODELS_DEV)
  const book = { 'litellm/claude-sonnet-5-5': R(7, 7) }
  fillFromModelsDev(book, ['litellm/claude-sonnet-5-5', 'opencode-go/deepseek-v4.1-flash', 'litellm/unknown-x'], index)
  assert.deepEqual(book['litellm/claude-sonnet-5-5'], R(7, 7), 'existing (override or catalog) price is kept')
  assert.deepEqual(book['opencode-go/deepseek-v4.1-flash'], R(0.2, 0.8))
  assert.equal(book['litellm/unknown-x'], undefined)

  const cache = tmp()
  assert.equal(modelsDevPath({ XDG_CACHE_HOME: cache }), path.join(cache, 'opencode', 'models.json'))
  const file = modelsDevPath({ XDG_CACHE_HOME: cache })
  assert.equal(loadModelsDev(file).size, 0, 'no cache file: empty index, no error')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(MODELS_DEV))
  assert.deepEqual(loadModelsDev(file).get('openai/gpt-6-luna'), R(0.5, 4, 0.05, 0.5))
})

test('the price book round-trips through prices.json and bad entries are dropped on read', () => {
  const dir = tmp()
  assert.deepEqual(readPriceBook(dir), {})
  writePriceBook(dir, { 'openai/gpt-6-luna': R(0.5, 4) })
  assert.deepEqual(readPriceBook(dir), { 'openai/gpt-6-luna': R(0.5, 4) })
  assert.equal(fs.readFileSync(path.join(path.dirname(pricesPath(dir)), '.gitignore'), 'utf8'), '*\n')
  fs.writeFileSync(pricesPath(dir), JSON.stringify({ models: { good: { input: 1, output: 2 }, bad: { input: 'x' } } }))
  assert.deepEqual(readPriceBook(dir), { good: R(1, 2) })
})

test('status estimates savings for non-Claude models from the rates recorded on the event', () => {
  const dir = tmp()
  const file = logPath(dir)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const now = new Date().toISOString()
  fs.writeFileSync(file, JSON.stringify({
    ts: now, event: 'subagent_stop', session_id: 's1', agent_type: 'model-orchestrator:scout', agent_id: 'c1',
    session_model: 'openai/gpt-6.1-sol',
    models: { 'deepseek/deepseek-v4.1-flash': { input: 1e6, output: 1e6, cache_read: 0, cache_write: 0 } },
    rates: { 'deepseek/deepseek-v4.1-flash': R(0.2, 0.8) },
    session_rates: R(2, 8),
  }) + '\n')
  const text = statusReport(dir, '--days 1')
  assert.match(text, /routed\s+\$1\.00\s+\(deepseek-v4\.1-flash \$1\.00\)/)
  assert.match(text, /all on gpt-6\.1-sol\s+\$10\.00/)
  assert.match(text, /saved on subagents\s+\$9\.00\s+\(90% cheaper\)/)
})

test('routingSavings prices any provider with the price book', () => {
  const agents = [{ role: 'scout', modelRef: 'deepseek/deepseek-v4.1-flash', modelID: 'deepseek-v4.1-flash', tokens: { input: 1e6, output: 1e6 } }]
  const book = { 'deepseek/deepseek-v4.1-flash': R(0.2, 0.8), 'openai/gpt-6.1-sol': R(2, 8) }
  assert.deepEqual(routingSavings(agents, { providerID: 'openai', id: 'gpt-6.1-sol' }, book), { routed: 1, baseline: 10, saved: 9 })
  assert.equal(routingSavings(agents, { providerID: 'openai', id: 'gpt-6.1-sol' }), null, 'without a book only Claude is priced')
})

test('validateConfig checks the prices key', () => {
  const { cfg } = loadConfig(tmp())
  assert.deepEqual(validateConfig({ ...cfg, prices: { 'ollama/qwen3-coder': { input: 0, output: 0 } } }), [])
  assert.match(validateConfig({ ...cfg, prices: [] }).join('\n'), /prices: must be an object/)
  assert.match(validateConfig({ ...cfg, prices: { 'no-slash': { input: 1, output: 1 } } }).join('\n'), /is not a provider\/model id/)
  assert.match(validateConfig({ ...cfg, prices: { 'a/b': { input: 1 } } }).join('\n'), /prices\.a\/b: needs non-negative numbers/)
})

test('a [1m] context suffix still hits a prices override and the book never returns prototype members', () => {
  const book = priceBook([{ providerID: 'claude-code', id: 'claude-opus-5-5[1m]', cost: { input: 3, output: 15 } }],
    { 'claude-code/claude-sonnet-5-5': { input: 1, output: 5 } })
  assert.deepEqual(priceFor('claude-code/claude-sonnet-5-5[1m]', book), R(1, 5))
  assert.deepEqual(priceFor('claude-code/claude-opus-5-5', book), R(3, 15), 'catalog keys are stored without the suffix')
  assert.equal(priceFor('constructor', {}), null)
  assert.equal(priceFor('toString', book), null)
})

test('local providers are never priced from models.dev by a name coincidence', () => {
  const index = indexModelsDev({ ...MODELS_DEV, mistral: { models: { 'mistral-small': { cost: { input: 0.1, output: 0.3 } } } } })
  assert.equal(lookupModelsDev('ollama/mistral-small', index), null)
  assert.equal(lookupModelsDev('lmstudio/claude-sonnet-5-5', index), null)
  assert.deepEqual(lookupModelsDev('litellm/mistral-small', index), R(0.1, 0.3), 'a remote proxy still matches')
})

test('validateConfig rejects prices: null and accepts a #variant key', () => {
  const { cfg } = loadConfig(tmp())
  assert.match(validateConfig({ ...cfg, prices: null }).join('\n'), /prices: must be an object/)
  assert.deepEqual(validateConfig({ ...cfg, prices: { 'openai/gpt-6-luna#high': { input: 1, output: 8 } } }), [])
})
