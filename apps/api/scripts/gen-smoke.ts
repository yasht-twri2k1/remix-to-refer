/**
 * ONE real OpenRouter generation, run by hand only (never in CI): `npm run gen:smoke`.
 * Prints model, latency and cost. Costs real money (about one image at the configured model's price).
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { loadConfig } from '../src/config';
import { OpenRouterImageGenerator, extensionFor } from '../src/generation/openRouter';
import { STYLE_SUFFIX } from '../src/generation/prompt';

if (process.env.CI) {
  console.error('gen:smoke must not run in CI.');
  process.exit(1);
}
const cfg = loadConfig();
if (!cfg.openRouterApiKey) {
  console.error('OPENROUTER_API_KEY is not set in apps/api/.env. Nothing to do.');
  process.exit(1);
}
const gen = new OpenRouterImageGenerator(cfg);
const check = await gen.checkModel();
if (check.status === 'missing') process.exit(1);
try {
  const out = await gen.generate({
    prompt: `1girl, fox ears, silver hair, cyan eyes, cyberpunk city at night, upper body, ${STYLE_SUFFIX}`,
    seed: 42,
    sessionId: 'gen-smoke',
  });
  mkdirSync('storage/generated', { recursive: true });
  const file = `storage/generated/smoke.${extensionFor(out.mediaType)}`;
  writeFileSync(file, out.imageBytes);
  console.log(JSON.stringify({ model: out.model, latencyMs: out.latencyMs, costUsd: out.costUsd ?? 'unknown (usage.cost missing)', bytes: out.imageBytes.length, mediaType: out.mediaType, savedTo: `apps/api/${file}` }, null, 2));
} catch (e) {
  console.error(`Generation failed: ${(e as Error).message}`);
  process.exit(1);
}
