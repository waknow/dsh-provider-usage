/**
 * Open Design (amr-link.open-design.ai) quota normalization.
 *
 * The model endpoint only serves inference. Quota lives on the control plane
 * (amr-api.open-design.ai) and needs a Control Key, not the sk-amr inference
 * key. `billing/preflight` wraps the Design Plan windows under `codingPlan`;
 * each window carries credit strings and a duration that identifies the
 * window. Everything here is a pure function over the parsed payload.
 * @module @local/dsh-provider-usage/host/opendesign
 */

import { asObject } from './http.js'
import { isoOr, numberOr, projectWindow, round, timeOr } from './values.js'

/** Credential and workspace identifiers allowed by the control plane. */
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/

/** Recognized window durations in seconds, shortest first. */
const FIVE_HOURS = 5 * 60 * 60
const ONE_WEEK = 7 * 24 * 60 * 60

/**
 * Validate one workspace identifier.
 * @param {unknown} value - candidate.
 * @returns {string | undefined} trimmed identifier.
 */
function workspaceIdOf(value) {
  if (typeof value !== 'string') return undefined
  const id = value.trim()
  return ID_PATTERN.test(id) ? id : undefined
}

/**
 * Parse a non-negative credit count, from a digit string or safe integer.
 * @param {unknown} value - candidate.
 * @returns {bigint | undefined} exact count.
 */
function creditCount(value) {
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value)
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value)
  return undefined
}

/**
 * The workspace the control plane reports as current.
 * @param {unknown} payload - parsed `/workspaces/current` response.
 * @returns {string | undefined} the workspace id.
 */
export function normalizeOpenDesignWorkspaceCurrent(payload) {
  const root = asObject(payload)
  if (root === undefined) return undefined
  return workspaceIdOf(root.activeWorkspaceId) ?? workspaceIdOf(root.workspaceId)
}

/**
 * Normalize one `billing/preflight` payload into the shared window shape.
 *
 * Returns undefined for a malformed payload or one naming another workspace;
 * an eligible false plan with no windows yields `{ windows: [] }` so the probe
 * can report a definitive no-subscription state instead of a bad credential.
 * @param {unknown} payload - parsed `billing/preflight` response.
 * @param {string} workspaceId - workspace the request was scoped to.
 * @param {number} [now] - current epoch milliseconds.
 * @returns {{ windows: Array<Record<string, unknown>> } | undefined} normalized facts.
 */
export function normalizeOpenDesignPreflight(payload, workspaceId, now = Date.now()) {
  const requested = workspaceIdOf(workspaceId)
  if (requested === undefined) return undefined
  let root = asObject(payload)
  if (root === undefined) return undefined
  const plan = asObject(root.codingPlan)
  let eligible = typeof root.eligible === 'boolean' ? root.eligible : undefined
  if (plan !== undefined) {
    if (typeof plan.eligible === 'boolean') eligible = plan.eligible
    if (root.workspaceId !== undefined && root.workspaceId !== requested) return undefined
    if (plan.workspaceId !== undefined && plan.workspaceId !== requested) return undefined
    if (root.workspaceMemberId !== undefined && plan.workspaceMemberId !== undefined
      && root.workspaceMemberId !== plan.workspaceMemberId) return undefined
    root = { ...root, ...plan }
  } else if (root.workspaceId !== undefined && root.workspaceId !== requested) {
    return undefined
  }
  const rawWindows = Array.isArray(root.windows) ? root.windows : undefined
  if (rawWindows === undefined) return undefined
  if (rawWindows.length === 0) return eligible === false ? { windows: [] } : undefined
  if (eligible === false) return undefined
  const collected = []
  const seen = new Set()
  for (const raw of rawWindows) {
    const row = asObject(raw)
    if (row === undefined) return undefined
    const duration = numberOr(row.durationSeconds)
    const used = creditCount(row.usedCredits)
    const limit = creditCount(row.limitCredits)
    if (!Number.isSafeInteger(duration) || duration <= 0 || used === undefined || limit === undefined || limit <= 0n) {
      return undefined
    }
    const scaled = used > limit ? 100_000n : used * 100_000n / limit
    const percent = numberOr(scaled.toString()) / 1000
    if (percent === undefined) return undefined
    const resets = timeOr(row.resetsAt)
    const started = resets === undefined ? undefined : resets - duration * 1000
    const base = duration === FIVE_HOURS ? 'rolling' : duration === ONE_WEEK ? 'weekly' : 'allowance'
    let id = base
    let suffix = 1
    while (seen.has(id)) {
      id = base + '-' + suffix
      suffix += 1
    }
    seen.add(id)
    const window = {
      id,
      percent: round(percent, 2),
      startedAt: isoOr(started),
      resetsAt: isoOr(resets),
      source: 'console',
    }
    const projection = projectWindow(window.percent, started, resets, now)
    if (projection !== undefined) window.projection = projection
    collected.push({ duration, order: collected.length, window })
  }
  collected.sort((left, right) => left.duration - right.duration || left.order - right.order)
  return { windows: collected.map(entry => entry.window) }
}
