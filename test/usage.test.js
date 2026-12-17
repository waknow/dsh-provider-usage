/**
 * Pure normalization tests: the wire payloads below are the real shapes the
 * upstream surfaces answered on 2026-11-23, so a change in either protocol
 * shows up here before it reaches the ring.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { normalizeOpencodeActivity, normalizeOpencodeStatus, normalizeOpencodeUsage } from '../host/opencode.js'
import { normalizeOpenDesignPreflight, normalizeOpenDesignWorkspaceCurrent } from '../host/opendesign.js'
import {
  attachUsageStats, buildOverview, costPerMillion, normalizeOllamaUsage, periodTokens, primaryWindowOf,
  selectDefault,
} from '../host/usage.js'
import {
  clearOpenDesignControlKey, controlKeyFromAmrConfig, describeOpenDesignControlKey, normalizeOpenDesignControlKey,
  providerKindOf, resolveOpenDesignControlKey, setOpenDesignControlKey,
} from '../host/providers.js'

/** The opencode.ai/zen/go/v1/usage payload observed on 2026-11-23. */
const OPENCODE_PAYLOAD = {
  usage: {
    rolling: { status: 'ok', percent: 0, resetsAt: '2026-11-23T14:30:34.498Z' },
    weekly: { status: 'ok', percent: 0, resetsAt: '2026-11-30T00:00:00.000Z' },
    monthly: { status: 'ok', percent: 39, resetsAt: '2026-12-02T01:59:58.000Z' },
  },
}

/** The opencode.ai/console/api/go/status payload observed on 2026-11-23. */
const OPENCODE_STATUS = {
  access: {
    startsAt: '2026-11-02T01:59:58.000Z',
    endsAt: '2026-12-02T01:59:58.000Z',
    cancelAtPeriodEnd: false,
    meters: {
      fiveHour: { startsAt: null, resetsAt: null, limitMicroCents: '1200000000', usedMicroCents: '0' },
      week: {
        startsAt: '2026-11-23T00:00:00.000Z',
        resetsAt: '2026-11-30T00:00:00.000Z',
        limitMicroCents: '3000000000',
        usedMicroCents: '0',
      },
      month: {
        resetsAt: '2026-12-02T01:59:58.000Z',
        limitMicroCents: '6000000000',
        usedMicroCents: '2364608950',
      },
    },
  },
}

/** The opencode.ai/console/api/activity/go payload observed on 2026-11-24 (trimmed to three days). */
const OPENCODE_ACTIVITY = {
  startsAt: '2026-11-02T01:59:58.000Z',
  daily: [
    { date: '2026-11-02', totalCostMicroCents: '613285586', totalTokens: '413040067', totalRequests: '2931' },
    { date: '2026-11-03', totalCostMicroCents: '1701306511', totalTokens: '1403329375', totalRequests: '5210' },
    { date: '2026-11-04', totalCostMicroCents: '0', totalTokens: '0', totalRequests: '0' },
  ],
  models: [
    { provider: 'opencode-go', model: 'deepseek-v4.1-flash', totalRequests: '14366' },
  ],
}

/** The ollama.com/api/balance payload observed on 2026-11-23. */
const OLLAMA_BALANCE = {
  included: {
    balance_usd: 58.64612,
    allowance_usd: 60,
    period: { from: '2026-11-19T06:59:37Z', until: '2026-12-19T06:59:37Z' },
  },
  purchased: { balance_usd: 0 },
}

/** A trimmed ollama.com/api/usage?range=30d payload: three daily buckets. */
const OLLAMA_USAGE = {
  range: '30d',
  granularity: 'day',
  totals: { request_count: 10, usage_usd: 1, input_tokens: 100, cached_input_tokens: 50, output_tokens: 10 },
  buckets: [
    { from: '2026-11-17T00:00:00Z', until: '2026-11-18T00:00:00Z', request_count: 9, usage_usd: 9, input_tokens: 900, cached_input_tokens: 900, output_tokens: 90 },
    { from: '2026-11-20T00:00:00Z', until: '2026-11-21T00:00:00Z', request_count: 5, usage_usd: 0.5, input_tokens: 500, cached_input_tokens: 400, output_tokens: 50 },
    { from: '2026-11-22T00:00:00Z', until: '2026-11-23T00:00:00Z', request_count: 3, usage_usd: 0.25, input_tokens: 300, cached_input_tokens: 250, output_tokens: 30 },
  ],
}

