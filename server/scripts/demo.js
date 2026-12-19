import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { initialize } from '../src/runtime.js';
import { localDatabase } from './temporaryDatabase.js';
import { readConfig } from '../src/config.js';
import path from 'node:path';

const persist = process.argv.includes('--persist');
const db = await localDatabase(
  persist ? path.resolve(import.meta.dirname, '../../.local/mongodb') : undefined,
);
let monitor;
const origin = 'http://127.0.0.1:5000';
try {
  const config = readConfig({
    NODE_ENV: 'development',
    CLIENT_ORIGIN: origin,
    MONGODB_URI: db.getUri(persist ? 'deploydesk_local' : 'deploydesk_demo'),
    JWT_SECRET: (persist && process.env.JWT_SECRET) || randomBytes(48).toString('hex'),
    INTEGRATION_KEY: persist ? process.env.INTEGRATION_KEY : randomBytes(32).toString('hex'),
    MONITOR_TARGETS: persist ? process.env.MONITOR_TARGETS : undefined,
  });
  // Wait for the journal before acknowledging persistent writes, including on Windows.
  await mongoose.connect(config.mongoUri, persist ? { writeConcern: { w: 1, j: true } } : {});
  await initialize();
  const app = createApp(config.auth, config);
  monitor = app.locals.monitor;
  const server = createServer(app);
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close());
  }
  server.listen(5000, '127.0.0.1');
  await once(server, 'listening');
  monitor.start();
  console.log(
    persist
      ? 'Local DeployDesk at ' + origin + ' (data persists in .local/mongodb).'
      : 'Temporary DeployDesk demo at ' + origin + ' (data is discarded on exit).',
  );
  await once(server, 'close');
} finally {
  await monitor?.stop();
  await mongoose.disconnect();
  await db.stop({ doCleanup: !persist });
}
