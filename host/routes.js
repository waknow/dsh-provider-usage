/**
 * HTTP surface: one JSON envelope route family under `/provider-usage` that the
 * browser half polls. The browser half uses a document-relative path because
 * the GUI is served with `<base href="./">`.
 * @module @local/dsh-provider-usage/host/routes
 */

import { isTrustedRequest } from './access.js'
import { writeJson } from './http.js'

/** Route prefix owned by this plugin. */
const PREFIX = '/provider-usage'

/** The single read route. */
const STATE_PATH = PREFIX + '/state'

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
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    writeJson(res, 405, { ok: false, error: { code: 'method', message: 'read-only route' } })
    return
  }
  let url
  try {
    url = new URL(req.url === undefined ? '/' : req.url, 'http://localhost')
  } catch {
    writeJson(res, 400, { ok: false, error: { code: 'request', message: 'malformed request target' } })
    return
  }
  if (url.pathname !== STATE_PATH && url.pathname !== PREFIX) {
    writeJson(res, 404, { ok: false, error: { code: 'not-found', message: 'no such route' } })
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
