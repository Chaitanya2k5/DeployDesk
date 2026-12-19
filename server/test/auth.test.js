import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { randomBytes, scryptSync } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { temporaryDatabase } from '../scripts/temporaryDatabase.js';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { readConfig } from '../src/config.js';
import { createRenderTrustProxy, evaluateRenderChain, isTrustedRenderProxy } from '../src/proxy.js';
import { hashPassword, matchesPassword } from '../src/password.js';

const origin = 'http://localhost:5173';
const secret = randomBytes(48).toString('hex');
let api;
const account = { name: 'Sam Riley', email: 'sam@example.com', password: 'test password 123' };
const post = (route, data) => api.post('/api/v1/auth/' + route).set('Origin', origin).send(data);
const me = cookie => api.get('/api/v1/auth/me').set('Cookie', cookie);
const cookieOf = response => response.headers['set-cookie'][0].split(';')[0];
let db;

before(async () => {
  db = await temporaryDatabase();
  await mongoose.connect(db.getUri('deploydesk_test'));
  await User.init();
});

beforeEach(() => {
  // Each test gets an independent rate-limit window.
  api = request(createApp({ secret, origin, secure: false }));
});

after(async () => {
  await mongoose.disconnect();
  await db?.stop();
});

test('startup requires a named database, strong secret and HTTPS production origin', () => {
  const env = { MONGODB_URI: 'mongodb+srv://example.invalid/demo', JWT_SECRET: secret, CLIENT_ORIGIN: origin };
  assert.throws(() => readConfig({ ...env, MONGODB_URI: 'mongodb://localhost/' }), /MONGODB_URI/);
  assert.throws(() => readConfig({ ...env, JWT_SECRET: 'short' }), /JWT_SECRET/);
  assert.throws(() => readConfig({ ...env, NODE_ENV: 'production' }), /HTTPS/);
  assert.equal(readConfig(env).port, 5000);
  assert.equal(readConfig({ ...env, TRUST_PROXY: '1' }).trustProxy, false);
  assert.equal(readConfig({ ...env, TRUST_PROXY: 'render' }).trustProxy, false);
  const renderCfg = readConfig({
    ...env,
    NODE_ENV: 'production',
    CLIENT_ORIGIN: 'https://example.com',
    TRUST_PROXY: 'render',
  });
  assert.equal(renderCfg.trustLoopbackProxy, false);
  assert.equal(typeof renderCfg.trustProxy, 'function');
  const hopCfg = readConfig({
    ...env,
    NODE_ENV: 'production',
    CLIENT_ORIGIN: 'https://example.com',
    TRUST_PROXY: '1',
  });
  assert.equal(hopCfg.trustLoopbackProxy, false);
  assert.equal(hopCfg.trustProxy, 1);
  const loopbackCfg = readConfig({
    ...env,
    NODE_ENV: 'production',
    CLIENT_ORIGIN: 'https://example.com',
    TRUST_LOOPBACK_PROXY: 'true',
  });
  assert.equal(loopbackCfg.trustLoopbackProxy, true);
  assert.equal(loopbackCfg.trustProxy, 'loopback');
  for (const invalid of ['true', '0', '6', '-1', 'all']) {
    assert.throws(() => readConfig({ ...env, TRUST_PROXY: invalid }), /TRUST_PROXY/);
  }
  for (const conflict of ['1', 'render']) {
    assert.throws(
      () =>
        readConfig({
          ...env,
          NODE_ENV: 'production',
          CLIENT_ORIGIN: 'https://example.com',
          TRUST_LOOPBACK_PROXY: 'true',
          TRUST_PROXY: conflict,
        }),
      /TRUST_LOOPBACK_PROXY/,
    );
  }
});

test('registration normalizes input, stores a hash and opens a protected session', async () => {
  const response = await post('register', { ...account, name: ' Sam Riley ', email: ' SAM@EXAMPLE.COM ' }).expect(201);
  const { user } = response.body;
  assert.deepEqual(user, { id: user.id, name: account.name, email: account.email });
  const raw = await User.findById(user.id).select('+passwordHash').lean();
  assert.match(raw.passwordHash, /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  assert.ok(!raw.passwordHash.includes(account.password));
  assert.equal(raw.password, undefined);
  assert.equal((await User.findById(user.id)).passwordHash, undefined);
  const header = response.headers['set-cookie'][0];
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Lax/);
  assert.match(header, /Path=\/api/);
  assert.doesNotMatch(header, /; Secure/);
  const result = await me(cookieOf(response)).expect(200).expect('Cache-Control', 'no-store');
  assert.deepEqual(result.body.user, user);
});

