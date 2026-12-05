import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.join(here, '..', 'server');
const clientDir = path.join(here, '..', 'client');

const serverEnv = dotenv.config({ path: path.join(serverDir, '.env'), processEnv: {}, quiet: true }).parsed ?? {};
const testDb = serverEnv.DATABASE_URL_TEST;
if (!testDb || testDb === serverEnv.DATABASE_URL) {
  throw new Error('DATABASE_URL_TEST ausente ou igual ao banco de desenvolvimento (server/.env).');
}

// Portas próprias: o e2e nunca reaproveita o servidor de desenvolvimento, que
// fala com o banco de verdade.
const API_PORT = 3101;
const WEB_PORT = 5174;
export const WEBHOOK_SECRET = 'segredo-de-teste-e2e';
// Criado pelo seed no banco de teste (server/src/db/seed.js).
export const ADMIN = { email: 'admin@e2e.dev', password: 'admin-e2e-123' };

export default defineConfig({
  testDir: './tests',
  outputDir: './results',
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    screenshot: 'on',
    trace: 'retain-on-failure',
    locale: 'pt-BR',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // Reset + seed no mesmo comando, antes de subir: resetar com o servidor
      // já conectado deixaria planos de query velhos no pool do Prisma.
      command: 'npx prisma migrate reset --force && node server.js',
      cwd: serverDir,
      url: `http://localhost:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        DATABASE_URL: testDb,
        PORT: String(API_PORT),
        CLIENT_URL: `http://localhost:${WEB_PORT}`,
        API_URL: `http://localhost:${API_PORT}`,
        MP_WEBHOOK_SECRET: WEBHOOK_SECRET,
        ADMIN_EMAIL: ADMIN.email,
        ADMIN_PASSWORD: ADMIN.password,
        NODE_ENV: 'test',
        // Fotos enviadas pelo admin nos testes: fora de server/uploads.
        UPLOAD_DIR: path.join(here, '.uploads'),
      },
    },
    {
      command: `npm run dev -- --port ${WEB_PORT} --strictPort`,
      cwd: clientDir,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { API_PROXY_TARGET: `http://localhost:${API_PORT}` },
    },
  ],
});
