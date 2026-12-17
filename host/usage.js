/**
 * Usage probing: one short-lived, deduplicated snapshot of every configured
 * provider's subscription windows.
 *
 * Each family is normalized into the same window shape, so the browser half
 * never parses a provider payload:
 *
 * - OpenCode Go: the Console meter (`/console/api/go/status`, exact money and
 *   the subscription period) plus the Console activity series
 *   (`/console/api/activity/go`, the subscription's server-side token total),
 *   with the public `/zen/go/v1/usage` percentages as its fallback.
 * - Ollama Cloud: `GET /api/balance` answers the included allowance and its
 *   period; `GET /api/usage?range=30d` answers token totals the period can be
 *   cut from.
 * - Open Design: the control plane (`amr-api.open-design.ai`) answers the
 *   current workspace and its `billing/preflight` coding-plan windows. The
 *   model endpoint's sk-amr inference key cannot read quota, so a Control Key
 *   (credential store, environment aliases, or the CLI's local sign-in) is
 *   resolved separately.
 *
 * Windows carry percentages; dollar figures come from the payload, and a
 * projection is attached when enough of a window has elapsed to extrapolate
 * from. The snapshot also names each provider's primary window and aggregates
 * them into an overview.
 * @module @local/dsh-provider-usage/host/usage
 */

import { asObject, requestJson, UpstreamError } from './http.js'
import { normalizeOpencodeActivity, normalizeOpencodeStatus, normalizeOpencodeUsage } from './opencode.js'
import { normalizeOpenDesignPreflight, normalizeOpenDesignWorkspaceCurrent } from './opendesign.js'
import {
  clearOpenDesignControlKey, describeOpenDesignControlKey, discoverProviders, inspectOpenDesignControlKey,
  openDesignWorkspaceId, resolveApiKey, setOpenDesignControlKey,
} from './providers.js'
import { isoOr, numberOr, projectWindow, round, timeOr } from './values.js'

/** Range requested from the Ollama usage endpoint; the period is cut from its buckets. */
const OLLAMA_USAGE_RANGE = '30d'

/** Fixed control-plane origin for Open Design workspace quota. */
const OPENDESIGN_CONTROL_API = 'https://amr-api.open-design.ai/api/v1'

/**
 * Sum the token totals of usage buckets that start inside one period.
 * @param {unknown} payload - parsed `/api/usage` response.
 * @param {number | undefined} from - period start in epoch milliseconds.
 * @returns {{ input: number, cachedInput: number, output: number, requests: number, usd: number } | undefined}
 *   totals, or undefined without a payload.
 */
export function periodTokens(payload, from) {
  const root = asObject(payload)
  if (root === undefined) return undefined
  const buckets = Array.isArray(root.buckets) ? root.buckets : []
  const totals = asObject(root.totals)
  const sum = { input: 0, cachedInput: 0, output: 0, requests: 0, usd: 0 }
  if (buckets.length > 0) {
    let matched = 0
    for (const raw of buckets) {
      const bucket = asObject(raw)
      if (bucket === undefined) continue
      if (from !== undefined) {
        const bucketFrom = timeOr(bucket.from)
        if (bucketFrom === undefined || bucketFrom < from) continue
      }
      matched += 1
      sum.input += numberOr(bucket.input_tokens) ?? 0
      sum.cachedInput += numberOr(bucket.cached_input_tokens) ?? 0
      sum.output += numberOr(bucket.output_tokens) ?? 0
      sum.requests += numberOr(bucket.request_count) ?? 0
      sum.usd += numberOr(bucket.usage_usd) ?? 0
    }
    if (matched === 0 && totals !== undefined) return totalsFrom(totals)
  } else if (totals !== undefined) {
    return totalsFrom(totals)
  }
  if (sum.requests === 0 && sum.input === 0 && sum.output === 0) return undefined
  return { ...sum, usd: round(sum.usd, 4) }
}

/**
 * Map one totals object to the token summary shape.
 * @param {Record<string, unknown>} totals - usage totals.
 * @returns {{ input: number, cachedInput: number, output: number, requests: number, usd: number }} summary.
 */