test('Argon2id uses fresh salts, verifies exact passwords and rejects invalid records', async () => {
  const password = randomBytes(32).toString('hex') + ' Ω ';
  const [first, second] = await Promise.all([hashPassword(password), hashPassword(password)]);
  const salt = value => Buffer.from(value.split('$')[4], 'base64');
  assert.equal(salt(first).length, 16);
  assert.notDeepEqual(salt(first), salt(second));
  assert.equal(await matchesPassword(password, first), true);
  assert.equal(await matchesPassword(password.trim(), first), false);
  for (const invalid of ['scrypt-v1:broken', '$argon2id$broken', first.replace('argon2id', 'argon2i')]) {
    assert.equal(await matchesPassword(password, invalid), false);
  }
});

test('legacy hashes only upgrade after a valid login and remain usable', async () => {
  const data = { ...account, email: 'legacy@example.com' };
  const salt = randomBytes(16).toString('hex');
  const digest = scryptSync(data.password, salt, 64, {
    N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024,
  });
  const legacy = 'scrypt-v1:' + salt + ':' + digest.toString('hex');
  const user = await User.create({ name: data.name, email: data.email, passwordHash: legacy });
  const stored = () => User.findById(user.id).select('+passwordHash +sessionIds').lean();
  await post('login', { ...data, password: 'invalid password' }).expect(401);
  const unchanged = await stored();
  assert.ok(unchanged.passwordHash === legacy);
  assert.equal(unchanged.sessionIds.length, 0);

  const login = await post('login', data).expect(200);
  const upgraded = await stored();
  assert.ok(upgraded.passwordHash.startsWith('$argon2id$'));
  assert.equal(upgraded.sessionIds.length, 1);
  await me(cookieOf(login)).expect(200);
  await post('login', data).expect(200);
  assert.ok((await stored()).passwordHash === upgraded.passwordHash);
});

test('concurrent registrations with the same normalized email create exactly one user', async () => {
  const results = await Promise.all(['Race', 'race'].map(name =>
    post('register', { ...account, email: name + '@example.com' })));
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
  assert.equal(await User.countDocuments({ email: 'race@example.com' }), 1);
});

test('login, logout and replay protection are independent across sessions', async () => {
  const data = { ...account, email: 'sessions@example.com' };
  const first = cookieOf(await post('register', data).expect(201));
  const login = await post('login', { ...data, email: data.email.toUpperCase() }).expect(200);
  assert.deepEqual(Object.keys(login.body.user).sort(), ['email', 'id', 'name']);
  const second = cookieOf(login);
  await me(second).expect(200);
  await post('logout', {}).set('Cookie', second).expect(204).expect('Set-Cookie', /dd_session=;/);
  await me(second).expect(401);
  await me(first).expect(200);
  await post('logout', {}).expect(204);
});

test('unknown addresses and wrong passwords produce the same login error', async () => {
  const data = { ...account, email: 'wrong@example.com' };
  await post('register', data).expect(201);
  const wrong = await post('login', { ...data, password: 'wrong password' }).expect(401);
  const unknown = await post('login', { ...data, email: 'missing@example.com' }).expect(401);
  assert.deepEqual(wrong.body, unknown.body);
  assert.equal(wrong.headers['set-cookie'], undefined);
});

