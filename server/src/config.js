import { endpoint } from './services/outbound.js';
import { createRenderTrustProxy } from './proxy.js';

export function readTargets(raw) {
  if (!raw) return [];
  try {
    const targets = JSON.parse(raw),
      keys = new Set();
    if (!Array.isArray(targets) || targets.length > 100) throw new Error();
    for (const target of targets) {
      const { owner, id, label, url, expected } = target;
      if (
        typeof owner !== 'string' ||
        !/^[a-f0-9]{24}$/.test(owner) ||
        typeof id !== 'string' ||
        !/^[a-z0-9_-]{1,60}$/.test(id) ||
        typeof label !== 'string' ||
        !label.trim() ||
        label.length > 80 ||
        keys.has(owner + id) ||
        (expected !== undefined &&
          (!Array.isArray(expected) ||
            !expected.length ||
            !expected.every((n) => Number.isInteger(n) && n >= 200 && n < 300)))
      )
        throw new Error();
      endpoint(url);
      keys.add(owner + id);
    }
    return targets;
  } catch {
    throw new Error(
      'Invalid MONITOR_TARGETS configuration. Check owner IDs, HTTPS endpoints and labels.',
    );
  }
}
export function readConfig(env) {
  const { MONGODB_URI, JWT_SECRET, CLIENT_ORIGIN, NODE_ENV, PORT = '5000' } = env;
  if (!/^mongodb(?:\+srv)?:\/\/[^/]+\/[^/?]+(?:\?.*)?$/.test(MONGODB_URI ?? '')) {
    throw new Error('Set MONGODB_URI with a database name in server/.env.');
  }
  if (!JWT_SECRET || JWT_SECRET.trim().length < 32) {
    throw new Error('Set JWT_SECRET to a random value of at least 32 characters.');
  }
  if (!/^\d+$/.test(PORT) || Number(PORT) < 1 || Number(PORT) > 65535) {
    throw new Error('PORT must be between 1 and 65535.');
  }
  const production = NODE_ENV === 'production';
  const origin = URL.parse(CLIENT_ORIGIN);
  if (
    !origin ||
    !['http:', 'https:'].includes(origin.protocol) ||
    origin.origin !== CLIENT_ORIGIN ||
    (production && origin.protocol !== 'https:')
  ) {
    throw new Error(
      'Set CLIENT_ORIGIN to an exact origin without a trailing slash. Production requires HTTPS.',
    );
  }
  if (
    env.INTEGRATION_KEY &&
    (!/^[a-f0-9]{64}$/i.test(env.INTEGRATION_KEY) || env.INTEGRATION_KEY === JWT_SECRET)
  ) {
    throw new Error('INTEGRATION_KEY must be a separate random 32-byte hex key.');
  }
  const trustLoopbackProxy = production && env.TRUST_LOOPBACK_PROXY === 'true';
  const rawTrustProxy = env.TRUST_PROXY?.trim() ?? '';
  if (
    rawTrustProxy &&
    rawTrustProxy !== 'loopback' &&
    rawTrustProxy !== 'render' &&
    !/^[1-5]$/.test(rawTrustProxy)
  ) {
    throw new Error('TRUST_PROXY must be "loopback", "render" or an integer between 1 and 5.');
  }
  if (env.TRUST_LOOPBACK_PROXY === 'true' && rawTrustProxy && rawTrustProxy !== 'loopback') {
    throw new Error('TRUST_LOOPBACK_PROXY cannot be combined with TRUST_PROXY=' + rawTrustProxy + '.');
  }
  const trustProxy = !production
    ? false
    : rawTrustProxy === 'loopback' || trustLoopbackProxy
      ? 'loopback'
      : rawTrustProxy === 'render'
        ? createRenderTrustProxy()
        : rawTrustProxy
          ? Number(rawTrustProxy)
          : false;
  return {
    trustLoopbackProxy,
    trustProxy,
    integrationKey: env.INTEGRATION_KEY ? Buffer.from(env.INTEGRATION_KEY, 'hex') : null,
    targets: readTargets(env.MONITOR_TARGETS),
    mongoUri: MONGODB_URI,
    port: Number(PORT),
    auth: { secret: JWT_SECRET, origin: origin.origin, secure: production },
  };
}
