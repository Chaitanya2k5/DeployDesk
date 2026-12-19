import { chromium } from 'playwright-core';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { temporaryDatabase } from './temporaryDatabase.js';
import { initialize } from '../src/runtime.js';
import { createApp } from '../src/app.js';
import { probe } from '../src/services/outbound.js';
import { User } from '../src/models/User.js';

// Isolated browser suite, never loads production configuration.
const db = await temporaryDatabase();
let server, browser, page;
try {
  await mongoose.connect(db.getUri('browser'));
  await initialize();
  const targets = [];
  let healthy = false;
  let providerAuthorized = true;
  const auth = { origin: '', secret: randomBytes(48).toString('hex'), secure: false };
  // Bind a free port first so the browser origin matches the request guard.
  const { createServer } = await import('node:http');
  server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const live = createApp(
    { ...auth, origin },
    {
      targets,
      integrationKey: randomBytes(32),
      providerRequest: async (url) =>
        providerAuthorized && url.href === 'https://api.github.com/user'
          ? { statusCode: 200, body: JSON.stringify({ id: 1, login: 'browser-fixture' }) }
          : { statusCode: 401 },
      // Exercise probe classification and timing with a real, controlled HTTP response.
      // Only this test transport connects to loopback. test:tls covers the HTTPS client.
      observe: (target) =>
        probe(target, async () => {
          const response = await fetch(origin + '/fixture/health', {
            redirect: 'manual',
            signal: AbortSignal.timeout(5000),
          });
          return { statusCode: response.status };
        }),
    },
  );
  const responses = [];
  server.on('request', (req, res) => {
    if (req.url !== '/fixture/health') return live(req, res);
    res.statusCode = healthy ? 200 : 503;
    responses.push(res.statusCode);
    res.end();
  });
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    headless: true,
  });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.setDefaultTimeout(7000);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const link = (name) => page.getByRole('link', { name, exact: true });
  const label = (name) => page.getByLabel(name, { exact: true });
  const select = (name) => page.getByRole('combobox', { name, exact: true });
  const see = (name) =>
    page.getByText(name, { exact: true }).filter({ visible: true }).first().waitFor();
  async function snapshot(name, width) {
    await page.setViewportSize({ width, height: width < 500 ? 750 : 900 });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: '.cache/' + name + '.png', fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, name);
    console.log('PASS', name, width);
  }
  await page.goto(origin + '/projects');
  await page.waitForURL('**/login');
  await see('Welcome back');
  await snapshot('sign-in', 1366);
  await link('Create account').click();
  await label('Full name').fill('Sam Riley');
  await label('Email address').fill('browser@example.org');
  const pw = randomBytes(20).toString('hex');
  await label('Password').fill(pw);
  await button('Create account').click();
  await see('Start with a project');
  const owner = (await User.findOne()).id;
  targets.push({ owner, id: 'fixture', label: 'Test only', url: 'https://example.org/health' });
  await snapshot('empty-dashboard', 1440);
  await snapshot('empty-mobile', 320);
  await button('Open navigation').click();
  await link('Projects').click();
  await page.setViewportSize({ width: 1366, height: 850 });
  await link('New project').first().click();
  await label('Project name').fill('Browser project');
  await button('Create project').click();
  await see('Project details');
  await link('Edit project').click();
  await label('Project name').fill('Example workspace');
  await button('Save changes').click();
  await see('Project details');
  await see('Example workspace');
  const projectUrl = page.url();
  await page.locator('.tabs').getByText('environments', { exact: true }).click();
  await page.reload();
  await button('Add environment').click();
  await label('Name').fill('Development');
  await button('Create environment').click();
  await button('Edit Development').click();
  await label('Name').fill('Staging');
  await select('Type').selectOption('staging');
  await button('Save changes').click();
  await see('staging');
  await button('Add service').click();
  await label('Name').fill('Preview');
  await button('Create service').click();
  await button('Delete Preview').click();
  await button('Delete').click();
  await button('Delete Preview').waitFor({ state: 'detached' });
  await button('Delete Staging').click();
  await button('Delete').click();
  await see('Add your first environment');
  console.log('PASS environment edit and nested deletions');
  await button('Add environment').click();
  await label('Name').fill('Production');
  await select('Type').selectOption('production');
  await button('Create environment').click();
  await button('Add service').click();
  await label('Name').fill('Web');
  await select('Health monitoring').selectOption('fixture');
  await button('Create service').click();
  await see('Web');
  await button('Edit Web').click();
  assert.equal(await select('Health monitoring').inputValue(), 'fixture');
  await label('Name').fill('Web application');
  await button('Save changes').click();
  await see('Web application');
  await snapshot('services', 375);
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.locator('.tabs').getByText('deployments', { exact: true }).click();
  await button('Record deployment').click();
  await label('Release version').fill('v1');
  await page.locator('dialog').getByRole('button', { name: 'Record deployment' }).click();
  await see('queued');
  await page.locator('.record').first().click();
  await button('Update status').click();
  await see('running');
  await page.locator('.record').first().click();
  await button('Update status').click();
  await see('success');
  await select('Filter deployments').selectOption('failed');
  await see('No deployments recorded');
  await select('Filter deployments').selectOption('success');
  await see('success');
  await snapshot('deployments', 1366);
  await link('Monitoring').click();
  await button('Check now').click();
  await see('down');
  await link('Dashboard').click();
  await see('1 active incident');
  await snapshot('dashboard-down', 1366);
  healthy = true;
  await live.locals.monitor.tick();
  assert.deepEqual(responses, [503, 200]);
  console.log('PASS measured local HTTP failure and recovery');
  await link('Incidents').click();
  await see('resolved');
  await page.locator('.record').first().click();
  await see('Observed downtime');
  await snapshot('incident', 1366);
  await button('Close dialog').click();
  await link('Monitoring').click();
  await see('healthy');
  await snapshot('monitoring', 1366);
  await link('Analytics →').click();
  await see('50%');
  await snapshot('analytics', 768);
  await page.setViewportSize({ width: 1366, height: 850 });
  await link('Integrations').click();
  await see('Supabase');
  await snapshot('integrations', 1024);
  await snapshot('integrations-mobile', 320);
  await page.setViewportSize({ width: 1366, height: 850 });
  const github = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'GitHub' }) });
  const action = async (name) => {
    await github.getByRole('button', { name, exact: true }).click();
    if (name === 'Connect' || name === 'Replace') {
      await label('Access token').fill(randomBytes(24).toString('hex'));
    }
    await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
  };
  await action('Connect');
  await github.getByText('connected', { exact: true }).waitFor();
  providerAuthorized = false;
  await action('Verify');
  await github.getByText('connection error', { exact: true }).waitFor();
  providerAuthorized = true;
  await action('Replace');
  await github.getByText('connected', { exact: true }).waitFor();
  await action('Disconnect');
  await github.getByText('not connected', { exact: true }).waitFor();
  console.log('PASS provider lifecycle using isolated GitHub responses');
  await link('Dashboard').click();
  await see('50%');
  await snapshot('dashboard', 1440);
  await snapshot('dashboard-phone', 320);
  await page.setViewportSize({ width: 1366, height: 850 });
  await button('Sign out').click();
  await see('Welcome back');
  await page.goto(projectUrl);
  await page.waitForURL('**/login');
  await link('Create account').click();
  await label('Full name').fill('Second account');
  await label('Email address').fill('second@example.org');
  await label('Password').fill(randomBytes(20).toString('hex'));
  await button('Create account').click();
  await see('Start with a project');
  const denied = page.waitForResponse(origin + '/api/v1' + new URL(projectUrl).pathname);
  await page.goto(projectUrl);
  assert.equal((await denied).status(), 404);
  await page.getByRole('alert').filter({ hasText: 'Resource not found.' }).waitFor();
  assert.equal(await page.getByText('Example workspace').count(), 0);
  await button('Sign out').click();
  await see('Welcome back');
  await label('Email address').fill('browser@example.org');
  await label('Password').fill(pw);
  await button('Sign in').click();
  await see('50%');
  console.log('PASS logout, protected navigation and account isolation');
  await link('Projects').click();
  await page.getByText('Example workspace', { exact: true }).first().click();
  await button('Delete project').click();
  await button('Delete').click();
  await see('No projects yet');
  await button('Sign out').click();
  await see('Welcome back');
  await label('Email address').fill('browser@example.org');
  await label('Password').fill(pw);
  await button('Sign in').click();
  await see('Start with a project');
  await button('Sign out').click();
  await see('Welcome back');
  assert.deepEqual(errors, []);
  console.log('PASS isolated browser workflow');
} catch (error) {
  if (page) await page.screenshot({ path: '.cache/test-error.png' });
  throw error;
} finally {
  await browser?.close();
  server?.close();
  await mongoose.disconnect();
  await db.stop();
}
