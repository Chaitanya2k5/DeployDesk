import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { Integration } from '../models/Integration.js';
import { providers, seal, unseal, verifyProvider } from '../services/providers.js';
import { choice, check, fields } from '../http.js';

export function integrationsRouter({ integrationKey, providerRequest, targets = [] }) {
  const router = Router();
  const limit = rateLimit({
    windowMs: 60000,
    limit: 10,
    keyGenerator: (req) => req.user.id,
    message: { message: 'Too many verification attempts. Wait a minute.' },
  });
  router.get('/', async (req, res) => {
    const records = await Integration.find({ owner: req.user._id }).lean();
    const items = Object.entries(providers).map(([id, { name }]) => {
      const record = records.find((row) => row.provider === id);
      return {
        id,
        name,
        saved: !!record,
        checkedAt: record?.checkedAt,
        host: record?.host,
        status: integrationKey ? record?.status || 'not connected' : 'configuration required',
      };
    });
    res.json({
      items,
      enabled: !!integrationKey,
      targets: targets.filter((t) => t.owner === req.user.id).length,
    });
  });
  router.post('/:provider', limit, async (req, res) => {
    const provider = choice(req.params.provider, Object.keys(providers));
    check(integrationKey, 'Connection storage is not configured.', 503);
    const { token, host = '' } = fields(req.body, ['token', 'host']);
    check(
      typeof token === 'string' && /^[!-~]{8,4096}$/.test(token) && typeof host === 'string',
      'Invalid credentials.',
    );
    const identity = { owner: req.user._id, provider, host };
    const valid = await verifyProvider(provider, host, token, providerRequest);
    check(valid, 'Verification failed. Check access, token permissions and connectivity.', 422);
    await Integration.updateOne(
      { owner: req.user._id, provider },
      {
        $set: {
          host,
          status: 'connected',
          checkedAt: new Date(),
          encrypted: seal(token, integrationKey, identity),
        },
      },
      { upsert: true },
    );
    res.sendStatus(204);
  });
  router.post('/:provider/verify', limit, async (req, res) => {
    const provider = choice(req.params.provider, Object.keys(providers));
    check(integrationKey, 'Connection storage is not configured.', 503);
    const row = await Integration.findOne({ owner: req.user._id, provider }).select('+encrypted');
    check(row, 'Connection not found.', 404);
    let valid = false;
    try {
      valid = await verifyProvider(provider, row.host, unseal(row, integrationKey), providerRequest);
    } catch {
      /* Includes revoked or unavailable encryption keys. */
    }
    await Integration.updateOne(
      { _id: row._id, owner: req.user._id, encrypted: row.encrypted },
      { $set: { status: valid ? 'connected' : 'connection error', checkedAt: new Date() } },
    );
    res.sendStatus(204);
  });
  router.delete('/:provider', async (req, res) => {
    await Integration.deleteOne({
      owner: req.user._id,
      provider: choice(req.params.provider, Object.keys(providers)),
    });
    res.sendStatus(204);
  });
  return router;
}