test('JWT verification enforces algorithm, signature, issuer, audience, expiry, subject and session ID', async () => {
  await api.get('/api/v1/auth/me').expect(401);
  await me('dd_session=bad').expect(401);
  const valid = cookieOf(await post('register', { ...account, email: 'jwt@example.com' }).expect(201));
  const { sub, jti, iss, aud, iat, exp } = jwt.verify(valid.split('=')[1], secret, {
    algorithms: ['HS256'], issuer: 'deploydesk', audience: 'deploydesk-api',
  });
  assert.equal(exp - iat, 8 * 3600);
  const claims = { sub, jti, iss, aud, exp };
  for (const token of [
    jwt.sign(claims, randomBytes(32)),
    jwt.sign(claims, secret, { algorithm: 'HS384' }),
    jwt.sign({ ...claims, iss: 'other' }, secret),
    jwt.sign({ sub, jti, aud, exp }, secret),
    jwt.sign({ ...claims, aud: 'other' }, secret),
    jwt.sign({ sub, jti, iss, exp }, secret),
    jwt.sign({ ...claims, exp: iat - 1 }, secret),
    jwt.sign({ sub, jti, iss, aud }, secret),
    jwt.sign({ ...claims, sub: [sub] }, secret),
    jwt.sign({ ...claims, jti: 'unknown' }, secret),
    jwt.sign({ sub, iss, aud, exp }, secret),
  ]) {
    await me('dd_session=' + token).expect(401);
  }
  await me(valid).expect(200);
});

test('only the versioned auth routes are mounted', async () => {
  await api.get('/api/auth/me').expect(404);
  for (const route of ['register', 'login', 'logout']) {
    await api.post('/api/auth/' + route).set('Origin', origin).send({}).expect(404);
  }
  await api.get('/api/v1/auth/me').expect(401);
});

test('rejects invalid input, query operators and bad JSON', async () => {
  for (const change of [{ name: '  ' }, { email: 'invalid' }, { email: { $ne: null } },
    { password: 'short' }, { password: 'x'.repeat(129) }]) {
    await post('register', { ...account, ...change }).expect(400);
  }
  await api.post('/api/v1/auth/login').set('Origin', origin).type('form').send(account).expect(415);
  await api.post('/api/v1/auth/login').set('Origin', origin).type('json').send('{').expect(400);
  await api.get('/api/missing').expect(404);
});

test('JSON body limit accepts 12 KiB and rejects one extra byte', async () => {
  const payload = '{}'.padEnd(12 * 1024);
  const submit = body => api.post('/api/v1/auth/logout').set('Origin', origin).type('json').send(body);
  await submit(payload).expect(204);
  await submit(payload + ' ').expect(413);
});

test('all auth POSTs require the exact trusted origin', async () => {
  for (const route of ['register', 'login', 'logout']) {
    const path = '/api/v1/auth/' + route;
    await api.post(path).send({}).expect(403);
    for (const untrusted of ['null', 'https://wrong.example', 'http://localhost:5174', origin + '/extra']) {
      await api.post(path).set('Origin', untrusted).send({}).expect(403);
    }
  }
  await post('logout', {}).expect(204);
});

test('Helmet applies security headers and reserves HTTPS enforcement for production', async () => {
  for (const secure of [false, true]) {
    const client = request(createApp({ secret, secure, origin: secure ? 'https://example.com' : origin }));
    const { headers } = await client.get('/api/v1/auth/me').expect(401);
    assert.equal(headers['x-powered-by'], undefined);
    assert.equal(headers['x-content-type-options'], 'nosniff');
    assert.equal(headers['x-frame-options'], 'SAMEORIGIN');
    assert.match(headers['content-security-policy'], /default-src 'self'/);
    assert.equal(headers['content-security-policy'].includes('upgrade-insecure-requests'), secure);
    if (secure) assert.match(headers['strict-transport-security'], /max-age=[1-9]\d+/);
    else assert.equal(headers['strict-transport-security'], undefined);
  }
});

test('production cookies enforce scope, flags and lifetime on creation and clearing', async () => {
  const { auth } = readConfig({
    MONGODB_URI: 'mongodb://localhost/test', JWT_SECRET: secret,
    CLIENT_ORIGIN: 'https://example.com', NODE_ENV: 'production',
  });
  const prod = request(createApp(auth));
  const data = { ...account, email: 'secure@example.com' };
  const submit = route => prod.post('/api/v1/auth/' + route).set('Origin', auth.origin);
  const register = await submit('register').send(data).expect(201);
  const login = await submit('login').send(data).expect(200);
  const logout = await submit('logout').set('Cookie', cookieOf(login)).send({}).expect(204);
  for (const response of [register, login, logout]) {
    const header = response.headers['set-cookie'][0];
    const parts = header.split('; ');
    for (const flag of ['Path=/api', 'HttpOnly', 'Secure', 'SameSite=Lax']) {
      assert.ok(parts.includes(flag), 'Missing cookie attribute ' + flag);
    }
    assert.ok(!header.includes('Domain='));
    assert.equal(response.headers['cache-control'], 'no-store');
    if (response === logout) {
      assert.ok(parts[0] === 'dd_session=');
      assert.ok(Date.parse(parts.find(p => p.startsWith('Expires=')).slice(8)) < Date.now());
    } else {
      assert.ok(parts.includes('Max-Age=28800'));
    }
  }
  await prod.get('/api/v1/auth/me').set('Cookie', cookieOf(login)).expect(401);
});