function totalsFrom(totals) {
  return {
    input: numberOr(totals.input_tokens) ?? 0,
    cachedInput: numberOr(totals.cached_input_tokens) ?? 0,
    output: numberOr(totals.output_tokens) ?? 0,
    requests: numberOr(totals.request_count) ?? 0,
    usd: round(numberOr(totals.usage_usd) ?? 0, 4),
  }
}

/**
 * Normalize the Ollama Cloud balance and usage payloads into one window.
 * @param {unknown} balance - parsed `/api/balance` response.
 * @param {unknown} usage - parsed `/api/usage?range=30d` response.
 * @param {number} [now] - current epoch milliseconds.
 * @returns {{ windows: Array<Record<string, unknown>>, period?: { from: string, until: string }, tokens?: ReturnType<typeof periodTokens> }}
 *   normalized provider facts.
 */
export function normalizeOllamaUsage(balance, usage, now = Date.now()) {
  const root = asObject(balance) ?? {}
  const included = asObject(root.included) ?? {}
  const allowance = numberOr(included.allowance_usd)
  const remaining = numberOr(included.balance_usd)
  const period = asObject(included.period)
  const from = period === undefined ? undefined : timeOr(period.from)
  const until = period === undefined ? undefined : timeOr(period.until)
  const windows = []
  if (allowance !== undefined && allowance > 0 && remaining !== undefined) {
    const used = Math.max(0, allowance - remaining)
    const percent = used / allowance * 100
    windows.push({
      id: 'allowance',
      percent: round(percent, 2),
      startedAt: isoOr(from),
      resetsAt: isoOr(until),
      limitUSD: round(allowance, 2),
      usedUSD: round(used, 6),
      projection: projectWindow(percent, from, until, now),
      source: 'balance',
    })
  }
  return {
    windows,
    period: from === undefined || until === undefined ? undefined : { from: isoOr(from), until: isoOr(until) },
    tokens: periodTokens(usage, from),
  }
}

/**
 * The window a provider leads with: its highest used percentage.
 * @param {Record<string, unknown>} provider - probed provider.
 * @returns {{ windowId: string, percent: number } | undefined} the primary window.
 */
export function primaryWindowOf(provider) {
  const windows = Array.isArray(provider.windows) ? provider.windows : []
  let best
  for (const window of windows) {
    const percent = numberOr(window.percent)
    if (percent === undefined) continue
    if (best === undefined || percent > best.percent) best = { windowId: String(window.id), percent }
  }
  return best
}

/**
 * The window the ring shows when nothing narrower applies: the highest used
 * percentage across every healthy provider, ties resolved by configuration
 * order.
 * @param {Array<Record<string, unknown>>} providers - probed providers.
 * @returns {{ providerId: string, windowId: string, percent: number } | undefined} the winner.
 */
export function selectDefault(providers) {
  let winner
  for (const provider of providers) {
    if (provider.status !== 'ok' || provider.primary === undefined) continue
    if (winner === undefined || provider.primary.percent > winner.percent) {
      winner = {
        providerId: String(provider.id),
        windowId: provider.primary.windowId,
        percent: provider.primary.percent,
      }
    }
  }
  return winner
}

/**
 * Aggregate every provider's primary window into the page overview.
 *
 * The percentage is money-weighted over those primary windows: the summed
 * spend divided by the summed allowance. Providers whose primary window has no
 * dollar limit (a provider that only publishes percentages) still contribute
 * their own bar, but not to the weighted total.
 * @param {Array<Record<string, unknown>>} providers - probed providers.
 * @returns {Record<string, unknown>} the overview.
 */
export function buildOverview(providers) {
  const parts = []
  let usedUSD = 0
  let limitUSD = 0
  let windows = 0
  let projectedUSD = 0
  for (const provider of providers) {
    if (provider.status !== 'ok') continue
    const providerWindows = Array.isArray(provider.windows) ? provider.windows : []
    windows += providerWindows.length
    const primary = provider.primary
    if (primary === undefined) continue
    const window = providerWindows.find(candidate => String(candidate.id) === primary.windowId)
    if (window === undefined) continue
    const limit = numberOr(window.limitUSD)
    const used = numberOr(window.usedUSD) ?? 0
    if (limit !== undefined) {
      usedUSD += used
      limitUSD += limit
      const projection = asObject(window.projection)
      const projectedPercent = projection === undefined ? undefined : numberOr(projection.percent)
      if (projectedPercent !== undefined) projectedUSD += projectedPercent / 100 * limit
    }
    parts.push({
      providerId: String(provider.id),
      name: String(provider.name ?? provider.id),
      kind: provider.kind,
      windowId: primary.windowId,
      percent: primary.percent,
      usedUSD: window.usedUSD,
      limitUSD: window.limitUSD,
    })
  }
  return {
    percent: limitUSD > 0 ? round(usedUSD / limitUSD * 100, 1) : undefined,
    usedUSD: round(usedUSD, 2),
    limitUSD: round(limitUSD, 2),
    projectedUSD: round(projectedUSD, 2),
    windows,
    providers: parts.length,
    parts,
  }
}

