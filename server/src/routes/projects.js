import { retire } from '../services/incidents.js';
import { snapshots } from '../services/health.js';
import { Router } from 'express';
import { Project } from '../models/Project.js';
import { fields, check, text, link, list, id, choice, found } from '../http.js';
import { changeProject, cleanupProject, owned, withProjectLock } from '../services/projects.js';

function applyProject(project, body) {
  fields(body, ['name', 'description', 'framework', 'repositoryUrl']);
  if (project.isNew || 'name' in body) {
    project.name = text(body.name, 'project name (2–80 characters)', 80, 2);
    project.normalizedName = project.name.toLowerCase();
  }
  if ('description' in body) project.description = text(body.description, 'description', 500);
  if ('framework' in body) project.framework = text(body.framework, 'framework');
  if ('repositoryUrl' in body) project.repositoryUrl = link(body.repositoryUrl);
}

function rename(item, siblings, value) {
  const name = text(value, 'name', 80, 1);
  check(
    !siblings.some(
      (other) => other.id !== item.id && other.name.toLowerCase() === name.toLowerCase(),
    ),
    'Name already in use.',
    409,
  );
  item.name = name;
}

function updateEnvironment(item, siblings, body) {
  fields(body, ['name', 'type', 'branch', 'url']);
  if (item.isNew || 'name' in body) rename(item, siblings, body.name);
  if (item.isNew || 'type' in body)
    item.type = choice(body.type, ['development', 'staging', 'production', 'custom']);
  if ('branch' in body) item.branch = text(body.branch, 'branch');
  if ('url' in body) item.url = link(body.url);
}

function updateService(item, siblings, body, targets) {
  fields(body, ['name', 'type', 'monitoringEnabled', 'monitorTargetId']);
  if (item.isNew || 'name' in body) rename(item, siblings, body.name);
  if (item.isNew || 'type' in body)
    item.type = choice(body.type, ['frontend', 'backend', 'database', 'cache', 'other']);
  if (!('monitoringEnabled' in body || 'monitorTargetId' in body)) return;
  const enabled =
    body.monitoringEnabled === undefined ? item.monitoringEnabled : body.monitoringEnabled;
  check(typeof enabled === 'boolean', 'Invalid monitoring selection.');
  const key = body.monitorTargetId === undefined ? item.monitorTargetId : body.monitorTargetId;
  check(typeof key === 'string', 'Invalid monitoring target.');
  if (body.monitorTargetId || enabled)
    check(
      targets.some((t) => t.id === key),
      'Select an approved monitoring target.',
    );
  check(
    !item.monitorTargetId || !key || key === item.monitorTargetId,
    'Create a new service to monitor a different target.',
  );
  if (enabled && !item.monitoringEnabled) item.monitoringSince = new Date();
  item.monitoringEnabled = enabled;
  if (key) item.monitorTargetId = key;
}

export function projectsRouter({ targets = [] } = {}) {
  const router = Router();
  router.get('/', async (req, res) => {
    const filter = { owner: req.user._id, deleting: false };
    if (req.query.search) {
      const term = text(req.query.search, 'search', 80).toLowerCase();
      filter.normalizedName = { $regex: term.replace(/[.*+?^${}()|[\]\\]/g, (c) => '\\' + c) };
    }
    const result = await list(Project, filter, req.query, { updatedAt: -1, _id: -1 });
    result.items = await snapshots(result.items, targets);
    res.json(result);
  });
  router.post('/', async (req, res) => {
    const project = new Project({ owner: req.user._id });
    applyProject(project, req.body);
    await project.save();
    res.status(201).json({ project });
  });
  router.get('/:projectId', async (req, res) => {
    const project = await owned(req.user._id, req.params.projectId);
    res.json({ project: (await snapshots([project], targets))[0] });
  });
  router.patch(
    '/:projectId',
    changeProject(async (req, res, project) => {
      applyProject(project, req.body);
      await project.save();
      res.json({ project });
    }),
  );
  router.delete('/:projectId', (req, res) =>
    withProjectLock(id(req.params.projectId), async () => {
      const project = found(
        await Project.findOneAndUpdate(
          { _id: req.params.projectId, owner: req.user._id },
          { $set: { deleting: true } },
          { returnDocument: 'after' },
        ),
      );
      await cleanupProject(project);
      res.sendStatus(204);
    }),
  );
  router.get('/:projectId/targets', async (req, res) => {
    await owned(req.user._id, req.params.projectId);
    res.json({
      items: targets.filter((t) => t.owner === req.user.id).map(({ id, label }) => ({ id, label })),
    });
  });
  for (const services of [false, true]) {
    const base = '/:projectId/environments' + (services ? '/:environmentId/services' : '');
    const member = base + (services ? '/:serviceId' : '/:environmentId');
    const update = changeProject(async (req, res, project) => {
      const rows = services
        ? found(project.environments.id(id(req.params.environmentId))).services
        : project.environments;
      const adding = req.method === 'POST';
      if (adding) check(rows.length < 10, 'Limit of 10 entries reached.', 409);
      const item = adding
        ? rows.create({})
        : found(rows.id(id(services ? req.params.serviceId : req.params.environmentId)));
      const stopped =
        req.method === 'DELETE' ? (services ? [item._id] : item.services.map((s) => s._id)) : [];
      if (req.method === 'DELETE') {
        item.deleteOne();
      } else {
        if (services)
          updateService(
            item,
            rows,
            req.body,
            targets.filter((t) => t.owner === req.user.id),
          );
        else updateEnvironment(item, rows, req.body);
        if (adding) rows.push(item);
      }
      if (services && item.monitoringEnabled === false) stopped.push(item._id);
      await project.save();
      if (stopped.length) await retire(req.user._id, stopped);
      if (req.method === 'DELETE') return res.sendStatus(204);
      res.status(adding ? 201 : 200).json({ project });
    });
    router.post(base, update);
    router.patch(member, update);
    router.delete(member, update);
  }
  return router;
}
