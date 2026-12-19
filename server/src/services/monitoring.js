import { Project } from '../models/Project.js';
import { owned, withProjectLock } from './projects.js';
import { probe } from './outbound.js';
import { record } from './incidents.js';
import { check, found } from '../http.js';

const interval = 300000;
export function createMonitor({ targets = [], observe = probe } = {}) {
  const active = new Map(),
    cooldown = new Map();
  let timer, cycle;
  const targetFor = (owner, s) =>
    s.monitoringEnabled &&
    targets.find((t) => t.owner === String(owner) && t.id === s.monitorTargetId);
  async function run(owner, projectId, serviceId, manual = true) {
    const project = await owned(owner, projectId);
    const env = found(project.environments.find((e) => e.services.id(serviceId)));
    const service = env.services.id(serviceId);
    const target = targetFor(owner, service);
    check(target, 'Monitoring is unavailable for this service.', 409);
    // A manual request can occupy a worker slot during a scheduled sweep.
    // Wait for capacity instead of dropping the remaining scheduled services.
    while (!manual && !active.has(serviceId) && active.size >= 3) {
      await Promise.race(active.values());
    }
    check(
      !active.has(serviceId) && active.size < 3,
      'A check is already in progress. Try again shortly.',
      429,
    );
    if (manual) {
      check(!(cooldown.get(serviceId) > Date.now()), 'Wait a minute between checks.', 429);
      cooldown.set(serviceId, Date.now() + 60000);
    }
    const slot = Promise.withResolvers();
    active.set(serviceId, slot.promise);
    try {
      let observation;
      try {
        observation = await observe(target);
      } catch {
        check(false, 'The monitoring target could not be checked safely.', 409);
      }
      return await withProjectLock(projectId, async () => {
        const current = await owned(owner, projectId);
        const latest = current.environments.id(env.id)?.services.id(serviceId);
        check(
          latest &&
            targetFor(owner, latest) === target &&
            +latest.monitoringSince === +service.monitoringSince,
          'Monitoring changed during this check.',
          409,
        );
        return record({
          owner,
          project: current._id,
          environmentId: env._id,
          serviceId,
          projectName: current.name,
          environmentName: env.name,
          serviceName: latest.name,
          ...observation,
          checkedAt: new Date(),
        });
      });
    } finally {
      active.delete(serviceId);
      slot.resolve();
    }
  }
  async function sweep() {
    for (const [key, until] of cooldown) if (until <= Date.now()) cooldown.delete(key);
    const pending = [];
    for await (const p of Project.find({
      deleting: false,
      'environments.services.monitoringEnabled': true,
    })) {
      for (const e of p.environments)
        for (const s of e.services) {
          if (targetFor(p.owner, s)) pending.push([p.owner, p.id, s.id, false]);
        }
    }
    async function worker() {
      while (pending.length) {
        try {
          await run(...pending.pop());
        } catch {
          console.warn('Scheduled check skipped or unavailable.');
        }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
  }
  function tick() {
    if (!cycle)
      cycle = sweep()
        .catch(() => console.error('Monitoring cycle failed.'))
        .finally(() => {
          cycle = null;
        });
    return cycle;
  }
  return {
    run,
    tick,
    start() {
      if (!targets.length || timer) return;
      tick();
      timer = setInterval(tick, interval);
      timer.unref();
    },
    async stop() {
      clearInterval(timer);
      timer = null;
      await cycle;
    },
  };
}