test('login and registration share a 20-attempt limit without blocking logout or session checks', async () => {
  for (let i = 0; i < 20; i++) await post(i % 2 ? 'login' : 'register', {}).expect(400);
  for (const route of ['register', 'login']) {
    const { headers } = await post(route, {}).expect(429);
    assert.match(headers['ratelimit-policy'], /q=20; w=900/);
    assert.ok(Number(headers['retry-after']) > 0 && Number(headers['retry-after']) <= 900);
  }
  await post('logout', {}).expect(204);
  await api.get('/api/v1/auth/me').expect(401);
});

test('healthz reports 200 when ready and 503 without sensitive data when unavailable', async () => {
  const ok = await api.get('/api/v1/healthz').expect(200).expect('Cache-Control', 'no-store');
  assert.deepEqual(ok.body, { status: 'ok' });

  const downApp = createApp({ secret, origin, secure: false }, { isDatabaseReady: () => false });
  const down = await request(downApp)
    .get('/api/v1/healthz')
    .expect(503)
    .expect('Cache-Control', 'no-store');
  assert.deepEqual(down.body, { status: 'unavailable' });
});

test('trust proxy hop limit resists X-Forwarded-For spoofing while isolating client IPs', async () => {
  const prodOrigin = 'https://example.com';
  const proxyApp = createApp({ secret, origin: prodOrigin, secure: true }, { trustProxy: 1 });
  assert.equal(proxyApp.get('trust proxy'), 1);
  const client = request(proxyApp);

  for (let i = 0; i < 20; i++) {
    await client
      .post('/api/v1/auth/login')
      .set('Origin', prodOrigin)
      .set('X-Forwarded-For', `10.0.0.${i}, 198.51.100.42`)
      .send({})
      .expect(400);
  }
  await client
    .post('/api/v1/auth/login')
    .set('Origin', prodOrigin)
    .set('X-Forwarded-For', '172.16.0.99, 198.51.100.42')
    .send({})
    .expect(429);

  await client
    .post('/api/v1/auth/login')
    .set('Origin', prodOrigin)
    .set('X-Forwarded-For', '10.0.0.1, 198.51.100.99')
    .send({})
    .expect(400);
});

