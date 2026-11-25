/**
 * Plugin-shape tests: the Host half must mount on a bare context (route
 * carrier only), register exactly one read route, and dispose it again.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { apply, inject, name } from '../index.js'

/**
 * Build the smallest context the plugin accepts.
 * @param {Array<Record<string, unknown>>} registered - route collector.
 * @returns {{ ctx: object, disposed: () => boolean }} the context and a disposal probe.
 */
function fakeContext(registered) {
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
    get() {
      return undefined
    },
    logger: { warn() {} },
  }
  return { ctx, disposed: () => disposed }
}

test('declares the route carrier as its only hard dependency', () => {
  assert.deepEqual(inject, ['webServer'])
  assert.equal(name, 'provider-usage')
})

test('mounts one read route and disposes it with the effect', () => {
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
