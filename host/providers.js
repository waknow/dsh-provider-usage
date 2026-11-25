/**
 * Provider discovery: which configured model services publish a usage or
 * quota surface, and how their credential is resolved.
 *
 * Nothing here is configured for the plugin itself. It reads the resolved
 * `llm-pi-ai` settings the Models page already writes (provider routes,
 * endpoints, model lists, API-key references) and keeps only the routes whose
 * endpoint belongs to a service with a usage API. Keys resolve through the
 * credential seam that the same Models page populates.
 * @module @local/dsh-provider-usage/host/providers
 */

import { asObject } from './http.js'

/** Provider families this plugin can query, matched on the endpoint host. */
const KINDS = [
  { kind: 'opencode', host: 'opencode.ai' },
  { kind: 'ollama', host: 'ollama.com' },
]

/**
 * Reach one optional service without failing when the composition omits it.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {string} name - service name.
 * @returns {any} the service, or undefined.
 */
function optionalService(ctx, name) {
  try {
    return ctx.get(name)
  } catch {
    return undefined
  }
}

/**
 * Classify an endpoint by host.
 * @param {string} baseURL - provider base URL.
 * @returns {'opencode' | 'ollama' | undefined} the usage family.
 */
export function providerKindOf(baseURL) {
  if (typeof baseURL !== 'string' || baseURL.trim() === '') return undefined
  let host
  try {
    host = new URL(baseURL.trim()).hostname.toLowerCase()
  } catch {
    return undefined
  }
  const match = KINDS.find(entry => host === entry.host || host.endsWith('.' + entry.host))
  return match === undefined ? undefined : match.kind
}

/**
 * Every configured provider route with a queryable usage surface.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @returns {Array<{ id: string, kind: 'opencode' | 'ollama', name: string, baseURL: string, apiKeyEnv: string, apiKey: string }>}
 *   discovered providers in configuration order, deduplicated by family and route id.
 */
export function discoverProviders(ctx) {
  const settings = optionalService(ctx, 'settings')
  if (settings === undefined || settings === null || typeof settings.describe !== 'function') return []
  let views
  try {
    views = settings.describe()
  } catch {
    return []
  }
  if (!Array.isArray(views)) return []
  const found = new Map()
  for (const view of views) {
    const value = asObject(view === undefined || view === null ? undefined : view.value)
    const routes = value === undefined ? undefined : asObject(value.providers)
    if (routes === undefined) continue
    for (const [id, raw] of Object.entries(routes)) {
      const profile = asObject(raw)
      if (profile === undefined) continue
      const baseURL = typeof profile.baseURL === 'string' ? profile.baseURL.trim() : ''
      const kind = providerKindOf(baseURL)
      if (kind === undefined) continue
      const dedupeKey = kind + ':' + id
      if (found.has(dedupeKey)) continue
      const displayName = typeof profile.displayName === 'string' ? profile.displayName.trim() : ''
      found.set(dedupeKey, {
        id,
        kind,
        name: displayName === '' ? id : displayName,
        baseURL,
        apiKeyEnv: typeof profile.apiKeyEnv === 'string' ? profile.apiKeyEnv.trim() : '',
        apiKey: typeof profile.apiKey === 'string' ? profile.apiKey.trim() : '',
      })
    }
  }
  return [...found.values()]
}

/**
 * Resolve one provider's credential without exposing it to the browser.
 *
 * The stored credential wins over the process environment, matching the
 * Models page (which writes the store), and a provider that inlines a key in
 * its configuration is honored last so an environment edit cannot silently
 * shadow it.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {{ apiKeyEnv: string, apiKey: string }} provider - discovered provider.
 * @returns {Promise<string | undefined>} the key, or undefined while unconfigured.
 */
export async function resolveApiKey(ctx, provider) {
  if (provider.apiKeyEnv !== '') {
    const credentials = optionalService(ctx, 'credentials')
    if (credentials !== undefined && credentials !== null && typeof credentials.resolve === 'function') {
      try {
        const resolved = await credentials.resolve(provider.apiKeyEnv)
        const value = asObject(resolved) === undefined ? undefined : resolved.value
        if (typeof value === 'string' && value !== '') return value
      } catch {
        // A refusing credential provider falls through to the environment.
      }
    }
    const fromEnv = process.env[provider.apiKeyEnv]
    if (typeof fromEnv === 'string' && fromEnv !== '') return fromEnv
  }
  if (provider.apiKey !== '') return provider.apiKey
  return undefined
}