test('render trust proxy verifies two-phase internal and Cloudflare CIDRs, mapped IPv6, hop caps and out-of-order fail-closed guard', () => {
  for (const internal of ['127.0.0.1', '10.226.90.99', '100.64.1.5', '::1', '::ffff:10.0.0.1', 'fe80::1']) {
    assert.equal(isTrustedRenderProxy(internal, 0), true, 'Expected hop 0 trust for ' + internal);
  }
  for (const nonInternal of ['81.97.145.24', '172.71.195.123', '2400:cb00::1', 'not-an-ip']) {
    assert.equal(isTrustedRenderProxy(nonInternal, 0), false, 'Expected hop 0 rejection for ' + nonInternal);
  }
  for (const internalUpstream of ['10.226.90.65', '100.64.1.2', '::ffff:10.226.90.65']) {
    assert.equal(isTrustedRenderProxy(internalUpstream, 1, false), true);
    assert.equal(isTrustedRenderProxy(internalUpstream, 2, false), true);
    assert.equal(isTrustedRenderProxy(internalUpstream, 3, false), false, 'Internal not trusted at hop 3');
    assert.equal(isTrustedRenderProxy(internalUpstream, 1, true), false, 'Never trusted after edge');
  }
  for (const cfUpstream of ['172.71.195.123', '104.16.0.1', '::ffff:172.71.195.123', '2400:cb00::1', '2606:4700::1']) {
    assert.equal(isTrustedRenderProxy(cfUpstream, 1, false), true);
    assert.equal(isTrustedRenderProxy(cfUpstream, 3, false), true);
    assert.equal(isTrustedRenderProxy(cfUpstream, 4, false), false, 'Expected hop 4 cap');
    assert.equal(isTrustedRenderProxy(cfUpstream, 2, true), false, 'Duplicate Cloudflare rejected after edge');
  }
  for (const untrusted of [
    '81.97.145.24',
    '::ffff:81.97.145.24',
    '2001:db8::1',
    'not-an-ip',
    '127.0.0.1:8080',
    '',
  ]) {
    assert.equal(isTrustedRenderProxy(untrusted, 1), false, 'Expected rejection for ' + untrusted);
  }

  // Stateful callback wrapper resets on hop 0 and fails closed if called out of sequence.
  const cb = createRenderTrustProxy();
  assert.equal(cb('10.226.90.65', 1), false);
  assert.equal(cb('127.0.0.1', 0), true);
  assert.equal(cb('172.71.195.123', 1), true);
  assert.equal(cb('100.64.12.34', 2), false);
  assert.equal(cb('127.0.0.1', 0), true);
  assert.equal(cb('100.64.1.10', 1), true);

  // Pure chain evaluation stops immediately after crossing Cloudflare for CGNAT, RFC1918 and duplicate Cloudflare.
  assert.deepEqual(
    evaluateRenderChain(['10.226.90.99', '10.226.90.65', '172.71.195.123', '100.64.12.34', '203.0.113.5']),
    { ip: '100.64.12.34', ips: ['100.64.12.34', '172.71.195.123', '10.226.90.65'] },
  );
  assert.deepEqual(
    evaluateRenderChain(['10.226.90.99', '10.226.90.65', '172.71.195.123', '10.1.2.3', '203.0.113.5']),
    { ip: '10.1.2.3', ips: ['10.1.2.3', '172.71.195.123', '10.226.90.65'] },
  );
  assert.deepEqual(
    evaluateRenderChain(['10.226.90.99', '10.226.90.65', '172.71.195.123', '104.16.0.1', '203.0.113.5']),
    { ip: '104.16.0.1', ips: ['104.16.0.1', '172.71.195.123', '10.226.90.65'] },
  );
});

test('render trust proxy handles variable multi-hop chains while blocking CGNAT, RFC1918, duplicate Cloudflare, malformed and excessive spoofing', async () => {
  const prodOrigin = 'https://example.com';
  const renderApp = createApp(
    { secret, origin: prodOrigin, secure: true },
    { trustProxy: createRenderTrustProxy() },
  );
  assert.equal(typeof renderApp.get('trust proxy'), 'function');
  const client = request(renderApp);

  const clientAChains = [
    '198.51.100.42, 172.71.195.123, 10.226.90.65',
    '198.51.100.42, 2606:4700::1, 100.64.1.10',
    '198.51.100.42, 10.226.90.65',
    '198.51.100.42, ::ffff:172.71.195.123, 100.64.1.10, ::ffff:10.226.90.65',
  ];
  for (let i = 0; i < 20; i++) {
    await client
      .post(i % 2 ? '/api/v1/auth/login' : '/api/v1/auth/register')
      .set('Origin', prodOrigin)
      .set('X-Forwarded-For', clientAChains[i % clientAChains.length])
      .set('CF-Connecting-IP', `203.0.113.${i + 1}`)
      .set('True-Client-IP', `203.0.113.${i + 50}`)
      .send({})
      .expect(400);
  }

  for (const spoofed of [
    '203.0.113.5, 198.51.100.42, 172.71.195.123, 10.226.90.65',
    '10.0.0.99, 198.51.100.42, 172.71.195.123, 10.226.90.65',
    '104.16.0.1, 198.51.100.42, 172.71.195.123, 10.226.90.65',
    'not-an-ip, 198.51.100.42, 172.71.195.123, 10.226.90.65',
    '198.51.100.42, 10.226.90.65',
  ]) {
    await client
      .post('/api/v1/auth/login')
      .set('Origin', prodOrigin)
      .set('X-Forwarded-For', spoofed)
      .set('CF-Connecting-IP', '192.0.2.10')
      .set('True-Client-IP', '192.0.2.11')
      .send({})
      .expect(429);
  }

  // CGNAT, RFC1918, and duplicate Cloudflare clients left of Cloudflare cannot use spoofed prefixes to bypass limits.
  for (const boundedAddress of [
    '100.64.12.34',
    '::ffff:100.64.12.35',
    '10.1.2.3',
    '172.16.0.5',
    '192.168.1.5',
    '104.16.0.1',
  ]) {
    for (let i = 0; i < 20; i++) {
      await client
        .post('/api/v1/auth/login')
        .set('Origin', prodOrigin)
        .set('X-Forwarded-For', `203.0.113.${i + 1}, ${boundedAddress}, 172.71.195.123, 10.226.90.65`)
        .send({})
        .expect(400);
    }
    await client
      .post('/api/v1/auth/login')
      .set('Origin', prodOrigin)
      .set('X-Forwarded-For', `203.0.113.250, ${boundedAddress}, 172.71.195.123, 10.226.90.65`)
      .send({})
      .expect(429);
  }

  // Another client behind the same Render LB and Cloudflare edge gets an independent bucket.
  await client
    .post('/api/v1/auth/login')
    .set('Origin', prodOrigin)
    .set('X-Forwarded-For', '198.51.100.99, 172.71.195.123, 10.226.90.65')
    .send({})
    .expect(400);

  // Excessive proxy hop chain (>4 hops) stops at hop 4 instead of walking into spoofed left entries.
  const excessiveApp = createApp(
    { secret, origin: prodOrigin, secure: true },
    { trustProxy: createRenderTrustProxy() },
  );
  const excessiveClient = request(excessiveApp);
  for (let i = 0; i < 20; i++) {
    await excessiveClient
      .post('/api/v1/auth/login')
      .set('Origin', prodOrigin)
      .set('X-Forwarded-For', `203.0.113.${i + 1}, 198.51.100.77, 172.71.195.123, 104.16.0.1, 100.64.1.10, 10.226.90.65`)
      .send({})
      .expect(400);
  }
  await excessiveClient
    .post('/api/v1/auth/login')
    .set('Origin', prodOrigin)
    .set('X-Forwarded-For', '203.0.113.200, 198.51.100.88, 172.71.195.123, 104.16.0.1, 100.64.1.10, 10.226.90.65')
    .send({})
    .expect(429);
});

