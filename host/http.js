/**
 * Small HTTP helpers for the plugin's own routes and its outbound usage
 * probes: JSON writers, a typed upstream failure, and one bounded
 * authenticated GET.
 *
 * Outbound requests ask for identity encoding: the Host boots a proxy whose
 * undici wrapper can drop `content-encoding` and automatic decompression, so
 * a parsed body would arrive garbled otherwise (the same failure mode as
 * other plugins that share this Host proxy).
 * @module @local/dsh-provider-usage/host/http
 */

/** JSON response headers; usage data is never cached by the browser. */
const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
}

/** How long one outbound usage probe may take. */
export const DEFAULT_TIMEOUT_MS = 8_000

/** A provider refusal or transport failure, carrying a stable code. */
export class UpstreamError extends Error {
  /**
   * @param {string} code - stable code the browser half localizes.
   * @param {string} message - diagnostic text.
   * @param {number} [status] - upstream HTTP status, when one answered.
   */
  constructor(code, message, status) {
    super(message)
    this.name = 'UpstreamError'
    this.code = code
    this.status = status
  }
}

/**
 * Write one JSON response.
 * @param {import('node:http').ServerResponse} res - response.
 * @param {number} status - HTTP status.
 * @param {unknown} value - JSON value.
 */
export function writeJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, { ...JSON_HEADERS, 'content-length': String(Buffer.byteLength(body)) })
  res.end(body)
}

/**
 * Narrow a value to a plain JSON object.
 * @param {unknown} value - candidate.
 * @returns {Record<string, unknown> | undefined} the object, or undefined.
 */
export function asObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? /** @type {Record<string, unknown>} */ (value)
    : undefined
}

/**
 * Map an HTTP status onto the code the browser half knows.
 * @param {number} status - upstream status.
 * @returns {string} stable code.
 */
export function codeForStatus(status) {
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'not-found'
  if (status === 429) return 'rate-limited'
  if (status >= 500) return 'upstream'
  return 'http'
}

/**
 * GET one JSON document with explicit authorization and a hard timeout.
 * @param {string} url - absolute URL.
 * @param {{ headers?: Record<string, string>, timeoutMs?: number }} [options] - request options.
 * @returns {Promise<unknown>} the parsed body.
 * @throws {UpstreamError} on a non-2xx answer, an abort, or an unparsable body.
 */
export async function requestJson(url, options = {}) {
  const timeoutMs = Number.isFinite(options.timeoutMs) ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS
  const controller = new AbortController()
  const timer = setTimeout(() => { controller.abort() }, timeoutMs)
  let response
  try {
    response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        accept: 'application/json',
        'accept-encoding': 'identity',
        'user-agent': 'dsh-provider-usage/0.2.0',
        ...options.headers,
      },
    })
  } catch (error) {
    clearTimeout(timer)
    if (error instanceof Error && error.name === 'AbortError') {
      throw new UpstreamError('timeout', `${new URL(url).host} did not answer within ${timeoutMs} ms`)
    }
    throw new UpstreamError('network', `${new URL(url).host} is unreachable: ${error instanceof Error ? error.message : String(error)}`)
  }
  let text = ''
  try {
    text = await response.text()
  } catch (error) {
    clearTimeout(timer)
    if (error instanceof Error && error.name === 'AbortError') {
      throw new UpstreamError('timeout', `${new URL(url).host} did not answer within ${timeoutMs} ms`)
    }
    throw new UpstreamError('network', 'the response body could not be read')
  } finally {
    clearTimeout(timer)
  }
  let body
  try {
    body = text === '' ? null : JSON.parse(text)
  } catch {
    body = null
  }
  if (!response.ok) {
    throw new UpstreamError(codeForStatus(response.status), `${new URL(url).host} answered ${response.status}`, response.status)
  }
  if (body === null) {
    throw new UpstreamError('invalid-response', `${new URL(url).host} answered with a non-JSON body`, response.status)
  }
  return body
}
