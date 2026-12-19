import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { check } from '../http.js';
import { outbound } from './outbound.js';

export const providers = {
  vercel: { name: 'Vercel', url: 'https://api.vercel.com/v2/user', valid: (r) => !!r.user?.id },
  supabase: {
    name: 'Supabase',
    url: 'https://api.supabase.com/v1/organizations',
    valid: Array.isArray,
  },
  redis: { name: 'Redis', valid: (r) => r.result === 'PONG' },
  github: { name: 'GitHub', url: 'https://api.github.com/user', valid: (r) => !!r.id && !!r.login },
  render: { name: 'Render', url: 'https://api.render.com/v1/services?limit=1', valid: Array.isArray },
};

export function providerURL(provider, host) {
  if (provider === 'redis') {
    check(
      typeof host === 'string' && /^[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})?\.upstash\.io$/.test(host),
      'Enter an Upstash REST hostname without a scheme or path.',
    );
    return new URL('https://' + host + '/ping');
  }
  check(!host, 'Unexpected provider host.');
  return new URL(providers[provider].url);
}

export async function verifyProvider(provider, host, token, send = outbound) {
  const url = providerURL(provider, host);
  try {
    const { statusCode, body } = await send(url, {
      readBody: true,
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/json',
        'User-Agent': 'DeployDesk',
      },
    });
    return statusCode === 200 && providers[provider].valid(JSON.parse(body));
  } catch {
    return false;
  }
}

function context({ owner, provider, host }) {
  return Buffer.from(JSON.stringify(['deploydesk-v1', String(owner), provider, host || '']));
}
export function seal(token, key, identity) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(context(identity));
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
}
export function unseal(record, key) {
  const bytes = Buffer.from(record.encrypted, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAAD(context(record));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
}
