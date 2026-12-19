import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { seal, unseal, verifyProvider, providerURL } from '../src/services/providers.js';

test('encrypted credentials resist substitution, tampering and key changes', () => {
  const identity = { owner: 'one', provider: 'github', host: '' };
  const key = randomBytes(32),
    value = randomBytes(32).toString('hex');
  const record = { ...identity, encrypted: seal(value, key, identity) };
  assert.ok(unseal(record, key) === value);
  assert.notEqual(record.encrypted, seal(value, key, identity));
  assert.throws(() => unseal({ ...record, owner: 'two' }, key));
  assert.throws(() => unseal({ ...record, provider: 'render' }, key));
  assert.throws(() => unseal({ ...record, encrypted: record.encrypted.slice(8) }, key));
  assert.throws(() => unseal(record, randomBytes(32)));
});
for (const host of [
  'bad.example',
  'a.upstash.io.example',
  'localhost',
  'https://db.upstash.io',
  'user@db.upstash.io',
  'db.upstash.io/path',
  'db.upstash.io:8000',
]) {
  test('rejects invalid Redis hostname ' + host, () => assert.throws(() => providerURL('redis', host)));
}
for (const [provider, body] of Object.entries({
  vercel: { user: { id: 'a' } },
  supabase: [],
  redis: { result: 'PONG' },
  github: { login: 'a', id: 1 },
  render: [],
})) {
  test(provider + ' requires valid success responses', async () => {
    const host = provider === 'redis' ? 'db.upstash.io' : '';
    const token = randomBytes(24).toString('hex');
    for (const [statusCode, result, expected] of [
      [200, JSON.stringify(body), true],
      [200, '{}', false],
      [302, '', false],
      [403, '', false],
      [200, 'invalid', false],
    ]) {
      const valid = await verifyProvider(provider, host, token, async (url, options) => {
        assert.equal(url.protocol, 'https:');
        assert.ok(options.headers.Authorization === 'Bearer ' + token);
        return { statusCode, body: result };
      });
      assert.equal(valid, expected);
    }
  });
}
