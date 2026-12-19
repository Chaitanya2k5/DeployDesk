import { HealthCheck } from '../models/HealthCheck.js';
import { staleMs } from './health.js';

const retention = 30 * 86400000;
export async function record(snapshot) {
  const { owner, serviceId, checkedAt, status } = snapshot;
  const existing = await HealthCheck.findOne({ owner, serviceId, 'incident.status': 'open' });
  const expiresAt = new Date(+checkedAt + retention);
  if (!existing && status === 'down') {
    return HealthCheck.create({
      ...snapshot,
      incident: {
        status: 'open',
        startedAt: checkedAt,
        lastFailedAt: checkedAt,
        failedChecks: 1,
        hasGaps: false,
      },
    });
  }
  const sample = await HealthCheck.create({ ...snapshot, expiresAt });
  if (existing) {
    const incident = existing.incident;
    if (checkedAt - incident.lastFailedAt > staleMs) incident.hasGaps = true;
    if (status === 'down') {
      incident.lastFailedAt = checkedAt;
      incident.failedChecks++;
    } else {
      incident.status = 'resolved';
      incident.recoveredAt = checkedAt;
      incident.durationMs = checkedAt - incident.startedAt;
      incident.recoveryStatus = status;
      existing.expiresAt = expiresAt;
    }
    await existing.save();
  }
  return sample;
}

// Removing or disabling a service ends observation without claiming a recovery.
export async function retire(owner, serviceIds) {
  await HealthCheck.updateMany(
    { owner, serviceId: { $in: serviceIds }, 'incident.status': 'open' },
    {
      $set: {
        'incident.status': 'retired',
        'incident.hasGaps': true,
        expiresAt: new Date(Date.now() + retention),
      },
    },
  );
}
