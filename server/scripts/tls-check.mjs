// A real local HTTPS round trip. Only the test transport maps its pinned
// test address to loopback. Production still rejects loopback and private IPs.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import https from 'node:https';
import assert from 'node:assert/strict';
import { syncBuiltinESMExports } from 'node:module';
import { probe, outbound } from '../src/services/outbound.js';

// Prefer the native Git for Windows binary when the MSYS runtime cannot start.
const openssl = [
  'C:/Program Files/Git/mingw64/bin/openssl.exe',
  'C:/Program Files/Git/usr/bin/openssl.exe',
].find((file) => existsSync(file)) ?? 'openssl';
const pem = execFileSync(
  openssl,
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-subj',
    '/CN=probe.example.org',
    '-addext',
    'subjectAltName=DNS:probe.example.org',
    '-keyout',
    '-',
    '-out',
    '-',
  ],
  {
    encoding: 'utf8',
    env: { ...process.env, MSYS2_ARG_CONV_EXCL: '*' },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);
const cert = pem.slice(pem.indexOf('-----BEGIN CERTIFICATE'));
let hits = 0;
const server = https.createServer({ key: pem, cert }, (req, res) => {
  hits++;
  if (req.url === '/timeout') return;
  if (req.url === '/redirect') res.writeHead(302, { location: '/ok' });
  if (req.url === '/failure') res.writeHead(503);
  res.end('ok');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const original = https.request;
try {
  https.request = (url, options, callback) => {
    assert.equal(url.hostname, 'probe.example.org');
    assert.equal(options.agent, false);
    options.lookup(url.hostname, {}, (_, address) => assert.equal(address, '1.1.1.1'));
    return original(
      url,
      {
        ...options,
        port: server.address().port,
        ca: cert,
        lookup: (_, __, cb) => cb(null, '127.0.0.1', 4),
      },
      callback,
    );
  };
  syncBuiltinESMExports();
  const resolve = async () => [{ address: '1.1.1.1', family: 4 }];
  for (const [path, code] of [
    ['ok', 200],
    ['failure', 503],
    ['redirect', 302],
    ['timeout', null],
  ]) {
    const result = await probe({ url: 'https://probe.example.org/' + path }, (url) =>
      outbound(url, { resolve, timeout: path === 'timeout' ? 300 : 5000 }),
    );
    assert.equal(result.statusCode, code);
    if (code == null) assert.equal(result.errorCategory, 'Timeout');
    else assert.ok(result.responseTimeMs >= 0);
    assert.equal(result.status, code === 200 ? 'up' : 'down');
    console.log('PASS local TLS', path, code ?? 'aborted');
  }
  assert.equal(hits, 4);
} finally {
  https.request = original;
  syncBuiltinESMExports();
  server.closeAllConnections();
  server.close();
}
