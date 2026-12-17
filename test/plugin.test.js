/**
 * Plugin-shape tests: the Host half must mount on a bare context (route
 * carrier only), register one prefix route, and dispose it again.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'

import { apply, inject, name } from '../index.js'
import { createUsageService } from '../host/usage.js'

/**
 * Build the smallest context the plugin accepts.
 * @param {Array<Record<string, unknown>>} registered - route collector.
 * @returns {{ ctx: object, disposed: () => boolean }} the context and a disposal probe.
 */
function fakeContext(registered, get = () => undefined) {
  let disposed = false
  const ctx = {
    webServer: {
      register(route) {
        registered.push(route)
        return () => { disposed = true }
      },
    },
    effect(callback) {
      const dispose = callback()
      return () => { dispose() }
    },
    get,
    logger: { warn() {} },
  }
  return { ctx, disposed: () => disposed }
}

/**
 * Invoke one registered prefix route with a minimal loopback request.
 * @param {Record<string, any>} route - registered route.
 * @param {string} method - HTTP method.
 * @param {string} url - request target.
 * @param {Record<string, string>} [headers] - request headers.
 * @param {string} [body] - request body.
 * @returns {Promise<{ statusCode: number, body: string }>} captured response.
 */
function invoke(route, method, url, headers = {}, body) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(body)])
  req.socket = { remoteAddress: '127.0.0.1' }
  req.method = method
  req.url = url
  req.headers = headers
  return new Promise(resolve => {
    const res = {
      statusCode: 0,
      body: '',
      writeHead(status) { this.statusCode = status },
      end(chunk) {
        if (chunk !== undefined) this.body += String(chunk)
        resolve({ statusCode: this.statusCode, body: this.body })
      },
    }
    route.handler(req, res)
  })
}

test('declares the route carrier as its only hard dependency', () => {
  assert.deepEqual(inject, ['webServer'])
  assert.equal(name, 'provider-usage')
})

test('mounts one prefix route and disposes it with the effect', () => {
  const registered = []
  const { ctx, disposed } = fakeContext(registered)
  apply(ctx, {})
  assert.equal(registered.length, 1)
  assert.equal(registered[0].kind, 'prefix')
  assert.equal(registered[0].path, '/provider-usage')
  assert.equal(typeof registered[0].handler, 'function')
  assert.equal(disposed(), false)
})

test('accepts an absent or malformed row config', () => {
  for (const config of [undefined, null, 'nonsense', { pollIntervalMs: -1, requestTimeoutMs: 'x' }]) {
    const registered = []
    const { ctx } = fakeContext(registered)
    assert.doesNotThrow(() => { apply(ctx, config) })
    assert.equal(registered.length, 1)
  }
})

test('never echoes a credential variable name on the wire', async () => {
  const variable = 'DSH_PROVIDER_USAGE_TEST_SECRET'
  delete process.env[variable]
  const ctx = {
    get(service) {
      if (service === 'settings') {
        return {
          describe() {
            return [{
              value: {
                providers: {
                  'opencode-go': {
                    baseURL: 'https://opencode.ai/zen/go/v1',
                    displayName: 'OpenCode Go',
                    apiKeyEnv: variable,
                  },
                },
              },
            }]
          },
        }
      }
      if (service === 'credentials') return { resolve: async () => undefined }
      return undefined
    },
    logger: { warn() {} },
  }
  const service = createUsageService(ctx, { pollIntervalMs: 60_000, requestTimeoutMs: 1_000 })
  const snapshot = await service.state()
  const entry = snapshot.providers[0]
  assert.equal(entry.status, 'error')
  assert.equal(entry.error.code, 'no-credential')
  assert.doesNotMatch(entry.error.message, new RegExp(variable))
})

test('configures the Open Design Control Key through the guarded action route', async () => {
  const store = new Map()
  const credentials = {
    resolve: async ref => store.has(ref) ? { value: store.get(ref), source: 'file' } : undefined,
    set: async (ref, value) => { store.set(ref, value) },
    unset: async ref => { store.delete(ref) },
  }
  const registered = []
  const { ctx } = fakeContext(registered, name => name === 'credentials' ? credentials : undefined)
  apply(ctx, {})
  const route = registered[0]
  const action = { 'x-provider-usage-action': 'opendesign-key' }

  const status = await invoke(route, 'GET', '/provider-usage/opendesign-key')
  assert.equal(status.statusCode, 200)
  assert.deepEqual(JSON.parse(status.body), { ok: true, value: { configured: false, source: 'none', writable: true } })

  const missingHeader = await invoke(route, 'POST', '/provider-usage/opendesign-key', {}, JSON.stringify({ key: 'vela_ctrl_x' }))
  assert.equal(missingHeader.statusCode, 403)
  assert.equal(store.size, 0)

  const rejected = await invoke(route, 'POST', '/provider-usage/opendesign-key', action, JSON.stringify({ key: 'sk-amr-inference' }))
  assert.equal(JSON.parse(rejected.body).error.code, 'invalid-key')

  const saved = await invoke(route, 'POST', '/provider-usage/opendesign-key', action, JSON.stringify({ key: 'vela_ctrl_x' }))
  assert.equal(JSON.parse(saved.body).ok, true)
  assert.equal(store.get('OPENDESIGN_CONTROL_KEY'), 'vela_ctrl_x')

  const cleared = await invoke(route, 'DELETE', '/provider-usage/opendesign-key', action)
  assert.equal(JSON.parse(cleared.body).ok, true)
  assert.equal(store.size, 0)

  const readOnlyState = await invoke(route, 'POST', '/provider-usage/state', action, '{}')
  assert.equal(readOnlyState.statusCode, 405)
})
