/**
 * OpenCode Go usage.
 *
 * Two upstream surfaces are read together:
 *
 * - `GET <origin>/console/api/go/status` (the Console's own meter): exact
 *   `usedMicroCents` / `limitMicroCents` per window, the subscription period,
 *   and its renewal state. It accepts the same API key as the inference API.
 * - `GET <origin>/console/api/activity/go` (the Console activity series): one
 *   row per UTC day of the subscription with `totalTokens`, `totalRequests`,
 *   and `totalCostMicroCents`. This is the only server-side token count the
 *   subscription publishes, and it covers every client on the plan.
 * - `GET <base>/usage` (the public Go endpoint): percentages and reset
 *   instants, used as the fallback when the Console surface is unavailable.
 *
 * The Console meter is preferred because it is exact money: the plan limits
 * are read instead of assumed, so a plan change cannot leave a stale constant
 * behind. Money and percentages carry no tokens; the activity series does.
 * @module @local/dsh-provider-usage/host/opencode
 */

import { asObject } from './http.js'
import { isoOr, numberOr, percentOf, projectWindow, round, timeOr } from './values.js'

/** Plan limits used only when the Console meter is unavailable, in dollars. */
export const OPENCODE_LIMITS_USD = { rolling: 12, weekly: 30, monthly: 60 }

/** Window lengths used to place a reset instant at the start of its window. */
const WINDOW_MS = {
  rolling: 5 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
  monthly: 30 * 24 * 60 * 60 * 1000,
}

/** Display order of the three Go windows. */
const WINDOW_IDS = ['rolling', 'weekly', 'monthly']

/** Console meter name for each window id. */
const METER_NAMES = { rolling: 'fiveHour', weekly: 'week', monthly: 'month' }

/** Micro-cents in one dollar (one cent is one million micro-cents). */
const MICRO_CENTS_PER_DOLLAR = 100_000_000

/**
 * Convert a Console micro-cent amount into dollars.
 * @param {unknown} value - `usedMicroCents` / `limitMicroCents`.
 * @returns {number | undefined} dollars.
 */
function dollarsFromMicroCents(value) {
  const amount = numberOr(value)
  return amount === undefined ? undefined : amount / MICRO_CENTS_PER_DOLLAR
}

/**
 * Normalize a Console subscription status document.
 * @param {unknown} status - parsed `/console/api/go/status` body.
 * @param {unknown} usage - parsed `/zen/go/v1/usage` body, when available.
 * @param {number} [now] - current epoch milliseconds.
 * @returns {{ windows: Array<Record<string, unknown>>, subscription?: Record<string, unknown> } | undefined}
 *   normalized provider facts, or undefined when no meter is present.
 */
export function normalizeOpencodeStatus(status, usage, now = Date.now()) {
  const root = asObject(status)
  const access = root === undefined ? undefined : asObject(root.access)
  const meters = access === undefined ? undefined : asObject(access.meters)
  if (meters === undefined) return undefined
  const usageWindows = normalizeOpencodeUsage(usage, now)
  const subscriptionStart = access === undefined ? undefined : timeOr(access.startsAt)
  const subscriptionEnd = access === undefined ? undefined : timeOr(access.endsAt)
  const subscription = subscriptionEnd === undefined
    ? undefined
    : {
      startsAt: isoOr(subscriptionStart),
      endsAt: isoOr(subscriptionEnd),
      cancelAtPeriodEnd: access.cancelAtPeriodEnd === true,
    }
  const windows = []
  for (const id of WINDOW_IDS) {
    const meter = asObject(meters[METER_NAMES[id]])
    if (meter === undefined) continue
    const usedUSD = dollarsFromMicroCents(meter.usedMicroCents)
    const limitUSD = dollarsFromMicroCents(meter.limitMicroCents)
    if (usedUSD === undefined || limitUSD === undefined || limitUSD <= 0) continue
    const percent = percentOf(usedUSD / limitUSD * 100)
    const fallback = usageWindows.find(window => window.id === id)
    const end = timeOr(meter.resetsAt)
      ?? (fallback === undefined ? undefined : timeOr(fallback.resetsAt))
      ?? (id === 'monthly' ? subscriptionEnd : undefined)
    const start = timeOr(meter.startsAt)
      ?? (id === 'monthly' ? subscriptionStart : undefined)
      ?? (end === undefined ? undefined : end - WINDOW_MS[id])
    windows.push({
      id,
      percent: round(percent, 2),
      startedAt: isoOr(start),
      resetsAt: isoOr(end),
      limitUSD: round(limitUSD, 2),
      usedUSD: round(usedUSD, 6),
      projection: projectWindow(percent, start, end, now),
      source: 'console',
    })
  }
  if (windows.length === 0) return undefined
  return { windows, subscription }
}

