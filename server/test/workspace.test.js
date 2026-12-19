import { createMonitor } from '../src/services/monitoring.js';
import { HealthCheck } from '../src/models/HealthCheck.js';
import { resumeCleanup } from '../src/services/projects.js';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import mongoose from 'mongoose';
import { temporaryDatabase } from '../scripts/temporaryDatabase.js';
import { createApp } from '../src/app.js';
import { Project } from '../src/models/Project.js';

const origin = 'http://localhost:5173';
const secret = randomBytes(48).toString('hex');
const targets = [];
let userId;
let result;
const providerKey = randomBytes(32);
let providerResult;
const app = createApp(
  { origin, secret, secure: false },
  {
    integrationKey: providerKey,
    providerRequest: async () => providerResult,
    targets,
    observe: async () => result,
  },
);
let db, alice, bob;
async function login(name) {
  const agent = request.agent(app);
  const registration = await agent
    .post('/api/v1/auth/register')
    .set('Origin', origin)
    .send({
      email: name + '@example.org',
      name,
      password: randomBytes(20).toString('hex'),
    })
    .expect(201);
  if (name === 'Alice') userId = registration.body.user.id;
  return (method, path, data) => {
    const query = agent[method]('/api/v1' + path).set('Origin', origin);
    return data ? query.send(data) : query;
  };
}
before(async () => {
  db = await temporaryDatabase();
  await mongoose.connect(db.getUri('workspace'));
  await Project.init();
  alice = await login('Alice');
  bob = await login('Bob');
});
after(async () => {
  await mongoose.disconnect();
  await db?.stop();
});
async function create(name) {
  const result = await alice('post', '/projects', { name }).expect(201);
  return '/projects/' + result.body.project._id;
}
test('owner isolation, duplicate prevention, search, pagination and cleanup', async () => {
  const path = await create('Product [v1]');
  await alice('post', '/projects', { name: ' product [V1] ' }).expect(409);
  await bob('get', path).expect(404);
  await bob('patch', path, { name: 'Taken' }).expect(404);
  await bob('delete', path).expect(404);
  await bob('post', '/projects', { name: 'Product [v1]' }).expect(201);
  const page = await alice('get', '/projects?search=%5Bv1%5D&limit=1').expect(200);
  assert.equal(page.body.total, 1);
  await alice('patch', path, { name: 'New name', framework: 'React' }).expect(200);
  assert.equal((await alice('get', path)).body.project.name, 'New name');
  await alice('delete', path).expect(204);
  await alice('get', path).expect(404);
});
for (const route of [
  'projects',
  'dashboard',
  'monitoring',
  'incidents',
  'deployments',
  'integrations',
]) {
  test(route + ' requires a verified session', () =>
    request(app)
      .get('/api/v1/' + route)
      .expect(401),
  );
}
for (const [key, value] of Object.entries({
  owner: 'other',
  name: { $ne: null },
  repositoryUrl: 'javascript:alert(1)',
  environments: [],
  description: 'a'.repeat(501),
  framework: 123,
})) {
  test('rejects invalid project ' + key, () =>
    alice('post', '/projects', { name: 'Reject me', [key]: value }).expect(400),
  );
}
test('pagination and identifiers must be valid', async () => {
  await alice('get', '/projects?limit=51').expect(400);
  await alice('get', '/projects/bad').expect(400);
});
async function setup(name) {
  const path = await create(name);
  const result = await alice('post', path + '/environments', {
    name: 'Production',
    type: 'production',
    branch: 'main',
  }).expect(201);
  const env = result.body.project.environments[0];
  return { path, env, envPath: path + '/environments/' + env._id };
}
test('nested environments and services preserve ownership and uniqueness', async () => {
  const { path, envPath } = await setup('Nested');
  await alice('post', path + '/environments', { name: 'production', type: 'custom' }).expect(409);
  await alice('patch', envPath, { branch: 'release' }).expect(200);
  await bob('post', envPath + '/services', { name: 'Hidden', type: 'frontend' }).expect(404);
  await alice('post', envPath + '/services', {
    name: 'Bad',
    type: 'backend',
    monitoringEnabled: true,
    monitorTargetId: 'https://example.org',
  }).expect(400);
  const result = await alice('post', envPath + '/services', {
    name: 'API',
    type: 'backend',
  }).expect(201);
  const service = envPath + '/services/' + result.body.project.environments[0].services[0]._id;
  await alice('patch', service, { name: 'Web' }).expect(200);
  await bob('delete', service).expect(404);
  await alice('delete', service).expect(204);
  await alice('delete', envPath).expect(204);
  assert.deepEqual((await alice('get', path)).body.project.environments, []);
});
test('manual deployment lifecycle, history, filtering and deletion', async () => {
  const { path, env, envPath } = await setup('Lifecycle');
  const route = path + '/deployments';
  await bob('post', route, { environmentId: env._id }).expect(404);
  const {
    body: { deployment },
  } = await alice('post', route, { environmentId: env._id, version: 'v1' }).expect(201);
  assert.equal(deployment.source, 'manual');
  const url = '/deployments/' + deployment._id;
  await bob('get', url).expect(404);
  await bob('patch', url + '/status', { status: 'running' }).expect(404);
  await alice('patch', url + '/status', { status: 'success' }).expect(400);
  await alice('patch', url + '/status', { status: 'running' }).expect(200);
  await alice('patch', url + '/status', { status: 'success' }).expect(200);
  await alice('patch', url + '/status', { status: 'failed' }).expect(400);
  await alice('delete', envPath).expect(204);
  const completed = (await alice('get', route + '?status=success')).body.items[0];
  assert.equal(completed.environmentName, 'Production');
  assert.equal(completed.history.length, 3);
  assert.ok(completed.finishedAt >= completed.startedAt);
  await alice('delete', path).expect(204);
  await alice('get', url).expect(404);
});
test('new workspace metrics distinguish unavailable samples from zero', async () => {
  const data = (await bob('get', '/dashboard').expect(200)).body;
  assert.equal(data.health.unmonitored, 1);
  assert.equal(data.total, 1);
  assert.equal(data.stats.uptime, null);
  assert.equal(data.stats.responseTimeMs, null);
  assert.equal(data.active, 0);
});
test('monitor sweep, downtime, recovery, cooldown, history, analytics and tenant isolation', async () => {
  const { path, envPath } = await setup('Monitor');
  targets.push({ owner: userId, id: 'api', label: 'API', url: 'https://example.org' });
  const added = await alice('post', envPath + '/services', {
    name: 'API',
    type: 'backend',
    monitoringEnabled: true,
    monitorTargetId: 'api',
  }).expect(201);
  const serviceId = added.body.project.environments[0].services[0]._id;
  const health = async () => (await alice('get', path).expect(200)).body.project.health;
  assert.equal(await health(), 'unknown');
  result = { status: 'down', statusCode: 503, errorCategory: 'HTTP', responseTimeMs: 12 };
  await bob('post', path + '/health/check', { serviceId }).expect(404);
  await alice('post', path + '/health/check', { serviceId, url: 'https://example.org' }).expect(
    400,
  );
  await alice('post', path + '/health/check', { serviceId }).expect(200);
  await alice('post', path + '/health/check', { serviceId }).expect(429);
  await app.locals.monitor.tick();
  assert.equal(await health(), 'down');
  const incidents = await alice('get', '/incidents?status=open').expect(200);
  assert.equal(incidents.body.total, 1);
  const first = incidents.body.items[0];
  assert.equal(first.incident.failedChecks, 2);
  assert.equal((await alice('get', '/dashboard')).body.health.down, 1);
  assert.equal((await bob('get', '/incidents')).body.total, 0);
  await bob('get', '/incidents/' + first._id).expect(404);
  await bob('get', path + '/analytics').expect(404);
  await bob('get', path + '/health').expect(404);
  result = { status: 'up', statusCode: 200, responseTimeMs: 75 };
  await app.locals.monitor.tick();
  assert.equal(await health(), 'healthy');
  const closed = (await alice('get', '/incidents/' + first._id)).body.incident.incident;
  assert.equal(closed.status, 'resolved');
  assert.ok(closed.durationMs >= 0);
  for (const range of ['24h', '7d', '30d']) {
    const stats = (await alice('get', path + '/analytics?range=' + range).expect(200)).body;
    assert.equal(stats.uptime, 33.33);
    assert.equal(stats.responseTimeMs, 75);
    assert.equal(stats.count, 3);
  }
  await alice('get', path + '/analytics?range=all').expect(400);
  result = { status: 'down', errorCategory: 'Timeout' };
  await app.locals.monitor.tick();
  await alice('patch', envPath + '/services/' + serviceId, { monitoringEnabled: false }).expect(
    200,
  );
  assert.equal((await alice('get', path + '/incidents?status=retired')).body.total, 1);
  await alice('delete', path).expect(204);
  assert.equal((await alice('get', '/incidents')).body.total, 0);
});
test('provider checks only store verified encrypted credentials for the current user', async () => {
  const token = randomBytes(24).toString('hex');
  const path = '/integrations/github';
  const { Integration } = await import('../src/models/Integration.js');
  providerResult = { statusCode: 401 };
  await alice('post', path, { token }).expect(422);
  assert.equal(await Integration.countDocuments(), 0);
  providerResult = { statusCode: 200, body: JSON.stringify({ login: 'test', id: 12 }) };
  await alice('post', path, { token }).expect(204);
  const stored = await Integration.findOne({ owner: userId }).select('+encrypted').lean();
  assert.ok(stored.encrypted && !JSON.stringify(stored).includes(token));
  const { body } = await alice('get', '/integrations').expect(200);
  assert.equal(body.items.length, 5);
  assert.equal(body.items.find((i) => i.id === 'github').status, 'connected');
  assert.ok(
    !JSON.stringify(body).includes(token) && !JSON.stringify(body).includes(stored.encrypted),
  );
  await bob('post', path + '/verify', {}).expect(404);
  await bob('delete', path).expect(204);
  providerResult = { statusCode: 403 };
  await alice('post', path + '/verify', {}).expect(204);
  assert.equal(
    (await alice('get', '/integrations')).body.items.find((i) => i.id === 'github').status,
    'connection error',
  );
  await alice('delete', path).expect(204);
  assert.equal(await Integration.countDocuments(), 0);
});
for (const method of ['patch', 'delete', 'post']) {
  test('rejects missing and cross-site origins on ' + method, async () => {
    const path = '/api/v1/projects';
    await request(app)[method](path).send({}).expect(403);
    await request(app)[method](path).set('Origin', 'https://example.org').send({}).expect(403);
  });
}
test('removal during an in-flight probe cannot create orphaned health records', async () => {
  const { path, envPath } = await setup('Concurrency');
  const target = { owner: userId, id: 'concurrency', label: 'Concurrency' };
  targets.push(target);
  const result = await alice('post', envPath + '/services', {
    name: 'API',
    type: 'backend',
    monitoringEnabled: true,
    monitorTargetId: target.id,
  }).expect(201);
  const p = result.body.project;
  const serviceId = p.environments[0].services[0]._id;
  const started = Promise.withResolvers(),
    finish = Promise.withResolvers();
  const monitor = createMonitor({
    targets,
    observe: () => {
      started.resolve();
      return finish.promise;
    },
  });
  const task = monitor.run(userId, p._id, serviceId);
  await started.promise;
  await assert.rejects(monitor.run(userId, p._id, serviceId, false), { status: 429 });
  await alice('delete', path).expect(204);
  finish.resolve({ status: 'up', statusCode: 200, responseTimeMs: 1 });
  await assert.rejects(task, { status: 404 });
  assert.equal(await HealthCheck.countDocuments({ project: p._id }), 0);
});
test('interrupted deletion is repeatable and recovered on startup', async () => {
  const { path, env } = await setup('Interrupted');
  const { body } = await alice('post', path + '/deployments', { environmentId: env._id }).expect(
    201,
  );
  await Project.updateOne({ _id: body.deployment.project }, { $set: { deleting: true } });
  await alice('get', path).expect(404);
  await resumeCleanup();
  await resumeCleanup();
  await alice('get', '/deployments/' + body.deployment._id).expect(404);
  assert.equal(await Project.countDocuments({ _id: body.deployment.project }), 0);
});
test('deployment timestamps, restricted links and sources are validated', async () => {
  const { path, env } = await setup('Deployment validation');
  for (const item of [
    { finishedAt: 'invalid', status: 'success' },
    { deploymentUrl: 'https://127.0.0.1' },
    { startedAt: '2020-01-01', finishedAt: '2019-01-01', status: 'failed' },
    { source: 'github' },
    { commitHash: 'not-a-commit' },
  ]) {
    await alice('post', path + '/deployments', { environmentId: env._id, ...item }).expect(400);
  }
  await alice('post', path + '/deployments', { environmentId: env._id, status: 'failed' }).expect(
    201,
  );
  const list = (await alice('get', path + '/deployments?status=failed&range=24h')).body;
  assert.equal(list.total, 1);
  assert.equal((await alice('get', '/dashboard')).body.failures, 1);
});
test(
  'scheduled checks wait for capacity while a manual check occupies a slot',
  { timeout: 10000 },
  async () => {
    const target = { id: 'overlap', owner: userId };
    const project = await Project.create({
      owner: userId,
      name: 'Overlap',
      normalizedName: 'overlap',
      environments: [
        {
          name: 'Production',
          type: 'production',
          services: Array.from({ length: 6 }, (_, i) => ({
            name: 'Service ' + i,
            type: 'backend',
            monitoringEnabled: true,
            monitorTargetId: target.id,
            monitoringSince: new Date(),
          })),
        },
      ],
    });
    const service = project.environments[0].services[0];
    const started = Promise.withResolvers();
    const finish = Promise.withResolvers();
    let calls = 0,
      concurrent = 0,
      peak = 0;
    const monitor = createMonitor({
      targets: [target],
      observe: async () => {
        peak = Math.max(peak, ++concurrent);
        if (++calls === 1) {
          started.resolve();
          await finish.promise;
        } else {
          await new Promise((resolve) => setTimeout(resolve, 30));
        }
        concurrent--;
        return { status: 'up', statusCode: 200, responseTimeMs: 1 };
      },
    });
    const manual = monitor.run(userId, project.id, service.id);
    await started.promise;
    try {
      await monitor.tick();
    } finally {
      finish.resolve();
      await manual;
    }
    assert.ok(peak <= 3);
    assert.equal(calls, 6);
    assert.equal((await HealthCheck.distinct('serviceId', { project: project._id })).length, 6);
    await alice('delete', '/projects/' + project.id).expect(204);
  },
);

