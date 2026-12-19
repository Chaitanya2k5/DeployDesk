import { Router } from 'express';
import { Deployment, statuses } from '../models/Deployment.js';
import { fields, check, choice, text, id, link, list, found } from '../http.js';
import { owned, changeProject, withProjectLock } from '../services/projects.js';

const transitions = {
  queued: ['running', 'cancelled'],
  running: ['success', 'failed', 'cancelled'],
};

function timestamp(input, fallback) {
  if (input === undefined || input === '') return fallback;
  const value = text(input, 'deployment time', 40);
  const format =
    /^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d))?$/;
  const date = new Date(value);
  // Date can silently roll a non-existent calendar day into the following month.
  const day = value.slice(0, 10);
  check(
    format.test(value) && Number.isFinite(+date) && new Date(day).toISOString().startsWith(day),
    'Invalid deployment time.',
  );
  return date;
}

export function deploymentsRouter() {
  const router = Router();
  router.get(['/deployments', '/projects/:projectId/deployments'], async (req, res) => {
    const filter = { owner: req.user._id };
    if (req.params.projectId)
      filter.project = (await owned(filter.owner, req.params.projectId))._id;
    if (req.query.status) filter.status = choice(req.query.status, statuses);
    if (req.query.range) {
      choice(req.query.range, ['24h']);
      filter.finishedAt = { $gte: new Date(Date.now() - 86400000) };
    }
    if (req.query.environmentId) filter.environmentId = id(req.query.environmentId);
    res.json(await list(Deployment, filter, req.query));
  });
  router.post(
    '/projects/:projectId/deployments',
    changeProject(async (req, res, project) => {
      const body = fields(req.body, [
        'environmentId',
        'version',
        'branch',
        'commitHash',
        'deploymentUrl',
        'status',
        'startedAt',
        'finishedAt',
      ]);
      const env = found(project.environments.id(id(body.environmentId)));
      const {
        status = 'queued',
        version = '',
        branch = '',
        commitHash = '',
        deploymentUrl = '',
      } = body;
      choice(status, statuses);
      const now = new Date();
      const terminal = !transitions[status];
      const startedAt = timestamp(body.startedAt, status === 'running' ? now : null);
      const finishedAt = timestamp(body.finishedAt, terminal ? now : null);
      check(
        (!startedAt || (startedAt <= now && status !== 'queued')) &&
          (!finishedAt ||
            (terminal && finishedAt <= now && (!startedAt || finishedAt >= startedAt))),
        'Check deployment times.',
      );
      const hash = text(commitHash, 'commit', 64);
      check(!hash || /^[a-f\d]{7,64}$/i.test(hash), 'Use a hexadecimal commit identifier.');
      const deployment = await Deployment.create({
        owner: req.user._id,
        project: project._id,
        projectName: project.name,
        environmentId: env._id,
        environmentName: env.name,
        branch: text(branch, 'branch') || env.branch,
        version: text(version, 'version'),
        commitHash: hash,
        deploymentUrl: link(deploymentUrl),
        status,
        startedAt,
        finishedAt,
        history: [{ status, at: now }],
      });
      res.status(201).json({ deployment });
    }),
  );
  router.get('/deployments/:id', async (req, res) => {
    const deployment = found(
      await Deployment.findOne({ _id: id(req.params.id), owner: req.user._id }),
    );
    res.json({ deployment });
  });
  router.patch('/deployments/:id/status', async (req, res) => {
    const filter = { _id: id(req.params.id), owner: req.user._id };
    const previous = found(await Deployment.findOne(filter));
    const { status } = fields(req.body, ['status']);
    check(transitions[previous.status]?.includes(status), 'Invalid deployment transition.');
    await withProjectLock(previous.project, async () => {
      const now = new Date();
      const deployment = await Deployment.findOneAndUpdate(
        { ...filter, status: previous.status },
        {
          $set: { status, [status === 'running' ? 'startedAt' : 'finishedAt']: now },
          $push: { history: { status, at: now } },
        },
        { returnDocument: 'after' },
      );
      check(deployment, 'Status changed. Refresh and retry.', 409);
      res.json({ deployment });
    });
  });
  return router;
}
