import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { PrismaClient } from '@prisma/client';
import { createApp } from './app';
import { loadConfig } from './config';
import { makePubSub } from './context';
import { OpenRouterImageGenerator } from './generation/openRouter';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiRoot = path.resolve(here, '..'); // works for src/ (tsx) and dist/ (bundle)
const cfg = loadConfig();
const prisma = new PrismaClient();
const generator = new OpenRouterImageGenerator(cfg);

if (!cfg.openRouterApiKey) {
  console.warn('[openrouter] WARNING: OPENROUTER_API_KEY is not set. Cards, funnel and drawer work; generateRemix returns GENERATION_UNAVAILABLE.');
} else {
  void generator.checkModel();
}

const app = createApp(
  {
    prisma, cfg, generator, pubsub: makePubSub(),
    // STORAGE_DIR lets a host mount a persistent disk for generated images (e.g. Render disk at /var/data).
    storageDir: process.env.STORAGE_DIR ? path.resolve(process.env.STORAGE_DIR) : path.join(apiRoot, 'storage', 'generated'),
    webDistDir: process.env.WEB_DIST_DIR ? path.resolve(process.env.WEB_DIST_DIR) : path.resolve(apiRoot, '..', 'web', 'dist'),
    publicDir: path.resolve(apiRoot, '..', 'web', 'public'),
  },
  { fontDir: path.join(apiRoot, 'assets', 'fonts'), serveWeb: process.env.SERVE_WEB !== '0' },
);

serve({ fetch: app.fetch, port: cfg.port }, (info) => {
  console.log(`[api] listening on http://localhost:${info.port} (GraphQL at /graphql, model ${cfg.openRouterImageModel})`);
});

const shutdown = async () => {
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
