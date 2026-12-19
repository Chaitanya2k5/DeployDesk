import { HealthCheck } from '../models/HealthCheck.js';
import { Deployment } from '../models/Deployment.js';
import { Project } from '../models/Project.js';
import { found, id } from '../http.js';

// Serialize short writes per project in the single-process server, including
// cleanup and recording observations. Outbound HTTP runs outside this lock.
const tails = new Map();
export async function withProjectLock(projectId, task) {
  const key = String(projectId);
  const previous = tails.get(key) || Promise.resolve();
  let release;
  const done = new Promise((resolve) => {
    release = resolve;
  });
  tails.set(key, done);
  await previous;
  try {
    return await task();
  } finally {
    release();
    if (tails.get(key) === done) tails.delete(key);
  }
}

export async function owned(owner, projectId) {
  return found(await Project.findOne({ _id: id(projectId), owner, deleting: false }));
}

export function changeProject(handler) {
  return (req, res) =>
    withProjectLock(id(req.params.projectId), async () => {
      const project = await owned(req.user._id, req.params.projectId);
      await handler(req, res, project);
    });
}

export async function cleanupProject(project) {
  await Deployment.deleteMany({ project: project._id, owner: project.owner });
  await HealthCheck.deleteMany({ project: project._id, owner: project.owner });
  await project.deleteOne();
}

export async function resumeCleanup() {
  for (const project of await Project.find({ deleting: true })) await cleanupProject(project);
}
