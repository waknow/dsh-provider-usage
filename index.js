/**
 * Host half of `@local/dsh-provider-usage`.
 *
 * The plugin is self-configuring: it reads the model-provider routes the
 * Models page already persists (the `llm-pi-ai` settings namespace), keeps the
 * ones whose endpoint publishes a subscription-usage API, resolves each key
 * through the credential seam, and serves one summarized snapshot on
 * `/provider-usage/state`. The browser half (`exports ./client`) renders the
 * ring left of the model selector and reads that route.
 *
 * Queries stay read-only. The one explicit mutation is the Open Design
 * Control Key configuration route, which writes only to the DSH credential
 * store after a user submits it.
 * @module @local/dsh-provider-usage
 */

import { registerRoutes } from './host/routes.js'
import { createUsageService } from './host/usage.js'

/** Plugin display name used by the loader and logs. */
export const name = 'provider-usage'

/** The route carrier is the only hard dependency. */
export const inject = ['webServer']

/** Defaults for the optional row config. */
const DEFAULTS = {
  /** How long one snapshot is reused before the next read probes upstream again. */
  pollIntervalMs: 60_000,
  /** Upper bound for one outbound usage request. */
  requestTimeoutMs: 8_000,
}

/**
 * Clamp the row config into its supported range.
 * @param {unknown} config - the row's config.
 * @returns {{ pollIntervalMs: number, requestTimeoutMs: number }} normalized options.
 */
function normalizeOptions(config) {
  const source = typeof config === 'object' && config !== null ? config : {}
  const poll = Number(source.pollIntervalMs)
  const timeout = Number(source.requestTimeoutMs)
  return {
    pollIntervalMs: Number.isFinite(poll) && poll >= 10_000 ? Math.min(poll, 3_600_000) : DEFAULTS.pollIntervalMs,
    requestTimeoutMs: Number.isFinite(timeout) && timeout >= 1_000 ? Math.min(timeout, 30_000) : DEFAULTS.requestTimeoutMs,
  }
}

/**
 * Mount the plugin.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {object} [config] - the row's config.
 */
export function apply(ctx, config = {}) {
  const options = normalizeOptions(config)
  const service = createUsageService(ctx, options)
  ctx.effect(() => {
    const disposers = registerRoutes(ctx, service)
    return () => {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          // A route already disposed by the carrier is fine.
        }
      }
    }
  }, 'provider-usage: /provider-usage routes')
}