/**
 * Sum the Console activity series into the subscription-period token total.
 *
 * `GET /console/api/activity/go` answers one row per UTC day since the
 * subscription started: `totalTokens` (prompt input, cache reads and writes,
 * plus output), `totalRequests`, and `totalCostMicroCents` at list price.
 * The payload carries no input/output/cache split, so only the total is kept.
 * @param {unknown} payload - parsed `/console/api/activity/go` body.
 * @returns {{ tokens: { total: number, requests: number, source: 'activity' }, listUSD: number } | undefined}
 *   period totals, or undefined without a daily series.
 */
export function normalizeOpencodeActivity(payload) {
  const root = asObject(payload)
  if (root === undefined) return undefined
  const daily = Array.isArray(root.daily) ? root.daily : []
  if (daily.length === 0) return undefined
  let total = 0
  let requests = 0
  let microCents = 0
  for (const raw of daily) {
    const day = asObject(raw)
    if (day === undefined) continue
    total += numberOr(day.totalTokens) ?? 0
    requests += numberOr(day.totalRequests) ?? 0
    microCents += numberOr(day.totalCostMicroCents) ?? 0
  }
  return {
    tokens: { total, requests, source: 'activity' },
    listUSD: round(microCents / 100_000_000, 4),
  }
}

/**
 * Normalize the public Go usage payload into windows.
 *
 * Both documented shapes are accepted: the live nested
 * `{ usage: { rolling: { percent, resetsAt }, … } }` and the early
 * `{ rollingUsage: { usagePercent, resetInSec }, … }`.
 * @param {unknown} payload - parsed usage response.
 * @param {number} [now] - current epoch milliseconds.
 * @param {typeof OPENCODE_LIMITS_USD} [limits] - plan limits in dollars.
 * @returns {Array<Record<string, unknown>>} normalized windows.
 */
export function normalizeOpencodeUsage(payload, now = Date.now(), limits = OPENCODE_LIMITS_USD) {
  const root = asObject(payload) ?? {}
  const nested = asObject(root.usage) ?? root
  const legacy = {
    rolling: asObject(root.rollingUsage),
    weekly: asObject(root.weeklyUsage),
    monthly: asObject(root.monthlyUsage),
  }
  const windows = []
  for (const id of WINDOW_IDS) {
    const raw = asObject(nested[id]) ?? legacy[id]
    if (raw === undefined) continue
    const percent = numberOr(raw.percent) ?? numberOr(raw.usagePercent) ?? numberOr(raw.usedPercent)
    if (percent === undefined) continue
    const clamp = percentOf(percent)
    const limitUSD = numberOr(limits[id])
    const usedUSD = limitUSD === undefined ? undefined : round(clamp / 100 * limitUSD, 6)
    const resetSeconds = numberOr(raw.resetInSec)
    const end = timeOr(raw.resetsAt) ?? timeOr(raw.reset_at) ?? timeOr(raw.resetAt)
      ?? (resetSeconds === undefined ? undefined : now + resetSeconds * 1000)
    const start = end === undefined ? undefined : end - WINDOW_MS[id]
    windows.push({
      id,
      percent: round(clamp, 2),
      status: typeof raw.status === 'string' ? raw.status : undefined,
      startedAt: isoOr(start),
      resetsAt: isoOr(end),
      limitUSD,
      usedUSD,
      projection: projectWindow(clamp, start, end, now),
      source: 'public',
    })
  }
  return windows
}
