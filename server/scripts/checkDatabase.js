import mongoose from 'mongoose';
import { readConfig } from '../src/config.js';

async function checkDatabase() {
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
    await mongoose.connection.db.command({ ping: 1 });
    console.log('MongoDB ping succeeded.');
  } catch {
    console.error('MongoDB ping failed. Check the URI, database access and Atlas network access.');
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

await checkDatabase();