const NOW = Date.parse('2026-11-23T09:30:00.000Z')

/**
 * A synthetic Open Design `billing/preflight` payload in its nested
 * `codingPlan` shape: the weekly window arrives before the 5-hour one, so the
 * normalizer must identify windows by duration rather than response order.
 */
const OPENDESIGN_PREFLIGHT = {
  balanceUsd: '12.5',
  codingPlan: {
    eligible: true,
    workspaceId: 'ws_abc123',
    workspaceMemberId: 'member_1',
    membershipTier: 'go',
    windows: [
      {
        policyId: 'weekly',
        durationSeconds: 604_800,
        usedCredits: '9000',
        remainingCredits: '141000',
        limitCredits: '150000',
        resetsAt: '2026-11-30T00:00:00.000Z',
      },
      {
        policyId: 'five-hour',
        durationSeconds: 18_000,
        usedCredits: '16251',
        remainingCredits: '33749',
        limitCredits: '50000',
        resetsAt: '2026-11-23T14:00:00.000Z',
      },
    ],
  },
}

test('classifies provider endpoints by host', () => {
  assert.equal(providerKindOf('https://opencode.ai/zen/go/v1'), 'opencode')
  assert.equal(providerKindOf('https://ollama.com/v1'), 'ollama')
  assert.equal(providerKindOf('https://amr-link.open-design.ai/v1'), 'opendesign')
  assert.equal(providerKindOf('https://api.deepseek.com/anthropic'), undefined)
  assert.equal(providerKindOf('not a url'), undefined)
})

test('normalizes the Open Design preflight windows by duration', () => {
  const normalized = normalizeOpenDesignPreflight(OPENDESIGN_PREFLIGHT, 'ws_abc123', NOW)
  assert.ok(normalized !== undefined)
  assert.deepEqual(normalized.windows.map(window => window.id), ['rolling', 'weekly'])
  const rolling = normalized.windows[0]
  assert.equal(rolling.percent, 32.5)
  assert.equal(rolling.resetsAt, '2026-11-23T14:00:00.000Z')
  assert.equal(rolling.startedAt, '2026-11-23T09:00:00.000Z')
  assert.equal(rolling.source, 'console')
  assert.ok(rolling.projection !== undefined && rolling.projection.percent > 100)
  const weekly = normalized.windows[1]
  assert.equal(weekly.percent, 6)
  assert.equal(weekly.resetsAt, '2026-11-30T00:00:00.000Z')
  assert.equal(weekly.startedAt, '2026-11-23T00:00:00.000Z')
})

test('rejects mismatched or malformed Open Design quota responses', () => {
  assert.equal(normalizeOpenDesignPreflight(OPENDESIGN_PREFLIGHT, 'ws_other'), undefined)
  assert.equal(normalizeOpenDesignPreflight({ codingPlan: { eligible: true, windows: [] } }, 'ws_abc123'), undefined)
  assert.deepEqual(
    normalizeOpenDesignPreflight({ codingPlan: { eligible: false, workspaceId: 'ws_abc123', windows: [] } }, 'ws_abc123'),
    { windows: [] },
  )
  const badWindow = {
    codingPlan: {
      eligible: true,
      windows: [{ durationSeconds: 18_000, usedCredits: '1', limitCredits: '0', resetsAt: '2026-11-23T14:00:00.000Z' }],
    },
  }
  assert.equal(normalizeOpenDesignPreflight(badWindow, 'ws_abc123'), undefined)
  assert.equal(normalizeOpenDesignWorkspaceCurrent({ activeWorkspaceId: 'ws_abc123' }), 'ws_abc123')
  assert.equal(normalizeOpenDesignWorkspaceCurrent({ workspaceId: 'bad id!' }), undefined)
})

