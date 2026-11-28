import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import { createSchema, createYoga } from 'graphql-yoga';
import type { AppDeps } from './context';
import { makeResolvers } from './resolvers';
import { bearerFrom } from './auth';
import { getConnInfo } from '@hono/node-server/conninfo';
import { clientIp } from './rateLimit';
import { injectIntoIndexHtml, shareMetaTags } from './share/meta';
import { OgRenderer } from './share/og';

export const TYPE_DEFS = readFileSync(new URL('./schema.graphql', import.meta.url), 'utf8');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

export function createApp(deps: AppDeps, opts: { fontDir: string; serveWeb: boolean }) {
  const yoga = createYoga({
    schema: createSchema({ typeDefs: TYPE_DEFS, resolvers: makeResolvers(deps) as never }),
    graphqlEndpoint: '/graphql',
    context: ({ request, socketIp }: { request: Request; socketIp?: string }) => ({
      token: bearerFrom(request),
      ip: clientIp(request, socketIp, deps.cfg.trustProxy),
    }),
    landingPage: false,
    logging: 'warn',
  });
  const og = new OgRenderer(opts.fontDir, deps.publicDir, deps.storageDir);
  const app = new Hono();

  app.use('*', async (c, next) => {
    await next();
    c.header('X-Robots-Tag', 'noindex, nofollow');
  });

  app.on(['GET', 'POST', 'OPTIONS'], '/graphql', (c) => {
    let socketIp: string | undefined;
    try {
      socketIp = getConnInfo(c).remote.address;
    } catch {
      /* not running under @hono/node-server (tests) */
    }
    return yoga.fetch(c.req.raw, { socketIp });
  });
  app.get('/healthz', (c) => c.json({ ok: true }));

  app.get('/og/:file', async (c) => {
    const file = c.req.param('file');
    if (!file.endsWith('.png')) return c.notFound();
    const card = await deps.prisma.ocCard.findUnique({ where: { id: file.slice(0, -4) } });
    if (!card) return c.text('Not found', 404);
    const png = await og.render(card);
    return new Response(new Uint8Array(png), {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400, immutable', 'X-Robots-Tag': 'noindex, nofollow' },
    });
  });

  app.get('/generated/:file', async (c) => {
    const file = path.basename(c.req.param('file'));
    if (!/^[0-9a-f-]{36}\.(png|jpg|webp)$/.test(file)) return c.text('Not found', 404);
    try {
      const buf = await readFile(path.join(deps.storageDir, file));
      return new Response(new Uint8Array(buf), { headers: { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable' } });
    } catch {
      return c.text('Not found', 404);
    }
  });

  // Share route: server-rendered OG/Twitter tags on top of the built SPA shell.
  // Same HTML for every user agent (no bot sniffing / cloaking). Unknown ids get a real 404.
  const indexPath = path.join(deps.webDistDir, 'index.html');
  const indexHtml = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : null;
  app.get('/remix/:id', async (c) => {
    const card = await deps.prisma.ocCard.findUnique({ where: { id: c.req.param('id') } });
    if (!card) return c.html('<!doctype html><meta name="robots" content="noindex, nofollow"><title>Card not found</title><h1>Card not found</h1>', 404);
    const shell = indexHtml ?? '<!doctype html><html><head><meta name="robots" content="noindex, nofollow"></head><body><p>Run <code>npm run demo</code> to serve the web app here.</p></body></html>';
    return c.html(injectIntoIndexHtml(shell, shareMetaTags(card, deps.cfg.publicBaseUrl)), 200, { 'Cache-Control': 'public, max-age=300' });
  });

  if (opts.serveWeb && indexHtml) {
    app.get('*', async (c) => {
      const rel = decodeURIComponent(new URL(c.req.url).pathname);
      const safe = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
      const file = path.join(deps.webDistDir, safe);
      if (file.startsWith(deps.webDistDir) && path.extname(file)) {
        try {
          const buf = await readFile(file);
          const cache = safe.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=300';
          return new Response(new Uint8Array(buf), { headers: { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': cache } });
        } catch {
          return c.text('Not found', 404);
        }
      }
      return c.html(indexHtml);
    });
  }
  return app;
}
