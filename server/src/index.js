import mongoose from 'mongoose';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { initialize } from './runtime.js';

async function start() {
  let config;
  try {
    config = readConfig(process.env);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  try {
    await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10000 });
    await initialize();
  } catch {
    console.error('MongoDB setup failed. Check the URI, database access and Atlas network access.');
    await mongoose.disconnect();
    process.exitCode = 1;
    return;
  }

  const app = createApp(config.auth, config);
  const server = app.listen(
    config.port,
    config.auth.secure && !config.trustLoopbackProxy ? '0.0.0.0' : '127.0.0.1',
    () => {
      app.locals.monitor.start();
      console.log(`DeployDesk listening on port ${config.port}`);
    },
  );
  server.on('error', async () => {
    console.error('Cannot start the HTTP server. Check PORT.');
    await mongoose.disconnect();
    process.exitCode = 1;
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () =>
      server.close(async () => {
        await app.locals.monitor.stop();
        await mongoose.disconnect();
      }),
    );
  }
}

start();
