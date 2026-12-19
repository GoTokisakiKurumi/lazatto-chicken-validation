#!/usr/bin/env node
import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
dotenv.config({ path: path.join(PROJECT_ROOT, '.env') });
const [{ LazattoApi }, { createApiRouter }, { errorHandler, notFoundHandler }, { createAuth, createLoginLimiter }, { createSessionStore }, { migrateLegacyData }] = await Promise.all([
  import('./src/integrations/lazattoApi.js'),
  import('./src/http/routes.js'),
  import('./src/http/errors.js'),
  import('./src/http/auth.js'),
  import('./src/http/sessions.js'),
  import('./src/storage/migrateLegacy.js')
]);


// Dapatkan ip address perangkat
function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const network of interfaces[name] || []) {
      if (network.family === 'IPv4' && !network.internal) {
          return network.address;
      }
    }
  }

  return null;
}

const HOST = process.env.HOST || getLocalIP();
const PORT = Number(process.env.PORT || 3000);

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error('PORT harus berupa bilangan bulat antara 1 dan 65535.');
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

// createApiClient dibuat per login (kredensial dari form), bukan dari .env.
export function createApp({
  createApiClient = (credentials) => new LazattoApi(process.env, credentials),
  sessions = createSessionStore(),
  limiter = createLoginLimiter()
} = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);
  app.use(express.json({ limit: '256kb' }));
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  app.get('/api/health', (_req, res) => {
    res.json({ success: true, message: 'Lazatto Chicken API berjalan' });
  });

  const auth = createAuth({ createApiClient, sessions, limiter });
  app.use('/api/auth', auth.router);
  app.use('/api', auth.requireSession, createApiRouter());
  if (fs.existsSync(PUBLIC_DIR)) app.use(express.static(PUBLIC_DIR));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

export const app = createApp();

export async function startServer() {
  const migration = await migrateLegacyData();
  if (migration.migrated) {
    console.log(`Data lama dipindahkan ke data/outlets/${migration.outlet} (cadangan: ${path.relative(PROJECT_ROOT, migration.backup)}).`);
  }
  if (!LOOPBACK_HOSTS.has(HOST)) {
    console.warn(`PERINGATAN: HOST ${HOST} membuka server ke jaringan. Login lewat HTTP biasa mengirim password tanpa enkripsi; gunakan HTTPS (reverse proxy) dan atur TRUST_PROXY.`);
  }
  const server = app.listen(PORT, HOST);

  server.once('listening', () => {
    const address = server.address();
    console.log(`Lazatto Chicken API berjalan di http://${HOST}:${address.port}`);
  });

  const shutdown = (signal) => {
    console.log(`\nMenerima ${signal}, mematikan server...`);
    server.close((error) => {
      if (error) {
        console.error('Gagal mematikan server dengan bersih:', error);
        process.exitCode = 1;
        return;
      }
      console.log('Server berhenti.');
    });
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  return server;
}

const isMain = process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  startServer().catch((error) => {
    console.error('Gagal menjalankan server:', error.message);
    process.exitCode = 1;
  });
}
