import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

export function temporaryDatabase() {
  return localDatabase();
}

export async function localDatabase(dbPath) {
  const cache = path.resolve(import.meta.dirname, '../../.cache');
  await mkdir(cache, { recursive: true });
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = cache;
  if (dbPath) await mkdir(dbPath, { recursive: true });
  return MongoMemoryServer.create({
    instance: { ip: '127.0.0.1', dbPath },
    binary: { version: '8.0.16', downloadDir: path.join(cache, 'mongodb') },
  });
}
