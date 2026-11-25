/**
 * Shared scalar helpers for the usage normalizers.
 * @module @local/dsh-provider-usage/host/values
 */

/**
 * Coerce a finite number from a JSON number or numeric string.
 * @param {unknown} value - candidate.
 * @returns {number | undefined} the number, or undefined.
 */
export function numberOr(value) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof number === 'number' && Number.isFinite(number) ? number : undefined
}

/**
 * Parse an ISO timestamp or epoch milliseconds.
 * @param {unknown} value - candidate.
 * @returns {number | undefined} epoch milliseconds.
 */
export function timeOr(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

/**
 * ISO text for an epoch instant.
 * @param {number | undefined} value - epoch milliseconds.
 * @returns {string | undefined} ISO text.
 */
export function isoOr(value) {
  return value === undefined ? undefined : new Date(value).toISOString()
}

/**
 * Clamp a percentage into 0..100.
 * @param {number} value - raw percentage.
 * @returns {number} clamped value.
 */
export function percentOf(value) {
  if (!Number.isFinite(value)) return 0
  if (value < 0) return 0
  if (value > 100) return 100
  return value
}

/**
 * Round to a fixed number of decimals.
 * @param {number} value - raw value.
 * @param {number} decimals - decimal count.
 * @returns {number} rounded value.
 */
export function round(value, decimals) {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

/**
 * Extrapolate a window's end-of-window percentage from its elapsed share.
 * @param {number} percent - used percentage.
 * @param {number | undefined} start - window start.
 * @param {number | undefined} end - window end.
 * @param {number} now - current epoch milliseconds.
 * @returns {{ percent: number } | undefined} the projection.
 */
export function projectWindow(percent, start, end, now) {
  if (start === undefined || end === undefined) return undefined
  const total = end - start
  if (!(total > 0)) return undefined
  const elapsed = Math.min(Math.max(now - start, 0), total)
  const share = elapsed / total
  if (share < 0.03 || share > 0.995) return undefined
  if (percent <= 0) return undefined
  return { percent: round(percent / share, 1) }
}
