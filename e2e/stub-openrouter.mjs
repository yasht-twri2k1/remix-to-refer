// TEST-ONLY stand-in for OpenRouter's HTTP API, used by Playwright so the end-to-end run
// needs no key and spends no money. The app itself has no fake generator: it simply points
// OPENROUTER_BASE_URL here during `npm run test:e2e`.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const png = new Resvg(readFileSync(new URL('../apps/web/public/ocs/starlit-witch-02.svg', import.meta.url))).render().asPng();
const port = Number(process.env.STUB_PORT ?? 4010);

createServer((req, res) => {
  if (req.method === 'GET' && req.url?.startsWith('/api/v1/models')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'black-forest-labs/flux-3-image-klein', pricing: { image_output: '0.0000019' }, architecture: { output_modalities: ['image'] } }] }));
    return;
  }
  if (req.method === 'POST' && req.url === '/api/v1/images') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const { prompt = '' } = JSON.parse(body || '{}');
      if (req.headers.authorization !== 'Bearer sk-or-test-e2e') {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'bad key' } }));
        return;
      }
      if (/FAIL_PLEASE/.test(prompt)) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'stub failure' } }));
        return;
      }
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ created: Date.now(), data: [{ b64_json: Buffer.from(png).toString('base64'), media_type: 'image/png' }], usage: { cost: 0.0079 } }));
      }, 600);
    });
    return;
  }
  res.writeHead(404);
  res.end();
}).listen(port, () => console.log(`[stub-openrouter] listening on ${port}`));