test('reads Open Design control keys without accepting inference keys', () => {
  assert.equal(normalizeOpenDesignControlKey('Bearer vela_ctrl_abc'), 'vela_ctrl_abc')
  assert.equal(normalizeOpenDesignControlKey('sk-amr-inference'), undefined)
  assert.equal(normalizeOpenDesignControlKey(''), undefined)
  assert.equal(controlKeyFromAmrConfig({ profiles: { prod: { controlKey: 'vela_ctrl_local' } } }), 'vela_ctrl_local')
  assert.equal(controlKeyFromAmrConfig({ profiles: { prod: { runtimeKey: 'sk-amr-x' } } }), undefined)
})

test('resolves Open Design control keys from the credential store before the local CLI sign-in', async () => {
  const names = ['AMR_HOME', 'OPENDESIGN_CONTROL_KEY', 'VELA_CONTROL_KEY']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  for (const name of names.slice(1)) delete process.env[name]
  const directory = mkdtempSync(join(tmpdir(), 'dsh-provider-usage-od-'))
  writeFileSync(join(directory, 'config.json'), JSON.stringify({ profiles: { prod: { controlKey: 'vela_ctrl_file' } } }))
  process.env.AMR_HOME = directory
  const credentialsCtx = {
    get: name => name === 'credentials'
      ? { resolve: async ref => ({ value: ref === 'OPENDESIGN_CONTROL_KEY' ? 'vela_ctrl_cred' : 'sk-amr-nope' }) }
      : undefined,
  }
  try {
    assert.equal(await resolveOpenDesignControlKey(credentialsCtx), 'vela_ctrl_cred')
    const inferenceOnly = { get: name => name === 'credentials' ? { resolve: async () => ({ value: 'sk-amr-nope' }) } : undefined }
    assert.equal(await resolveOpenDesignControlKey(inferenceOnly), 'vela_ctrl_file')
    process.env.OPENDESIGN_CONTROL_KEY = 'vela_ctrl_env'
    assert.equal(await resolveOpenDesignControlKey({ get: () => undefined }), 'vela_ctrl_env')
  } finally {
    rmSync(directory, { recursive: true, force: true })
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name]
      else process.env[name] = previous[name]
    }
  }
})

test('stores, describes, and clears the Open Design Control Key in the credential store', async () => {
  const store = new Map()
  const credentials = {
    resolve: async ref => store.has(ref) ? { value: store.get(ref), source: 'file' } : undefined,
    set: async (ref, value) => { store.set(ref, value) },
    unset: async ref => { store.delete(ref) },
  }
  const ctx = { get: name => name === 'credentials' ? credentials : undefined }
  assert.deepEqual(await describeOpenDesignControlKey(ctx), { configured: false, source: 'none', writable: true })
  const rejected = await setOpenDesignControlKey(ctx, 'sk-amr-inference-key')
  assert.deepEqual(rejected, { ok: false, reason: 'invalid-key' })
  assert.equal(store.size, 0)

  const saved = await setOpenDesignControlKey(ctx, 'Bearer vela_ctrl_saved')
  assert.equal(saved.ok, true)
  assert.deepEqual(saved.status, { configured: true, source: 'stored', writable: true })
  assert.equal(store.get('OPENDESIGN_CONTROL_KEY'), 'vela_ctrl_saved')
  assert.equal(await resolveOpenDesignControlKey(ctx), 'vela_ctrl_saved')
  assert.deepEqual(await describeOpenDesignControlKey(ctx), { configured: true, source: 'stored', writable: true })

  const cleared = await clearOpenDesignControlKey(ctx)
  assert.equal(cleared.ok, true)
  assert.deepEqual(cleared.status, { configured: false, source: 'none', writable: true })
  assert.equal(store.has('OPENDESIGN_CONTROL_KEY'), false)
})

test('normalizes the live OpenCode Go payload into three windows', () => {
  const windows = normalizeOpencodeUsage(OPENCODE_PAYLOAD, NOW)
  assert.deepEqual(windows.map(window => window.id), ['rolling', 'weekly', 'monthly'])
  const monthly = windows[2]
  assert.equal(monthly.percent, 39)
  assert.equal(monthly.limitUSD, 60)
  assert.equal(monthly.usedUSD, 23.4)
  assert.equal(monthly.resetsAt, '2026-12-02T01:59:58.000Z')
  assert.ok(monthly.projection !== undefined && monthly.projection.percent > 39 && monthly.projection.percent < 60)
  assert.equal(windows[0].projection, undefined)
})

