import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import { localDatabase, temporaryDatabase } from './temporaryDatabase.js';
import { initialize } from '../src/runtime.js';
import { Project } from '../src/models/Project.js';

// Reopen the disposable instance's own storage. Never touch the user's .local database.
const original = await temporaryDatabase();
const dbPath = original.instanceInfo.dbPath;
let current;
try {
  await original.stop({ doCleanup: false });
  current = await localDatabase(dbPath);
  await mongoose.connect(current.getUri('persist_test'), { writeConcern: { w: 1, j: true } });
  await initialize();
  const created = await Project.create({
    owner: new mongoose.Types.ObjectId(),
    name: 'Persistence test',
    normalizedName: 'persistence test',
  });
  await mongoose.disconnect();
  await current.stop({ doCleanup: false });
  current = await localDatabase(dbPath);
  await mongoose.connect(current.getUri('persist_test'), { writeConcern: { w: 1, j: true } });
  const saved = await Project.findById(created.id);
  assert.equal(saved.name, created.name);
  console.log('PASS project persisted across local MongoDB restart');
} finally {
  await mongoose.disconnect();
  await current?.stop({ doCleanup: false });
  await original.cleanup();
}
