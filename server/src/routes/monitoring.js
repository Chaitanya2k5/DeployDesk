import { Deployment } from '../models/Deployment.js';
import { Router } from 'express';
import { HealthCheck } from '../models/HealthCheck.js';
import { Project } from '../models/Project.js';
import { owned } from '../services/projects.js';
import { snapshots } from '../services/health.js';
import { analytics } from '../services/analytics.js';
import { choice, fields, found, id, list } from '../http.js';

export function monitoringRouter({ targets = [] }, monitor) {
  const router = Router();
  router.get(['/monitoring', '/projects/:projectId/health'], async (req, res) => {
    const rows = req.params.projectId
      ? [await owned(req.user._id, req.params.projectId)]
      : await Project.find({ owner: req.user._id, deleting: false });
    res.json({ projects: await snapshots(rows, targets) });
  });
  router.post('/projects/:projectId/health/check', async (req, res) => {
    const { serviceId } = fields(req.body, ['serviceId']);
    const sample = await monitor.run(req.user._id, id(req.params.projectId), id(serviceId));
    res.json({ sample });
  });
  router.get('/projects/:projectId/analytics', async (req, res) => {
    const p = await owned(req.user._id, req.params.projectId);
    const filter = { owner: p.owner, project: p._id };
    if (req.query.serviceId) {
      const key = id(req.query.serviceId);
      filter.serviceId = found(p.environments.flatMap((e) => e.services).find((s) => s.id === key))._id;
    }
    const [stats, success, total, incidents] = await Promise.all([
      analytics(filter, req.query.range),
      Deployment.countDocuments({ owner: p.owner, project: p._id, status: 'success' }),
      Deployment.countDocuments({
        owner: p.owner,
        project: p._id,
        status: { $in: ['success', 'failed'] },
      }),
      HealthCheck.find({ ...filter, 'incident.status': 'resolved' })
        .sort({ checkedAt: -1 })
        .limit(5),
    ]);
    res.json({ ...stats, success, total, incidents });
  });
  router.get(['/incidents', '/projects/:projectId/incidents'], async (req, res) => {
    const filter = { owner: req.user._id, 'incident.status': { $exists: true } };
    const project = req.params.projectId || req.query.projectId;
    if (project) filter.project = (await owned(req.user._id, project))._id;
    if (req.query.status)
      filter['incident.status'] = choice(req.query.status, ['open', 'resolved', 'retired']);
    res.json(await list(HealthCheck, filter, req.query, { checkedAt: -1, _id: -1 }));
  });
  router.get('/incidents/:id', async (req, res) => {
    const incident = found(
      await HealthCheck.findOne({
        _id: id(req.params.id),
        owner: req.user._id,
        'incident.status': { $exists: true },
      }),
    );
    res.json({ incident });
  });
  return router;
}
