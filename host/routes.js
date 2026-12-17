/**
 * HTTP surface: one JSON envelope route family under `/provider-usage` that the
 * browser half polls, plus an explicit user-action route to store or clear the
 * Open Design Control Key. The browser half uses a document-relative path
 * because the GUI is served with `<base href="./">`.
 * @module @local/dsh-provider-usage/host/routes
 */

import { isTrustedRequest } from './access.js'
import { writeJson } from './http.js'

/** Route prefix owned by this plugin. */
const PREFIX = '/provider-usage'

/** The snapshot route. */
const STATE_PATH = PREFIX + '/state'

/** The explicit Open Design Control Key configuration route. */
const CONTROL_KEY_PATH = PREFIX + '/opendesign-key'

/** Header required on mutation requests so cross-origin forms cannot trigger them. */
const ACTION_HEADER = 'x-provider-usage-action'

/** Action header value for Control Key mutations. */
const ACTION_VALUE = 'opendesign-key'

/** Maximum request body accepted by a mutation route. */
const BODY_LIMIT = 4096

/**
 * Read and parse one small JSON request body.
 * @param {import('node:http').IncomingMessage} req - request.
 * @returns {Promise<unknown>} parsed JSON, or undefined for malformed/oversized input.
 */
async function readJsonBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buffer.length
    if (total > BODY_LIMIT) return undefined
    chunks.push(buffer)
  }
  if (total === 0) return undefined
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return undefined
  }
}

/**
 * Register the plugin's routes on the shared webserver.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {ReturnType<import('./usage.js').createUsageService>} service - usage service.
 * @returns {Array<() => void>} disposers.
 */
export function registerRoutes(ctx, service) {
  return [
    ctx.webServer.register({
      kind: 'prefix',
      path: PREFIX,
      handler: (req, res) => {
        handle(ctx, service, req, res).catch(error => {
          try {
            writeJson(res, 500, { ok: false, error: { code: 'internal', message: error instanceof Error ? error.message : String(error) } })
          } catch {
            // The response may already be closed.
          }
        })
      },
    }),
  ]
}

/**
 * Answer one request.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {ReturnType<import('./usage.js').createUsageService>} service - usage service.
 * @param {import('node:http').IncomingMessage} req - request.
 * @param {import('node:http').ServerResponse} res - response.
 * @returns {Promise<void>} completion.
 */
async function handle(ctx, service, req, res) {
  if (!isTrustedRequest(req)) {
    writeJson(res, 403, { ok: false, error: { code: 'forbidden', message: 'provider usage is served to local and private-network peers only' } })
    return
  }
  let url
  try {
    url = new URL(req.url === undefined ? '/' : req.url, 'http://localhost')
  } catch {
    writeJson(res, 400, { ok: false, error: { code: 'request', message: 'malformed request target' } })
    return
  }
  if (url.pathname === CONTROL_KEY_PATH) {
    await handleControlKey(ctx, service, req, res)
    return
  }
  if (url.pathname !== STATE_PATH && url.pathname !== PREFIX) {
    writeJson(res, 404, { ok: false, error: { code: 'not-found', message: 'no such route' } })
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    writeJson(res, 405, { ok: false, error: { code: 'method', message: 'read-only route' } })
    return
  }
  let value
  try {
    value = await service.state({ force: url.searchParams.has('refresh') })
  } catch (error) {
    ctx.logger.warn('provider-usage: snapshot failed: ' + (error instanceof Error ? error.message : String(error)))
    writeJson(res, 200, { ok: false, error: { code: 'internal', message: error instanceof Error ? error.message : String(error) } })
    return
  }
  writeJson(res, 200, { ok: true, value })
}

/**
 * Answer the Open Design Control Key configuration route.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {ReturnType<import('./usage.js').createUsageService>} service - usage service.
 * @param {import('node:http').IncomingMessage} req - request.
 * @param {import('node:http').ServerResponse} res - response.
 * @returns {Promise<void>} completion.
 */
async function handleControlKey(ctx, service, req, res) {
  const method = req.method === undefined ? 'GET' : req.method
  if (method === 'GET' || method === 'HEAD') {
    const status = await service.controlKeyStatus()
    writeJson(res, 200, { ok: true, value: status })
    return
  }
  if (method !== 'POST' && method !== 'DELETE') {
    writeJson(res, 405, { ok: false, error: { code: 'method', message: 'Control Key accepts GET, POST, or DELETE' } })
    return
  }
  if (String(req.headers[ACTION_HEADER] ?? '') !== ACTION_VALUE) {
    writeJson(res, 403, { ok: false, error: { code: 'forbidden', message: 'missing action header' } })
    return
  }
  if (method === 'DELETE') {
    const result = await service.clearControlKey()
    if (result.ok !== true) {
      const code = typeof result.reason === 'string' ? result.reason : 'write-failed'
      writeJson(res, 200, { ok: false, error: { code, message: 'could not clear the Open Design Control Key' } })
      return
    }
    writeJson(res, 200, { ok: true, value: result.status })
    return
  }
  let body
  try {
    body = await readJsonBody(req)
  } catch {
    body = undefined
  }
  const key = typeof body === 'object' && body !== null && !Array.isArray(body) ? body.key : undefined
  const result = await service.setControlKey(key)
  if (result.ok !== true) {
    const code = typeof result.reason === 'string' ? result.reason : 'write-failed'
    writeJson(res, 200, { ok: false, error: { code, message: 'could not save the Open Design Control Key' } })
    return
  }
  writeJson(res, 200, { ok: true, value: result.status })
}