/**
 * The endpoint that answers one provider's usage.
 * @param {{ kind: string, baseURL: string }} provider - discovered provider.
 * @returns {string} absolute usage URL.
 */
export function usageUrlOf(provider) {
  const base = provider.baseURL.replace(/\/+$/, '')
  if (provider.kind === 'opencode') return base + '/usage'
  return new URL(provider.baseURL).origin + '/api/balance'
}

/**
 * Origin of one provider endpoint.
 * @param {string} baseURL - provider base URL.
 * @returns {string} origin.
 */
function originOf(baseURL) {
  return new URL(baseURL).origin
}

/**
 * Map a thrown probe failure onto the wire error the browser half localizes.
 * @param {unknown} error - thrown value.
 * @returns {{ code: string, message: string }} wire error.
 */
function describeError(error) {
  if (error instanceof UpstreamError) return { code: error.code, message: error.message }
  if (error instanceof Error) return { code: 'unknown', message: error.message }
  return { code: 'unknown', message: String(error) }
}

/**
 * Probe one OpenCode provider: Console meter first, public percentages second,
 * and the Console activity series for the server-side token total.
 * @param {string} baseURL - provider base URL.
 * @param {string} apiKey - resolved credential.
 * @param {number} timeoutMs - per-request timeout.
 * @returns {Promise<{ windows: Array<Record<string, unknown>>, subscription?: Record<string, unknown>, tokens?: object }>} facts.
 */
async function probeOpencode(baseURL, apiKey, timeoutMs) {
  const headers = { authorization: 'Bearer ' + apiKey }
  const origin = originOf(baseURL)
  const [usage, status, activity] = await Promise.all([
    requestJson(usageUrlOf({ kind: 'opencode', baseURL }), { headers, timeoutMs }).catch(() => undefined),
    requestJson(origin + '/console/api/go/status', { headers, timeoutMs }).catch(() => undefined),
    requestJson(origin + '/console/api/activity/go', { headers, timeoutMs }).catch(() => undefined),
  ])
  // The activity series is an extra read: a plan that does not publish it (or
  // a Console route that changed) leaves the meter fully usable.
  const period = normalizeOpencodeActivity(activity)
  const console = normalizeOpencodeStatus(status, usage)
  if (console !== undefined) return period === undefined ? console : { ...console, ...period }
  const windows = normalizeOpencodeUsage(usage)
  if (windows.length === 0) {
    throw new UpstreamError('invalid-response', 'the usage endpoints answered no recognizable window')
  }
  return period === undefined ? { windows } : { windows, ...period }
}

/**
 * Probe one Ollama provider.
 * @param {string} baseURL - provider base URL.
 * @param {string} apiKey - resolved credential.
 * @param {number} timeoutMs - per-request timeout.
 * @returns {Promise<{ windows: Array<Record<string, unknown>>, period?: object, tokens?: object }>} facts.
 */
async function probeOllama(baseURL, apiKey, timeoutMs) {
  const headers = { authorization: 'Bearer ' + apiKey }
  const origin = originOf(baseURL)
  const [balance, usage] = await Promise.all([
    requestJson(origin + '/api/balance', { headers, timeoutMs }),
    requestJson(origin + '/api/usage?range=' + OLLAMA_USAGE_RANGE, { headers, timeoutMs }).catch(() => undefined),
  ])
  const normalized = normalizeOllamaUsage(balance, usage)
  if (normalized.windows.length === 0) {
    throw new UpstreamError('invalid-response', 'the balance endpoint answered no recognizable allowance')
  }
  return normalized
}