test('reads exact money and the subscription period from the Console meter', () => {
  const normalized = normalizeOpencodeStatus(OPENCODE_STATUS, OPENCODE_PAYLOAD, NOW)
  assert.ok(normalized !== undefined)
  assert.equal(normalized.windows.length, 3)
  const monthly = normalized.windows[2]
  assert.equal(monthly.percent, 39.41)
  assert.equal(monthly.limitUSD, 60)
  assert.equal(monthly.usedUSD, 23.64609)
  assert.equal(monthly.source, 'console')
  assert.equal(monthly.resetsAt, '2026-12-02T01:59:58.000Z')
  // The subscription start (2026-11-02) drives the projection, not a 30-day guess.
  assert.ok(monthly.projection !== undefined && monthly.projection.percent > 54 && monthly.projection.percent < 57)
  assert.equal(normalized.subscription.startsAt, '2026-11-02T01:59:58.000Z')
  assert.equal(normalized.subscription.endsAt, '2026-12-02T01:59:58.000Z')
  assert.equal(normalized.subscription.cancelAtPeriodEnd, false)
  // An idle five-hour meter still carries its limit, so the window stays visible.
  assert.equal(normalized.windows[0].percent, 0)
  assert.equal(normalized.windows[0].limitUSD, 12)
})

test('the Console meter wins over the public percentages', () => {
  const normalized = normalizeOpencodeStatus(OPENCODE_STATUS, { usage: { monthly: { percent: 12 } } }, NOW)
  assert.equal(normalized.windows[2].percent, 39.41)
})

test('accepts the early rollingUsage/weeklyUsage shape and resetInSec', () => {
  const windows = normalizeOpencodeUsage({
    rollingUsage: { usagePercent: 12, resetInSec: 3600 },
    weeklyUsage: { usagePercent: 4, resetInSec: 86_400 },
  }, NOW)
  assert.equal(windows.length, 2)
  assert.equal(windows[0].percent, 12)
  assert.equal(windows[0].resetsAt, new Date(NOW + 3_600_000).toISOString())
  assert.equal(windows[1].percent, 4)
})

test('sums the Console activity series into the subscription token total', () => {
  const activity = normalizeOpencodeActivity(OPENCODE_ACTIVITY)
  assert.ok(activity !== undefined)
  assert.deepEqual(activity.tokens, { total: 1_816_369_442, requests: 8_141, source: 'activity' })
  // List price, not the allowance-discounted meter amount.
  assert.equal(activity.listUSD, 23.1459)
  assert.equal(normalizeOpencodeActivity({ daily: [] }), undefined)
  assert.equal(normalizeOpencodeActivity(undefined), undefined)
})

test('normalizes the Ollama Cloud balance into one allowance window', () => {
  const normalized = normalizeOllamaUsage(OLLAMA_BALANCE, OLLAMA_USAGE, NOW)
  assert.equal(normalized.windows.length, 1)
  const window = normalized.windows[0]
  assert.equal(window.id, 'allowance')
  assert.equal(window.limitUSD, 60)
  assert.equal(window.usedUSD, 1.35388)
  assert.equal(window.percent, 2.26)
  assert.equal(window.resetsAt, '2026-12-19T06:59:37.000Z')
  assert.deepEqual(normalized.period, { from: '2026-11-19T06:59:37.000Z', until: '2026-12-19T06:59:37.000Z' })
  assert.deepEqual(normalized.tokens, { input: 800, cachedInput: 650, output: 80, requests: 8, usd: 0.75 })
  assert.ok(window.projection !== undefined && window.projection.percent > window.percent)
})

test('falls back to the usage totals when no bucket lands in the period', () => {
  const tokens = periodTokens(OLLAMA_USAGE, Date.parse('2026-12-01T00:00:00Z'))
  assert.deepEqual(tokens, { input: 100, cachedInput: 50, output: 10, requests: 10, usd: 1 })
})

test('prices a million tokens from the window spend', () => {
  assert.equal(costPerMillion(23.64609, 1_524_356_568), 0.0155)
  assert.equal(costPerMillion(1.80004, 188_043_248), 0.0096)
  assert.equal(costPerMillion(undefined, 100), undefined)
  assert.equal(costPerMillion(1, 0), undefined)
})

