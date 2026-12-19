import { Router } from 'express';
import { Project } from '../models/Project.js';
import { Deployment } from '../models/Deployment.js';
import { HealthCheck } from '../models/HealthCheck.js';
import { snapshots } from '../services/health.js';
import { analytics } from '../services/analytics.js';

export function dashboardRouter({ targets = [] }) {
  const router = Router();
  router.get('/dashboard', async (req, res) => {
    const owner = req.user._id;
    const since = new Date(Date.now() - 86400000);
    const [projects, recent, failures, active, stats, latest, deployments] = await Promise.all([
      Project.find({ owner, deleting: false })
        .sort({ updatedAt: -1 })
        .then((rows) => snapshots(rows, targets)),
      Deployment.find({ owner }).sort({ createdAt: -1 }).limit(5),
      Deployment.countDocuments({ owner, status: 'failed', finishedAt: { $gte: since } }),
      HealthCheck.countDocuments({ owner, 'incident.status': 'open' }),
      analytics({ owner }),
      HealthCheck.findOne({ owner }).sort({ checkedAt: -1 }).select('checkedAt'),
      Deployment.countDocuments({ owner }),
    ]);
    const health = { healthy: 0, down: 0, degraded: 0, unknown: 0, unmonitored: 0 };
    let monitored = 0,
      services = 0;
    for (const p of projects) {
      health[p.health]++;
      monitored += p.monitored;
      services += p.services;
    }
    res.json({
      total: projects.length,
      health,
      monitored,
      services,
      recent,
      failures,
      active,
      stats,
      deployments,
      lastCheck: latest?.checkedAt ?? null,
      projects: projects
        .slice(0, 5)
        .map(({ _id, name, health, monitored, services }) => ({
          _id,
          name,
          health,
          monitored,
          services,
        })),
    });
  });
  return router;
}
