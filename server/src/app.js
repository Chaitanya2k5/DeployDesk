import { integrationsRouter } from './routes/integrations.js';
import { createMonitor } from './services/monitoring.js';
import { monitoringRouter } from './routes/monitoring.js';
import { dashboardRouter } from './routes/dashboard.js';
import { deploymentsRouter } from './routes/deployments.js';
import { projectsRouter } from './routes/projects.js';
import { ApiError } from './http.js';
import { rateLimit } from 'express-rate-limit';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { authRouter, requestSecurity, requireUser } from './auth.js';
import { renderProxyMiddleware } from './proxy.js';

const webRoot = path.resolve(import.meta.dirname, '../../client/dist');

export function createApp(auth, options = {}) {
  const app = express();
  const trustProxy =
    options.trustProxy ?? (auth.secure && options.trustLoopbackProxy ? 'loopback' : false);
  if (trustProxy) app.set('trust proxy', trustProxy);
  if (typeof trustProxy === 'function' && trustProxy.isRenderProxy) {
    app.use(renderProxyMiddleware());
  }
  app.use(
    helmet({
      contentSecurityPolicy: auth.secure
        ? undefined
        : { directives: { upgradeInsecureRequests: null } },
      strictTransportSecurity: auth.secure,
    }),
  );
  app.use(express.json({ limit: '12kb' }));
  app.use(cookieParser());
  app.use('/api/v1', requestSecurity(auth.origin));
  app.get('/api/v1/healthz', (_req, res) => {
    const ready = (options.isDatabaseReady ?? (() => mongoose.connection.readyState === 1))();
    res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable' });
  });
  app.use('/api/v1/auth', authRouter(auth));
  app.use(
    [
      '/api/v1/projects',
      '/api/v1/dashboard',
      '/api/v1/deployments',
      '/api/v1/incidents',
      '/api/v1/integrations',
      '/api/v1/monitoring',
    ],
    requireUser(auth.secret),
    rateLimit({
      windowMs: 60000,
      limit: 180,
      keyGenerator: (req) => req.user.id,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { message: 'Request limit reached. Try again shortly.' },
    }),
  );
  app.use('/api/v1/projects', projectsRouter(options));
  app.use('/api/v1', deploymentsRouter());
  app.use('/api/v1', dashboardRouter(options));
  app.locals.monitor = createMonitor(options);
  app.use('/api/v1', monitoringRouter(options, app.locals.monitor));
  app.use('/api/v1/integrations', integrationsRouter(options));
  app.use('/api', (_req, res) => res.status(404).json({ message: 'Unknown API route.' }));

  app.use(express.static(webRoot));
  app.get(
    [
      '/',
      '/login',
      '/register',
      '/dashboard',
      '/projects',
      '/projects/*path',
      '/deployments',
      '/monitoring',
      '/incidents',
      '/integrations',
    ],
    (_req, res) => {
      res.sendFile(path.join(webRoot, 'index.html'));
    },
  );

  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ApiError) return res.status(error.status).json({ message: error.message });
    if (error.code === 11000)
      return res.status(409).json({ message: 'This name or record already exists.' });
    if (error.name === 'VersionError')
      return res.status(409).json({ message: 'Record changed. Refresh and try again.' });
    if (error.name === 'ValidationError')
      return res.status(400).json({ message: 'Check the submitted values.' });
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ message: 'Request too large.' });
    }
    if (error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ message: 'Invalid request.' });
    }
    res.status(500).json({ message: 'Unable to process the request. Please try again.' });
  });
  return app;
}
