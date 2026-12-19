import ipaddr from 'ipaddr.js';

// Maximum trusted right-to-left hops in Render mode:
// i=0 (container socket) + up to 3 upstream proxies (e.g. Render LBs + Cloudflare edge).
export const MAX_RENDER_PROXY_HOPS = 4;

// Official Cloudflare IPv4 and IPv6 ranges (https://www.cloudflare.com/ips-v4 and ips-v6).
// Review periodically; an unlisted Cloudflare edge range fails safe by stopping traversal at that edge IP.
export const CLOUDFLARE_IPV4_CIDRS = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
];

export const CLOUDFLARE_IPV6_CIDRS = [
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
];

export const INTERNAL_PROXY_CIDRS = [
  '127.0.0.0/8',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '100.64.0.0/10',
  '169.254.0.0/16',
  '::1/128',
  'fc00::/7',
  'fe80::/10',
];

const parseCidrs = (list) => list.map((cidr) => ipaddr.parseCIDR(cidr));
const internalCidrs = parseCidrs(INTERNAL_PROXY_CIDRS);
const cloudflareCidrs = parseCidrs([...CLOUDFLARE_IPV4_CIDRS, ...CLOUDFLARE_IPV6_CIDRS]);

function matchesAny(parsed, cidrs) {
  const kind = parsed.kind();
  for (const [network, prefix] of cidrs) {
    if (network.kind() === kind && parsed.match(network, prefix)) return true;
  }
  return false;
}

function parseCanonicalIp(addr) {
  if (typeof addr !== 'string' || !ipaddr.isValid(addr)) return null;
  const parsed = ipaddr.parse(addr);
  return parsed.kind() === 'ipv6' && parsed.isIPv4MappedAddress()
    ? parsed.toIPv4Address()
    : parsed;
}

/**
 * Pure two-phase Render hop evaluator:
 * - Phase 1 (before Cloudflare): trusts internal Render hops (0..2) and transitions on Cloudflare (1..3).
 * - Phase 2 (after crossing Cloudflare): stops immediately for every subsequent entry.
 */
export function stepRenderTrust(addr, hopIndex, crossedEdge = false) {
  if (
    crossedEdge ||
    !Number.isInteger(hopIndex) ||
    hopIndex < 0 ||
    hopIndex >= MAX_RENDER_PROXY_HOPS
  ) {
    return { trusted: false, crossedEdge: true };
  }

  const parsed = parseCanonicalIp(addr);
  if (!parsed) return { trusted: false, crossedEdge: false };

  if (hopIndex === 0) {
    return { trusted: matchesAny(parsed, internalCidrs), crossedEdge: false };
  }

  if (matchesAny(parsed, cloudflareCidrs)) {
    return { trusted: true, crossedEdge: true };
  }

  // Internal/CGNAT hops are only valid before Cloudflare and never at hop 3.
  if (hopIndex < 3 && matchesAny(parsed, internalCidrs)) {
    return { trusted: true, crossedEdge: false };
  }

  return { trusted: false, crossedEdge: false };
}

export function isTrustedRenderProxy(addr, hopIndex, crossedEdge = false) {
  return stepRenderTrust(addr, hopIndex, crossedEdge).trusted;
}

export function parseForwardedFor(header) {
  if (typeof header !== 'string' || !header) return [];
  const parts = header.split(',');
  const list = [];
  for (let i = parts.length - 1; i >= 0; i--) {
    const entry = parts[i].trim();
    if (entry) list.push(entry);
  }
  return list;
}

export function evaluateRenderChain(addrs) {
  if (!Array.isArray(addrs) || !addrs.length) return { ip: undefined, ips: [] };
  let crossedEdge = false;
  let trustedEnd = 0;

  for (let i = 0; i < addrs.length - 1; i++) {
    const step = stepRenderTrust(addrs[i], i, crossedEdge);
    if (!step.trusted) {
      trustedEnd = i;
      return { ip: addrs[trustedEnd], ips: addrs.slice(1, trustedEnd + 1).reverse() };
    }
    crossedEdge = step.crossedEdge;
    trustedEnd = i + 1;
  }

  return { ip: addrs[trustedEnd], ips: addrs.slice(1, trustedEnd + 1).reverse() };
}

export function resolveRequestProxyChain(req) {
  const socketAddr = req.socket?.remoteAddress ?? req.connection?.remoteAddress;
  const xff = parseForwardedFor(req.headers?.['x-forwarded-for']);
  return evaluateRenderChain([socketAddr, ...xff]);
}

export function renderProxyMiddleware() {
  return (req, _res, next) => {
    const resolved = resolveRequestProxyChain(req);
    Object.defineProperties(req, {
      ip: { configurable: true, enumerable: true, get: () => resolved.ip },
      ips: { configurable: true, enumerable: true, get: () => resolved.ips.slice() },
    });
    next();
  };
}

export function createRenderTrustProxy() {
  // Express proxy-addr executes synchronously from hop 0 upward; fail closed if called out of sequence.
  let crossedEdge = false;
  let expectedHop = 0;
  function renderTrustProxy(addr, hopIndex) {
    if (hopIndex === 0) {
      crossedEdge = false;
      expectedHop = 1;
    } else if (hopIndex !== expectedHop) {
      crossedEdge = true;
      return false;
    } else {
      expectedHop = hopIndex + 1;
    }
    const step = stepRenderTrust(addr, hopIndex, crossedEdge);
    crossedEdge = step.crossedEdge;
    return step.trusted;
  }
  renderTrustProxy.isRenderProxy = true;
  return renderTrustProxy;
}