test('prices provider-published token totals from the window spend', () => {
  const ollama = {
    id: 'ollama-cloud',
    name: 'Ollama Cloud',
    status: 'ok',
    primary: { windowId: 'allowance', percent: 3 },
    windows: normalizeOllamaUsage(OLLAMA_BALANCE, OLLAMA_USAGE, NOW).windows,
    tokens: { input: 1000, cachedInput: 900, output: 100, requests: 2, usd: 0.5 },
  }
  const reported = attachUsageStats(ollama)
  assert.equal(reported.tokens.source, 'provider')
  assert.equal(reported.tokens.total, 1100)
  assert.equal(reported.costPerMillion, 1230.8)

  // OpenCode Go publishes a total without an input/output split; the rate is
  // priced against the Console meter's spend, never against local DSH usage.
  const opencode = {
    id: 'opencode-go',
    name: 'OpenCode Go',
    status: 'ok',
    primary: { windowId: 'monthly', percent: 39.41 },
    windows: normalizeOpencodeStatus(OPENCODE_STATUS, OPENCODE_PAYLOAD, NOW).windows,
    tokens: normalizeOpencodeActivity(OPENCODE_ACTIVITY).tokens,
  }
  const metered = attachUsageStats(opencode)
  assert.equal(metered.tokens.source, 'activity')
  assert.equal(metered.tokens.total, 1_816_369_442)
  assert.equal(metered.tokens.requests, 8_141)
  assert.equal(metered.tokens.input, undefined)
  assert.equal(metered.costPerMillion, 0.013)

  // A provider publishing neither surface still reports no statistics.
  const bare = attachUsageStats({ id: 'x', status: 'ok', windows: [], primary: undefined })
  assert.equal(bare.tokens, undefined)
  assert.equal(bare.costPerMillion, undefined)
})

test('names each provider primary window and aggregates the overview', () => {
  const opencode = {
    id: 'opencode-go',
    name: 'OpenCode Go',
    status: 'ok',
    windows: normalizeOpencodeStatus(OPENCODE_STATUS, OPENCODE_PAYLOAD, NOW).windows,
  }
  const ollama = {
    id: 'ollama-cloud',
    name: 'Ollama Cloud',
    status: 'ok',
    windows: normalizeOllamaUsage(OLLAMA_BALANCE, OLLAMA_USAGE, NOW).windows,
  }
  opencode.primary = primaryWindowOf(opencode)
  ollama.primary = primaryWindowOf(ollama)
  assert.deepEqual(opencode.primary, { windowId: 'monthly', percent: 39.41 })
  assert.deepEqual(ollama.primary, { windowId: 'allowance', percent: 2.26 })

  const overview = buildOverview([opencode, ollama])
  assert.equal(overview.providers, 2)
  assert.equal(overview.windows, 4)
  assert.equal(overview.limitUSD, 120)
  assert.equal(overview.usedUSD, 25)
  assert.equal(overview.percent, 20.8)
  assert.deepEqual(overview.parts.map(part => part.providerId), ['opencode-go', 'ollama-cloud'])

  assert.deepEqual(selectDefault([opencode, ollama]), { providerId: 'opencode-go', windowId: 'monthly', percent: 39.41 })
  assert.equal(selectDefault([{ id: 'x', status: 'error', windows: [] }]), undefined)
  assert.equal(selectDefault([]), undefined)
})

test('a percent-only Open Design window joins the overview without a dollar total', () => {
  const openDesign = {
    id: 'opendesign',
    name: 'Open Design',
    kind: 'opendesign',
    status: 'ok',
    windows: normalizeOpenDesignPreflight(OPENDESIGN_PREFLIGHT, 'ws_abc123', NOW).windows,
  }
  openDesign.primary = primaryWindowOf(openDesign)
  assert.deepEqual(openDesign.primary, { windowId: 'rolling', percent: 32.5 })
  const overview = buildOverview([openDesign])
  assert.equal(overview.providers, 1)
  assert.equal(overview.windows, 2)
  assert.equal(overview.limitUSD, 0)
  assert.equal(overview.percent, undefined)
  assert.equal(overview.parts[0].providerId, 'opendesign')
  assert.equal(overview.parts[0].kind, 'opendesign')
})