test('render trust proxy is request-isolated across concurrent interleaved requests and repeated req.ip / req.ips reads', async () => {
  const probeApp = createApp(
    { secret, origin: 'https://example.com', secure: true },
    { trustProxy: createRenderTrustProxy() },
  );
  probeApp.get('/__test-ip', async (req, res) => {
    const firstIp = req.ip;
    const firstIps = req.ips;
    firstIps.push('mutated');
    await new Promise((resolve) => setTimeout(resolve, req.query.delay ? Number(req.query.delay) : 5));
    const secondIp = req.ip;
    const secondIps = req.ips;
    res.json({ firstIp, secondIp, secondIps });
  });

  const probe = request(probeApp);
  const scenarios = [
    { delay: 25, xff: '203.0.113.5, 100.64.12.34, 172.71.195.123, 10.226.90.65', expectedIp: '100.64.12.34', expectedIps: ['100.64.12.34', '172.71.195.123', '10.226.90.65'] },
    { delay: 5, xff: '198.51.100.42, 10.226.90.65', expectedIp: '198.51.100.42', expectedIps: ['198.51.100.42', '10.226.90.65'] },
    { delay: 15, xff: '203.0.113.9, 10.1.2.3, 172.71.195.123, 10.226.90.65', expectedIp: '10.1.2.3', expectedIps: ['10.1.2.3', '172.71.195.123', '10.226.90.65'] },
    { delay: 1, xff: '198.51.100.99, ::ffff:172.71.195.123, 100.64.1.10, ::ffff:10.226.90.65', expectedIp: '198.51.100.99', expectedIps: ['198.51.100.99', '::ffff:172.71.195.123', '100.64.1.10', '::ffff:10.226.90.65'] },
  ];

  const responses = await Promise.all(
    scenarios.map(({ delay, xff }) =>
      probe.get('/__test-ip?delay=' + delay).set('X-Forwarded-For', xff).expect(200),
    ),
  );
  responses.forEach((response, index) => {
    const { expectedIp, expectedIps } = scenarios[index];
    assert.equal(response.body.firstIp, expectedIp);
    assert.equal(response.body.secondIp, expectedIp);
    assert.deepEqual(response.body.secondIps, expectedIps);
  });
});
