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

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { asObject } from './http.js'

/** Provider families this plugin can query, matched on the endpoint host. */
const KINDS = [
  { kind: 'opencode', host: 'opencode.ai' },
  { kind: 'ollama', host: 'ollama.com' },
  { kind: 'opendesign', host: 'open-design.ai' },
]

/** Control-plane credential references and environment aliases, in order. */
const OPENDESIGN_CONTROL_NAMES = ['OPENDESIGN_CONTROL_KEY', 'VELA_CONTROL_KEY']

/** Workspace overrides accepted from the environment. */
const OPENDESIGN_WORKSPACE_NAMES = ['OPENDESIGN_WORKSPACE_ID', 'VELA_WORKSPACE_ID']

/** Workspace identifier shape accepted by the control-plane API. */
const WORKSPACE_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/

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
 * @returns {'opencode' | 'ollama' | 'opendesign' | undefined} the usage family.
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
 * @returns {Array<{ id: string, kind: 'opencode' | 'ollama' | 'opendesign', name: string, baseURL: string, apiKeyEnv: string, apiKey: string }>}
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

/**
 * Validate one Open Design control-plane credential.
 *
 * The inference key (`sk-amr-…`) is deliberately rejected: it is refused by
 * the control plane and must never be sent there as if it were a Control Key.
 * @param {unknown} value - candidate.
 * @returns {string | undefined} trimmed Control Key.
 */
export function normalizeOpenDesignControlKey(value) {
  if (typeof value !== 'string') return undefined
  const raw = value.trim().replace(/^Bearer\s+/i, '')
  if (raw === '' || /\s/.test(raw) || /^sk-amr-/i.test(raw)) return undefined
  return raw
}

/**
 * Read the Control Key the Open Design CLI (`vela login`) writes locally.
 * @param {unknown} config - parsed `~/.amr/config.json`.
 * @returns {string | undefined} Control Key.
 */
export function controlKeyFromAmrConfig(config) {
  const root = asObject(config)
  if (root === undefined) return undefined
  const profiles = asObject(root.profiles)
  if (profiles !== undefined) {
    const prod = asObject(profiles.prod)
    const candidates = [prod === undefined ? undefined : prod.controlKey]
    for (const raw of Object.values(profiles)) {
      const profile = asObject(raw)
      if (profile !== undefined && profile !== prod) candidates.push(profile.controlKey)
    }
    for (const candidate of candidates) {
      const key = normalizeOpenDesignControlKey(candidate)
      if (key !== undefined) return key
    }
  }
  return normalizeOpenDesignControlKey(root.controlKey)
}

/**
 * Read the local Open Design CLI sign-in without logging or echoing it.
 * @returns {string | undefined} Control Key from `$AMR_HOME/config.json` or `~/.amr/config.json`.
 */
function localOpenDesignControlKey() {
  try {
    const amrHome = typeof process.env.AMR_HOME === 'string' ? process.env.AMR_HOME.trim() : ''
    const directory = amrHome === '' ? join(homedir(), '.amr') : amrHome
    const text = readFileSync(join(directory, 'config.json'), 'utf8')
    return controlKeyFromAmrConfig(JSON.parse(text))
  } catch {
    return undefined
  }
}

/**
 * Inspect the Open Design Control Key from the credential store, the
 * environment aliases, then the CLI's own local sign-in. The key value stays
 * inside the Host; callers expose only the non-secret source metadata.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @returns {Promise<{ key: string | undefined, source: 'stored' | 'env' | 'cli' | 'none', ref: string | undefined, writable: boolean }>} info.
 */
export async function inspectOpenDesignControlKey(ctx) {
  const credentials = optionalService(ctx, 'credentials')
  const writable = credentials !== undefined && credentials !== null
    && typeof credentials.set === 'function' && typeof credentials.unset === 'function'
  for (const name of OPENDESIGN_CONTROL_NAMES) {
    if (credentials !== undefined && credentials !== null && typeof credentials.resolve === 'function') {
      try {
        const resolved = await credentials.resolve(name)
        const hit = asObject(resolved)
        const value = hit === undefined ? undefined : hit.value
        const key = normalizeOpenDesignControlKey(value)
        if (key !== undefined) {
          const source = hit.source === 'file' || hit.source === undefined ? 'stored' : 'env'
          return { key, source, ref: name, writable }
        }
      } catch {
        // A refusing credential provider falls through to the environment.
      }
    }
    const fromEnv = process.env[name]
    const key = normalizeOpenDesignControlKey(fromEnv)
    if (key !== undefined) return { key, source: 'env', ref: undefined, writable }
  }
  const local = localOpenDesignControlKey()
  if (local !== undefined) return { key: local, source: 'cli', ref: undefined, writable }
  return { key: undefined, source: 'none', ref: undefined, writable }
}

/**
 * Resolve the Open Design Control Key for a probe.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @returns {Promise<string | undefined>} Control Key, or undefined while unavailable.
 */
export async function resolveOpenDesignControlKey(ctx) {
  return (await inspectOpenDesignControlKey(ctx)).key
}

/**
 * UI-safe status of the Open Design Control Key.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @returns {Promise<{ configured: boolean, source: 'stored' | 'env' | 'cli' | 'none', writable: boolean }>} status.
 */
export async function describeOpenDesignControlKey(ctx) {
  const info = await inspectOpenDesignControlKey(ctx)
  return { configured: info.key !== undefined, source: info.source, writable: info.writable }
}

/**
 * Store an Open Design Control Key in the DSH credential store.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {unknown} raw - pasted Control Key.
 * @returns {Promise<{ ok: true, status: object } | { ok: false, reason: string }>} result.
 */
export async function setOpenDesignControlKey(ctx, raw) {
  const key = normalizeOpenDesignControlKey(raw)
  if (key === undefined) return { ok: false, reason: 'invalid-key' }
  const credentials = optionalService(ctx, 'credentials')
  if (credentials === undefined || credentials === null || typeof credentials.set !== 'function') {
    return { ok: false, reason: 'credentials-unavailable' }
  }
  try {
    await credentials.set('OPENDESIGN_CONTROL_KEY', key)
    return { ok: true, status: await describeOpenDesignControlKey(ctx) }
  } catch {
    return { ok: false, reason: 'write-failed' }
  }
}

/**
 * Remove the stored Open Design Control Key. Environment or CLI fallbacks are
 * left untouched and reappear in the status after a stored key is removed.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @returns {Promise<{ ok: true, status: object } | { ok: false, reason: string }>} result.
 */
export async function clearOpenDesignControlKey(ctx) {
  const credentials = optionalService(ctx, 'credentials')
  if (credentials === undefined || credentials === null || typeof credentials.unset !== 'function') {
    return { ok: false, reason: 'credentials-unavailable' }
  }
  try {
    const info = await inspectOpenDesignControlKey(ctx)
    const target = info.source === 'stored' && typeof info.ref === 'string' ? info.ref : 'OPENDESIGN_CONTROL_KEY'
    await credentials.unset(target)
    return { ok: true, status: await describeOpenDesignControlKey(ctx) }
  } catch {
    return { ok: false, reason: 'write-failed' }
  }
}

/**
 * Workspace pinned from the environment, leaving the request to discover the
 * current workspace when unset.
 * @returns {string | undefined} workspace id.
 */
export function openDesignWorkspaceId() {
  for (const name of OPENDESIGN_WORKSPACE_NAMES) {
    const raw = process.env[name]
    if (typeof raw !== 'string') continue
    const id = raw.trim()
    if (WORKSPACE_ID.test(id)) return id
  }
  return undefined
}