/**
 * Probe one Open Design provider through its control plane.
 *
 * The sk-amr inference key is never sent here; the caller passes the resolved
 * Control Key. The workspace is pinned from the environment when present,
 * otherwise read from the control plane's current workspace.
 * @param {string} controlKey - resolved Control Key.
 * @param {string | undefined} workspaceOverride - pinned workspace id.
 * @param {number} timeoutMs - per-request timeout.
 * @returns {Promise<{ windows: Array<Record<string, unknown>> }>} facts.
 */
async function probeOpenDesign(controlKey, workspaceOverride, timeoutMs) {
  const authorization = { authorization: 'Bearer ' + controlKey }
  let workspace = workspaceOverride
  if (workspace === undefined) {
    const current = await requestJson(OPENDESIGN_CONTROL_API + '/workspaces/current', {
      headers: authorization,
      timeoutMs,
    })
    workspace = normalizeOpenDesignWorkspaceCurrent(current)
    if (workspace === undefined) {
      throw new UpstreamError('invalid-response', 'the workspace endpoint answered no recognizable workspace')
    }
  }
  const payload = await requestJson(
    OPENDESIGN_CONTROL_API + '/workspaces/' + encodeURIComponent(workspace) + '/billing/preflight',
    {
      headers: { ...authorization, 'x-vela-workspace-id': workspace },
      timeoutMs,
    },
  )
  const normalized = normalizeOpenDesignPreflight(payload, workspace)
  if (normalized === undefined) {
    throw new UpstreamError('invalid-response', 'the billing endpoint answered no recognizable allowance')
  }
  if (normalized.windows.length === 0) {
    throw new UpstreamError('no-subscription', 'the workspace has no active subscription')
  }
  return normalized
}

/**
 * Probe one provider.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {ReturnType<typeof discoverProviders>[number]} provider - discovered provider.
 * @param {{ requestTimeoutMs: number }} options - probe options.
 * @returns {Promise<Record<string, unknown>>} one provider entry.
 */
async function probeProvider(ctx, provider, options) {
  const base = { id: provider.id, name: provider.name, kind: provider.kind }
  let controlKeyInfo
  if (provider.kind === 'opendesign') {
    controlKeyInfo = await inspectOpenDesignControlKey(ctx)
    base.controlKey = {
      configured: controlKeyInfo.key !== undefined,
      source: controlKeyInfo.source,
      writable: controlKeyInfo.writable,
    }
  }
  let apiKey
  try {
    apiKey = await resolveApiKey(ctx, provider)
  } catch (error) {
    return { ...base, status: 'error', windows: [], error: describeError(error) }
  }
  if (apiKey === undefined) {
    return {
      ...base,
      status: 'error',
      windows: [],
      error: {
        code: 'no-credential',
        // Never echo the variable name: the wire protocol carries no config keys.
        message: 'no API key is configured for this provider',
      },
    }
  }
  try {
    let facts
    if (provider.kind === 'opencode') {
      facts = await probeOpencode(provider.baseURL, apiKey, options.requestTimeoutMs)
    } else if (provider.kind === 'opendesign') {
      const controlKey = controlKeyInfo === undefined ? undefined : controlKeyInfo.key
      if (controlKey === undefined) {
        return {
          ...base,
          status: 'error',
          windows: [],
          error: {
            code: 'control-key-required',
            message: 'Open Design quota requires a Control Key, not the inference API key',
          },
        }
      }
      facts = await probeOpenDesign(controlKey, openDesignWorkspaceId(), options.requestTimeoutMs)
    } else {
      facts = await probeOllama(provider.baseURL, apiKey, options.requestTimeoutMs)
    }
    return { ...base, status: 'ok', ...facts }
  } catch (error) {
    // A provider that simply publishes no usage route is hidden instead of
    // reported: it was discovered from a shared config shape, not a promise.
    if (error instanceof UpstreamError && error.code === 'not-found') {
      return { ...base, status: 'unsupported', windows: [] }
    }
    return { ...base, status: 'error', windows: [], error: describeError(error) }
  }
}

/**
 * Cost of one million tokens at the observed rate.
 * @param {number | undefined} spendUSD - money used inside the window.
 * @param {number} totalTokens - tokens used inside the same window.
 * @returns {number | undefined} dollars per million tokens.
 */
export function costPerMillion(spendUSD, totalTokens) {
  const spend = numberOr(spendUSD)
  if (spend === undefined || totalTokens <= 0) return undefined
  return round(spend / totalTokens * 1_000_000, 4)
}

