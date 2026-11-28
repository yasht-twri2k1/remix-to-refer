import { defineConfig } from '@playwright/test';

const E2E_DB = process.env.E2E_DATABASE_URL ?? 'postgresql://r2r:r2r@localhost:5432/r2r_e2e?schema=public';
const env = {
  DATABASE_URL: E2E_DB,
  PORT: '4100',
  PUBLIC_BASE_URL: 'http://localhost:4100',
  OPENROUTER_API_KEY: 'sk-or-test-e2e',
  OPENROUTER_BASE_URL: 'http://localhost:4010/api/v1',
  OPENROUTER_TIMEOUT_MS: '10000',
  MAX_GENERATIONS_PER_SESSION: '3',
};

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  workers: 1,
  use: {
    baseURL: 'http://localhost:4100',
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  webServer: [
    { command: 'node e2e/stub-openrouter.mjs', port: 4010, reuseExistingServer: false },
    {
      command: 'npm run build && cd apps/api && npx prisma migrate deploy && npx tsx ../../e2e/reset-db.ts && npx tsx prisma/seed.ts && node dist/index.js',
      port: 4100,
      timeout: 180_000,
      reuseExistingServer: false,
      env,
    },
  ],
});
