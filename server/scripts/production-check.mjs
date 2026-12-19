import { randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import request from 'supertest';
import assert from 'node:assert/strict';
import { temporaryDatabase } from './temporaryDatabase.js';
import { initialize } from '../src/runtime.js';
import { readConfig } from '../src/config.js';
import { createApp } from '../src/app.js';

const database = await temporaryDatabase();
try {
  const config = readConfig({
    MONGODB_URI: database.getUri('production_test'),
    JWT_SECRET: randomBytes(48).toString('hex'),
    INTEGRATION_KEY: randomBytes(32).toString('hex'),
    CLIENT_ORIGIN: 'https://test.example.org',
    NODE_ENV: 'production',
    TRUST_LOOPBACK_PROXY: 'true',
  });
  await mongoose.connect(config.mongoUri);
  await initialize();
  const app = createApp(config.auth, config);
  assert.equal(app.get('trust proxy'), 'loopback');
  const api = request(app);
  const routes = [
    '/',
    '/login',
    '/register',
    '/dashboard',
    '/projects',
    '/projects/new',
    '/projects/one',
    '/projects/one/edit',
    '/projects/one/environments',
    '/projects/one/analytics',
    '/projects/one/deployments',
    '/projects/one/incidents',
    '/monitoring',
    '/deployments',
    '/incidents',
    '/integrations',
  ];
  for (const path of routes) {
    await api
      .get(path)
      .expect(200)
      .expect('Content-Type', /text\/html/)
      .expect('Strict-Transport-Security', /max-age/)
      .expect(/id="root"/);
  }
  const html = await api.get('/');
  const assets = [...html.text.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(assets.length >= 2);
  for (const file of assets) await api.get(file).expect(200);
  const root = path.resolve(import.meta.dirname, '../..');
  const assetDir = path.join(root, 'client/dist/assets');
  const chunks = (await readdir(assetDir)).filter((file) => file.endsWith('.js'));
  assert.ok(chunks.length);
  for (const file of chunks) {
    const source = await readFile(path.join(assetDir, file), 'utf8');
    assert.ok(!source.includes('jsxDEV'), 'Development JSX runtime in ' + file);
    assert.ok(
      !source.replaceAll('\\', '/').includes(root.replaceAll('\\', '/')),
      'Local path in ' + file,
    );
  }
  console.log('PASS production JavaScript excludes development JSX and local project paths');
  await api.get('/api/v1/unlisted').expect(404).expect('Content-Type', /json/);
  await api.get('/api/v1/dashboard').expect(401);
  const result = await api
    .post('/api/v1/auth/register')
    .set('Origin', config.auth.origin)
    .send({ name: 'Test', email: 'static@example.org', password: randomBytes(20).toString('hex') })
    .expect(201)
    .expect('Set-Cookie', /Secure/);
  const cookie = result.headers['set-cookie'][0].split(';')[0];
  const data = await api.get('/api/v1/dashboard').set('Cookie', cookie).expect(200);
  assert.equal(data.body.total, 0);
  assert.equal(data.body.stats.uptime, null);
  console.log(
    'PASS production app, ' +
      routes.length +
      ' deep links, built assets, protected JSON routes, HSTS and Secure cookies',
  );
} finally {
  await mongoose.disconnect();
  await database.stop();
}
