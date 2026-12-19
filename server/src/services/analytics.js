import { HealthCheck } from '../models/HealthCheck.js';
import { choice } from '../http.js';
const hour = 3600000;
const ranges = { '24h': [24, 1], '7d': [168, 6], '30d': [720, 24] };

function summarize(samples) {
  const totals = samples.reduce(
    (sum, s) => ({
      count: sum.count + s.count,
      available: sum.available + s.available,
      latency: sum.latency + s.latency,
    }),
    { count: 0, available: 0, latency: 0 },
  );
  const { count, available, latency } = totals;
  return {
    count,
    available,
    uptime: count ? Math.round((10000 * available) / count) / 100 : null,
    responseTimeMs: available ? Math.round(latency / available) : null,
  };
}
export async function analytics(filter, range = '24h', now = new Date()) {
  const [hours, width] = ranges[choice(range, Object.keys(ranges))];
  const from = new Date(now - hours * hour);
  const bucket = width * hour;
  const rows = await HealthCheck.aggregate([
    { $match: { ...filter, checkedAt: { $gte: from, $lt: now } } },
    {
      $group: {
        _id: { $floor: { $divide: [{ $subtract: ['$checkedAt', from] }, bucket] } },
        count: { $sum: 1 },
        available: { $sum: { $cond: [{ $eq: ['$status', 'down'] }, 0, 1] } },
        latency: { $sum: { $cond: [{ $eq: ['$status', 'down'] }, 0, '$responseTimeMs'] } },
      },
    },
  ]);
  const series = Array.from({ length: hours / width }, (_, i) => ({
    at: new Date(+from + i * bucket),
    ...summarize(rows.filter((r) => r._id === i)),
  }));
  return { range, ...summarize(rows), series, observedBuckets: rows.length };
}