test('unavailable targets can be kept or disabled without weakening assignment checks', async () => {
  const { path, envPath } = await setup('Target configuration');
  targets.push({ id: 'temporary', owner: userId });
  const created = await alice('post', envPath + '/services', {
    name: 'API',
    type: 'backend',
    monitoringEnabled: true,
    monitorTargetId: 'temporary',
  }).expect(201);
  targets.pop();
  const route = envPath + '/services/' + created.body.project.environments[0].services[0]._id;
  const renamed = await alice('patch', route, { name: 'Renamed' }).expect(200);
  assert.equal(renamed.body.project.environments[0].services[0].monitoringEnabled, true);
  await alice('patch', route, { monitoringEnabled: false, monitorTargetId: false }).expect(400);
  await alice('patch', route, { monitoringEnabled: false }).expect(200);
  await alice('patch', route, { monitoringEnabled: true }).expect(400);
  await alice('delete', path).expect(204);
});

test('invalid deployment field types, impossible dates and unsupported ranges are rejected', async () => {
  const { path, env } = await setup('Strict deployment input');
  const route = path + '/deployments';
  for (const data of [
    { branch: false },
    { version: null },
    { commitHash: null },
    { deploymentUrl: null },
    { status: null },
    { startedAt: 0 },
    { finishedAt: false },
    { startedAt: '2025-02-29T16:00:00Z' },
    { finishedAt: '12/31/2020' },
  ]) {
    await alice('post', route, { environmentId: env._id, status: 'success', ...data }).expect(400);
  }
  await alice('get', route + '?range=48h').expect(400);
  assert.equal((await alice('get', route)).body.total, 0);
  await alice('post', route, {
    environmentId: env._id,
    status: 'success',
    startedAt: '2024-02-29T23:00:00+05:30',
    finishedAt: '2024-02-29T18:00:00.000Z',
  }).expect(201);
  await alice('delete', path).expect(204);
});
