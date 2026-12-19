import { HealthCheck } from '../models/HealthCheck.js';

export const staleMs = 15 * 60000;
export function rollup(statuses) {
  if (statuses.includes('down')) return 'down';
  if (statuses.includes('degraded')) return 'degraded';
  if (statuses.some((s) => ['unknown', 'stale'].includes(s))) return 'unknown';
  if (statuses.includes('healthy')) return 'healthy';
  return 'unmonitored';
}

export function healthSnapshot(project, latest, targets, now = Date.now()) {
  const p = project.toObject();
  for (const env of p.environments) {
    for (const service of env.services) {
      const sample = latest.get(String(service._id));
      const configured = targets.some(
        (t) => t.id === service.monitorTargetId && t.owner === String(p.owner),
      );
      const current = sample && sample.checkedAt >= service.monitoringSince;
      if (!service.monitoringEnabled)
        service.health = service.monitorTargetId ? 'disabled' : 'not configured';
      else if (!configured) service.health = 'not configured';
      else if (!current) service.health = 'unknown';
      else if (now - sample.checkedAt > staleMs) service.health = 'stale';
      else service.health = sample.status === 'up' ? 'healthy' : sample.status;
      service.canCheck = service.monitoringEnabled && configured;
      service.lastCheck = current
        ? {
            checkedAt: sample.checkedAt,
            responseTimeMs: sample.responseTimeMs,
            statusCode: sample.statusCode,
            errorCategory: sample.errorCategory,
          }
        : null;
    }
    env.health = rollup(env.services.map((s) => s.health));
  }
  const production = p.environments.filter((e) => e.type === 'production');
  const relevant = production.length ? production : p.environments;
  p.health = rollup(relevant.map((e) => e.health));
  const services = p.environments.flatMap((e) => e.services);
  p.monitored = services.filter((s) => s.canCheck).length;
  p.services = services.length;
  return p;
}

export async function snapshots(projects, targets) {
  if (!projects.length) return [];
  const rows = await HealthCheck.aggregate([
    { $match: { owner: projects[0].owner, project: { $in: projects.map((p) => p._id) } } },
    { $sort: { checkedAt: -1, _id: -1 } },
    { $group: { _id: '$serviceId', latest: { $first: '$$ROOT' } } },
  ]).allowDiskUse(true);
  const latest = new Map(rows.map((row) => [String(row._id), row.latest]));
  return projects.map((p) => healthSnapshot(p, latest, targets));
}
