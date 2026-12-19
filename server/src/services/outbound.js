import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { link } from '../http.js';

export function publicAddress(value) {
  if (!isIP(value)) return false;
  const address = ipaddr.parse(value);
  if (address.range() !== 'unicast') return false;
  // Accept globally routable IPv6 only. Exclude translation and special-use prefixes.
  if (address.kind() === 'ipv6')
    return (
      address.match(ipaddr.parse('2000::'), 3) &&
      !address.match(ipaddr.parse('2001::'), 23) &&
      !address.match(ipaddr.parse('2002::'), 16)
    );
  return !address.match(ipaddr.parse('192.0.0.0'), 24);
}

export function endpoint(raw) {
  const url = new URL(link(raw));
  return url;
}

// Never follow redirects or reuse a socket. Pin the checked DNS address while
// keeping the original hostname for the TLS identity and Host header.
export async function outbound(
  url,
  { headers = {}, readBody = false, resolve = lookup, timeout = 5000 } = {},
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const { signal } = controller;
  try {
    const records = await Promise.race([
      resolve(url.hostname, { all: true, verbatim: true }),
      new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
      ),
    ]);
    if (!records.length || !records.every((r) => publicAddress(r.address)))
      throw new Error('Blocked destination', { cause: 'blocked' });
    const address = records.find((r) => r.family === 4) || records[0];
    return await new Promise((accept, reject) => {
      const req = request(
        url,
        {
          signal,
          agent: false,
          autoSelectFamily: false,
          headers,
          servername: url.hostname,
          lookup: (_host, _opts, cb) => cb(null, address.address, address.family),
        },
        (response) => {
          const statusCode = response.statusCode;
          if (!readBody || statusCode < 200 || statusCode >= 300) {
            response.destroy();
            accept({ statusCode });
            return;
          }
          let length = 0;
          const chunks = [];
          response.on('error', reject);
          response.on('data', (chunk) => {
            length += chunk.length;
            if (length > 512 * 1024) response.destroy(new Error('Oversized response'));
            else chunks.push(chunk);
          });
          response.on('end', () => accept({ statusCode, body: Buffer.concat(chunks).toString() }));
        },
      );
      req.on('error', reject);
      req.end();
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function probe(target, send = outbound) {
  const start = performance.now();
  try {
    const { statusCode } = await send(endpoint(target.url));
    const responseTimeMs = Math.round(performance.now() - start);
    const ok = target.expected
      ? target.expected.includes(statusCode)
      : statusCode >= 200 && statusCode < 300;
    return {
      status: ok ? (responseTimeMs > 1000 ? 'degraded' : 'up') : 'down',
      responseTimeMs,
      statusCode,
      errorCategory: ok ? null : 'HTTP',
    };
  } catch (error) {
    if (error.cause === 'blocked') throw error;
    return {
      status: 'down',
      responseTimeMs: null,
      statusCode: null,
      errorCategory: error.name === 'AbortError' ? 'Timeout' : 'Connection',
    };
  }
}
