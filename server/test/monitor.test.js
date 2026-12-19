import { healthSnapshot } from '../src/services/health.js';
import { Project } from '../src/models/Project.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { endpoint, publicAddress, outbound, probe } from '../src/services/outbound.js';
import { readTargets } from '../src/config.js';
import { rollup } from '../src/services/health.js';

for (const value of [
  '127.0.0.1',
  '169.254.169.254',
  '10.1.2.3',
  '172.16.0.1',
  '192.168.1.2',
  '100.64.1.1',
  '0.0.0.0',
  '::1',
  '::',
  'fe80::1',
  'fc00::1',
  '::ffff:10.1.2.3',
  '64:ff9b::7f00:1',
  '2002:7f00:1::',
  '2001:db8::1',
  '224.0.0.1',
  '192.0.2.2',
]) {
  test('blocks non-public address ' + value, () => assert.equal(publicAddress(value), false));
}
for (const value of [
  'http://example.com',
  'https://localhost',
  'https://localhost.local',
  'https://example.org:8443',
  'https://example.org?param=123',
  'https://127.1',
  'https://user@example.org',
  'https://[::1]/',
  'https://2130706433',
  'https://0x7f000001',
  'file:///test',
  'https://whatever.internal',
  'https://example.org/#',
  'https://example.org/?',
  'https:///example.org',
  'https://exa\nmple.org',
]) {
  test('rejects unsafe endpoint ' + value, () => assert.throws(() => endpoint(value)));
}
test('checks all DNS results before connecting', async () => {
  const url = endpoint('https://example.org');
  const resolve = async () => [
    { address: '1.1.1.1', family: 4 },
    { address: '::1', family: 6 },
  ];
  await assert.rejects(outbound(url, { resolve }), /Blocked/);
  assert.equal(publicAddress('1.1.1.1'), true);
  assert.equal(publicAddress('2606:4700:4700::1111'), true);
});
test('only well-formed server targets with an owner are accepted', () => {
  const item = {
    owner: 'a'.repeat(24),
    id: 'api',
    url: 'https://example.org/health',
    label: 'API',
  };
  assert.deepEqual(readTargets(JSON.stringify([item])), [item]);
  for (const change of [{ owner: '' }, { id: 'A B' }, { label: '' }, { expected: [301] }])
    assert.throws(() => readTargets(JSON.stringify([{ ...item, ...change }])));
  assert.throws(() => readTargets(JSON.stringify([item, item])));
});
for (const [statuses, expected] of [
  [[], 'unmonitored'],
  [['healthy', 'down'], 'down'],
  [['healthy', 'degraded'], 'degraded'],
  [['healthy', 'unknown'], 'unknown'],
  [['stale'], 'unknown'],
  [['disabled', 'healthy'], 'healthy'],
])
  test('health rollup ' + statuses.join(', '), () => assert.equal(rollup(statuses), expected));
for (const code of [200, 204, 301, 401, 500]) {
  test('HTTP classification ' + code, async () => {
    const observation = await probe({ url: 'https://example.org' }, async () => ({
      statusCode: code,
    }));
    assert.equal(observation.status, code < 300 ? 'up' : 'down');
  });
}
test('timeouts and connection errors have no fabricated duration', async () => {
  for (const name of ['AbortError', 'Error']) {
    const observation = await probe({ url: 'https://example.org' }, async () => {
      throw Object.assign(new Error(), { name });
    });
    assert.equal(observation.status, 'down');
    assert.equal(observation.responseTimeMs, null);
  }
});
test('production takes priority, old checks become stale, absent targets do not imply availability', () => {
  const owner = 'a'.repeat(24),
    now = Date.now();
  const targets = [{ owner, id: 'web' }];
  const service = {
    name: 'Web',
    type: 'frontend',
    monitorTargetId: 'web',
    monitoringEnabled: true,
    monitoringSince: new Date(now - 100),
  };
  const project = new Project({
    owner,
    environments: ['development', 'production'].map((type) => ({
      name: type,
      type,
      services: [service],
    })),
  });
  const latest = new Map(
    project.environments.map((e) => [
      e.services[0].id,
      { status: e.type === 'production' ? 'up' : 'down', checkedAt: new Date(now) },
    ]),
  );
  const p = healthSnapshot(project, latest, targets, now);
  assert.equal(p.health, 'healthy');
  assert.equal(p.environments[0].health, 'down');
  assert.equal(healthSnapshot(project, latest, targets, now + 901000).health, 'unknown');
  assert.equal(healthSnapshot(project, latest, [], now).health, 'unmonitored');
});
