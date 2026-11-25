/**
 * Trust fence for the plugin's routes: the summarized usage is a read-only,
 * low-sensitivity view of the user's own subscriptions, so it is served to
 * loopback peers and to private-network peers (LAN, Tailscale, WSL), which is
 * how this GUI is normally reached. Public peers get nothing.
 * @module @local/dsh-provider-usage/host/access
 */

/**
 * Whether an IPv4/IPv6 literal belongs to a private range.
 * @param {string} address - socket remote address.
 * @returns {boolean} true for RFC1918, CGNAT/Tailscale, and ULA ranges.
 */
function isPrivateAddress(address) {
  if (address.startsWith('10.')) return true
  if (address.startsWith('192.168.')) return true
  if (address.startsWith('169.254.')) return true
  // RFC1918 172.16.0.0/12
  const match = /^172\.(\d{1,3})\./.exec(address)
  if (match !== null) {
    const second = Number(match[1])
    if (second >= 16 && second <= 31) return true
  }
  // CGNAT 100.64.0.0/10, the range Tailscale hands out.
  const cgnat = /^100\.(\d{1,3})\./.exec(address)
  if (cgnat !== null) {
    const second = Number(cgnat[1])
    if (second >= 64 && second <= 127) return true
  }
  // Unique local addresses fc00::/7.
  return /^f[cd][0-9a-f]{2}:/i.test(address)
}

/**
 * Whether one request arrived from a peer this plugin serves.
 * @param {import('node:http').IncomingMessage} req - incoming request.
 * @returns {boolean} true for loopback and private-network peers.
 */
export function isTrustedRequest(req) {
  const address = req.socket?.remoteAddress ?? ''
  if (address === '') return false
  if (address === '::1') return true
  const ipv4 = address.startsWith('::ffff:') ? address.slice('::ffff:'.length) : address
  if (ipv4.startsWith('127.')) return true
  if (isPrivateAddress(ipv4)) return true
  // IPv6 mapped private forms such as ::ffff:192.168.1.5 are unwrapped above.
  return false
}