/**
 * Attach the token and rate statistics to one probed provider.
 *
 * Only the provider's own token counts are used: OpenCode Go's subscription
 * total from the Console activity series, and Ollama Cloud's bucket totals.
 * This machine's DSH logs are never consulted — one client among several would
 * undercount the plan and distort the rate.
 * @param {Record<string, unknown>} provider - probed provider with `primary`.
 * @returns {Record<string, unknown>} the provider with `tokens` and `costPerMillion`.
 */
export function attachUsageStats(provider) {
  const windows = Array.isArray(provider.windows) ? provider.windows : []
  const primary = asObject(provider.primary)
  const reading = primary === undefined
    ? undefined
    : windows.find(window => String(window.id) === primary.windowId)
  const spend = reading === undefined ? undefined : numberOr(reading.usedUSD)
  let tokens = asObject(provider.tokens)
  if (tokens !== undefined) {
    const input = numberOr(tokens.input)
    const output = numberOr(tokens.output)
    // The activity series publishes a total without a split; a split-shaped
    // payload (Ollama) still derives its total from input + output.
    const total = numberOr(tokens.total) ?? (input ?? 0) + (output ?? 0)
    tokens = { ...tokens, total, source: typeof tokens.source === 'string' ? tokens.source : 'provider' }
  }
  const total = tokens === undefined ? 0 : numberOr(tokens.total) ?? 0
  return { ...provider, tokens, costPerMillion: costPerMillion(spend, total) }
}

/**
 * Build the cached usage service the routes read.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {{ pollIntervalMs: number, requestTimeoutMs: number }} options - service options.
 * @returns {{ state: (options?: { force?: boolean }) => Promise<Record<string, unknown>>, snapshot: () => Record<string, unknown> | undefined }}
 *   the service face.
 */
export function createUsageService(ctx, options) {
  let snapshot
  let snapshotAt = 0
  let inflight

  const probeAll = async () => {
    const providers = discoverProviders(ctx)
    const probed = await Promise.all(providers.map(provider => probeProvider(ctx, provider, options)))
    const supported = probed
      .filter(provider => provider.status !== 'unsupported')
      .map(provider => ({ ...provider, primary: primaryWindowOf(provider) }))
    const enriched = supported.map(provider => attachUsageStats(provider))
    const next = {
      fetchedAt: Date.now(),
      providers: enriched,
      selection: selectDefault(enriched),
      overview: buildOverview(enriched),
    }
    snapshot = next
    snapshotAt = Date.now()
    return next
  }

  const refresh = () => {
    if (inflight !== undefined) return inflight
    inflight = probeAll()
      .catch(error => {
        if (snapshot !== undefined) return snapshot
        throw error
      })
      .finally(() => {
        inflight = undefined
      })
    return inflight
  }

  return {
    /**
     * Read the current snapshot, refreshing when it is older than the poll interval.
     * @param {{ force?: boolean }} [readOptions] - read options.
     * @returns {Promise<Record<string, unknown>>} the snapshot.
     */
    async state(readOptions = {}) {
      if (readOptions.force !== true && snapshot !== undefined && Date.now() - snapshotAt < options.pollIntervalMs) {
        return snapshot
      }
      return refresh()
    },
    /** @returns {Record<string, unknown> | undefined} the last snapshot, if any. */
    snapshot() {
      return snapshot
    },
    /** @returns {Promise<Record<string, unknown>>} UI-safe Control Key status. */
    async controlKeyStatus() {
      return describeOpenDesignControlKey(ctx)
    },
    /**
     * Store a Control Key and invalidate the cached snapshot.
     * @param {unknown} raw - pasted Control Key.
     * @returns {Promise<Record<string, unknown>>} result with fresh status.
     */
    async setControlKey(raw) {
      const result = await setOpenDesignControlKey(ctx, raw)
      if (result.ok === true) snapshotAt = 0
      return result
    },
    /**
     * Clear the stored Control Key and invalidate the cached snapshot.
     * @returns {Promise<Record<string, unknown>>} result with fresh status.
     */
    async clearControlKey() {
      const result = await clearOpenDesignControlKey(ctx)
      if (result.ok === true) snapshotAt = 0
      return result
    },
  }
}
