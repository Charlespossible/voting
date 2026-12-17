import fs from 'node:fs';
import path from 'node:path';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { adminRouter, idParam } from './admin';
import { config, requireSecret, root } from './config';
import { rows } from './db';
import { AppError } from './errors';
import { voteRouter } from './vote';

export function createApp() {
  requireSecret();
  const app = express();
  app.set('trust proxy', config.trustProxy);
  // upgrade-insecure-requests would break testing over plain HTTP on a local network.
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
  app.use(express.json({ limit: '500kb' }));
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  app.use('/api/admin', adminRouter);
  app.use('/api/vote', voteRouter);

  app.get('/api/photos/:id', async (req, res) => {
    const [candidate] = await rows<{ photo: Buffer | null }>('SELECT photo FROM candidates WHERE id = $1', [idParam(req)]);
    if (!candidate?.photo) throw new AppError(404, 'No photo.');
    res.type('image/jpeg').set('Cache-Control', 'private, max-age=60').send(candidate.photo);
  });

  app.use('/api', () => { throw new AppError(404, 'Not found.'); });

  const client = path.join(root, 'dist', 'client');
  if (fs.existsSync(client)) {
    app.use(express.static(client));
    app.get('/{*path}', (_req, res) => { res.sendFile(path.join(client, 'index.html')); });
  }

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof AppError) res.status(err.status).json({ error: err.message });
    else if (err instanceof ZodError) res.status(400).json({ error: err.issues[0].message });
    else if (err.status >= 400 && err.status < 500) res.status(err.status).json({ error: 'That request could not be read.' });
    else {
      console.error(err);
      res.status(500).json({ error: 'Something went wrong on the server. Try again.' });
    }
  };
  app.use(onError);
  return app;
}
