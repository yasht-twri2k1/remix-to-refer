# Remix-to-Refer (unofficial growth prototype)

> **Unofficial concept prototype by a job applicant. Not affiliated with or endorsed by PixAI / Metanomaly.**
> Local-only. Every page is `noindex, nofollow`. Model names, LoRA names, credit costs and the signup bonus are
> **fictional placeholders** (`packages/shared/src/demoConfig.ts`, `verified: false`). All seeded sessions are
> **synthetic** and labelled as such. If you host it, keep it invite-only (see Deploy).

Remix-to-Refer turns a shared AI-art link into a growth loop:

1. **Acquisition.** Every OC gets a shareable **Recipe Card** at `/remix/:id`. Pasted into Discord, X or Slack, it unfurls into a rich preview (server-rendered OG tags plus a generated 1200Ã—630 `og:image`).
2. **Activation.** "Remix This OC" leads to a mock signup, then a **pre-filled studio**, so a referred user's first generation starts from a recipe that already works instead of a blank prompt box.
3. **Real generation.** Every Generate click makes a **real image through OpenRouter**. There is no fake generator. Real latency, real failures and real cost per activated user show up in the dashboard.
4. **Referral.** "Share your remix" creates a new card with its own referral code, which feeds the K-factor.
5. **Measurement.** A server-assigned A/B test (`remix_card_v1`) with exposure logging, SQL funnel metrics, z-test, 95% CI, SRM check, K-factor, guardrails and a live SSE event stream.

### Round 2 changes (after first test)

- **Accounts:** username + password sign up / sign in (`signUp`, `signIn`, `me`, `signOut`). Passwords are scrypt-hashed; the browser keeps a bearer token. An account lives in the experiment session it was created in, and signing in elsewhere resumes that session, so credits, limits and events stay on the account. Username accounts can only generate or share while signed in.
- **Styles ("LoRA" chips):** `packages/shared/src/styles.ts`. Each chip adds its own prompt snippet to the prompt box (click again to remove). The UI says plainly that these are prompt styles, because OpenRouter can't load real LoRA weights.
- **Palette:** pick card colours, a preset or a custom colour; the prompt gets "color palette of â€¦" in words. Shared remixes store the dominant colours extracted from the actual image (`apps/api/src/share/palette.ts`).
- **Sharing:** the shared card now carries the prompt, styles and palette that were really used, a title you choose, and the parent's tags. It shows on the home feed and the sharer's profile (`/u/:handle`).
- **Metrics:** `/growth` has an Overview tab (plain totals and a one-line verdict), an Accounts tab (per-account images, shares, sign-ups brought in, credits, spend) and the original detailed report under Advanced.
- **UI:** light gallery theme with a sidebar, search, tag chips and a masonry feed.
- **Starter gallery:** 30 real images in `apps/web/public/gallery`, listed in `apps/api/prisma/gallery.json` and loaded by `db:seed` as example cards. `npm run gen:gallery -w @r2r/api` regenerates missing ones (real spend, about $0.01 each).

---

## Setup

Needs Node 20+ and Postgres 16 (Docker, a local install, or the PGlite path below).

```bash
npm install
cp apps/api/.env.example apps/api/.env       # then paste your OpenRouter key into apps/api/.env
npm run db:up && npm run db:migrate && npm run db:seed
npm run demo                                  # http://localhost:4000 (single origin, share previews work)
```

- `npm run dev` gives hot reload (Vite on :5173, API on :4000). Share-preview injection only runs in `npm run demo`, because Vite serves the same SPA shell for every route.
- **No Docker:** run `npm run db:pglite` in one terminal (PGlite = Postgres compiled to WASM, served over the wire protocol), set `DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/postgres?connection_limit=1&sslmode=disable&pgbouncer=true"` in `apps/api/.env`, then migrate, seed and run as above. `pgbouncer=true` matters: without it Prisma's named prepared statements collide on PGlite's single shared session (verified: `prepared statement "s0" already exists`).
- **Without a key** the app still starts. Cards, funnel, signup and the drawer work. The studio disables Generate and says "Image generation isn't configured on this server".

### The OpenRouter key

- Lives only in `apps/api/.env` (gitignored). `.env.example` is committed with it empty.
- Never use a `VITE_` prefix for it: Vite copies those into the browser bundle. `npm run check:key-leak` fails the build output if `OPENROUTER` or `sk-or-` appears in `apps/web/dist`.
- The server never logs the key, request headers or provider error bodies. Provider errors are mapped to fixed messages.
- **Set a credit limit on the key in the OpenRouter dashboard.** The app's caps are the first line of defence; the dashboard limit is the second, and only you can set it.
- `npm run gen:smoke` makes **one** real generation and prints model, latency and cost. It refuses to run when `CI` is set.

### Generation settings (`apps/api/.env`)

| Variable | Default | What it does |
|---|---|---|
| `OPENROUTER_IMAGE_MODEL` | `black-forest-labs/flux-3-image-klein` | Cheapest per-image model in OpenRouter's image catalogue when checked on 2026-11-28. Backup: `bytedance-seed/seedream-5-0-flash`. Checked at boot against `GET /api/v1/models`. |
| `OPENROUTER_TIMEOUT_MS` | `45000` | AbortController deadline for the whole call, including one retry. |
| `MAX_GENERATIONS_PER_SESSION` | `3` | Successful images per session. |
| `MAX_SESSION_SPEND_USD` | `0.10` | Real USD per session (from `usage.cost`). |
| `OPENROUTER_GLOBAL_BUDGET_USD` | `2.00` | Real USD across all sessions (synthetic rows don't count). |

Plus a fixed 5-per-minute rate limit, one in-flight generation per session, a 600-character prompt cap and a small server-side blocklist on top of the provider's own safety settings.

---

## Deploy (Render + Neon)

`render.yaml` is a Render Blueprint for one Node web service that serves the API and the built web app from one origin.

1. **Neon:** create a project, then copy the **direct** connection string (host without `-pooler`). It must end with `?sslmode=require`.
2. **OpenRouter:** create a separate key for this deploy and give it a **credit limit of $3â€“5** in the dashboard. That limit is the real backstop.
3. **Render:** New â†’ Blueprint â†’ pick this repo. Render reads `render.yaml` and asks for the secret values:
   - `DATABASE_URL`: the Neon string from step 1
   - `OPENROUTER_API_KEY`: the key from step 2
   - `INVITE_CODE`: any phrase you hand to interviewers. Sign-up is refused without it.
   - `PUBLIC_BASE_URL`: your service URL, e.g. `https://remix-to-refer.onrender.com` (set it after the first deploy shows the URL, then redeploy)
4. Each start runs `db:migrate` and `db:seed` first. Seeding only replaces synthetic rows, so real accounts survive.

**Cost:** the Starter instance (about $7/month) stays awake; the free plan sleeps and takes about 50 s to wake. The 1 GB disk keeps generated images across deploys (about $0.25/month). Region is Singapore.

**Protection layers on a public URL:** the key stays server-side (`npm run check:key-leak`), an OpenRouter credit limit, an invite code on sign-up, per-IP limits on sign-up, sign-in and generation (`IP_SIGNUPS_PER_HOUR`, `IP_GENERATIONS_PER_HOUR`), per-account caps (`MAX_GENERATIONS_PER_SESSION`, `MAX_SESSION_SPEND_USD`) and a server-wide budget (`OPENROUTER_GLOBAL_BUDGET_USD`). The per-IP limiter is in memory, which is fine for one instance; several instances would need Redis.

**If the key leaks:** delete it in OpenRouter (takes effect immediately), create a new one, and update `OPENROUTER_API_KEY` in Render.

## 60-second interview demo

1. `npm run demo`, open http://localhost:4000, keep **Auto (50/50)**. Open a card. The top bar shows the variant the **server** picked.
2. Open **Growth & SQL** in a second tab. The live stream shows `experiment_exposure` then `card_viewed` for your session (SSE, about 70 ms in local testing).
3. Click the CTA, sign up with a made-up handle, **Generate**. Point at the chip: `Generated via OpenRouter Â· model Â· $cost Â· seconds`, and the credit balance dropping by the card's cost. Click **Share your remix** and show the OG preview image.
4. In the drawer: funnel table, the primary-metric card (absolute difference with 95% CI, p-value, and **why it isn't significant**: small-sample warning plus "you'd need ~2,100 sessions per arm"), the SRM indicator, the K-factor formula, guardrails, the generation-cost panel, and the exact SQL in "Sanity-check SQL".
5. `curl -s -A "Discordbot/2.0" http://localhost:4000/remix/cyber-kitsune-01 | grep og:` to show per-card tags served to crawlers that don't run JavaScript.
6. Switch to **Force Variant**. New events show a grey "forced, excluded" tag, and the funnel numbers don't move.

---

## What was verified, and what was not

Verified in this build (commands you can re-run):

| Check | How |
|---|---|
| Typecheck (strict, all workspaces), lint, build | `npm run typecheck`, `npm run lint`, `npm run build` |
| Hash split 50/50 Â±1% on 100k UUIDs, sticky, re-buckets ~50% under a new key; FNV-1a test vectors | `packages/shared/src/hash.test.ts` |
| z-test 40/1000 vs 60/1000 â†’ z â‰ˆ 2.05, p â‰ˆ 0.04; Î¦(1.96) â‰ˆ 0.975; SRM 440/560 flagged (Ï‡Â² = 14.4), 500/500 and 480/520 pass; K = 0.4 example; small-sample flag | `apps/api/src/metrics/stats.test.ts` |
| Idempotency, server-owned variant, protected events, funnel order, forced exclusion (+5), SQL byte-parity, in-order per-session counting, share once per job | `apps/api/test/api.test.ts` (real Postgres) |
| Generation with a **mocked fetch**: success saves image and logs `usage.cost`; missing cost stored as null; hang â†’ `GENERATION_TIMEOUT` with no credits and no activation; 429/500 retried once; 401/402 trip the breaker; 3 failures in a row open it; refusals; session count cap; session spend cap; parallel calls at the cap boundary; global budget; insufficient credits; rate limit shows in guardrails; key never in errors or logs; boot model check | `apps/api/test/generation.test.ts` |
| `/remix/:id` OG tags for any user agent, 404 for unknown ids, XSS escaping, `/og/:id.png` is 1200Ã—630 with immutable caching | `apps/api/test/share.test.ts` and the `curl` commands in the spec |
| End-to-end: variant funnel in the browser, all 6 events in order in a second tab via SSE, credits drop by the card cost, no console errors; failure shows the error card with Try again and takes no credits | `npm run test:e2e` (Playwright, against a local **test-only** stand-in for OpenRouter's HTTP API in `e2e/stub-openrouter.mjs`) |
| SSE drop â†’ "Reconnectingâ€¦" â†’ resumes after API restart | Scripted browser run during the build |
| PGlite path works with Prisma 6 (needs `pgbouncer=true`) | Migrated, seeded and queried during the build; same seeded numbers as Postgres 16 |
| No `OPENROUTER` / `sk-or-` in the browser bundle | `npm run check:key-leak` |

**Not verified:**
- **No live OpenRouter call was made.** The build environment had no key and no network route to openrouter.ai. Run `npm run gen:smoke` once with your key. The request shape (`POST /api/v1/images`, `data[].b64_json`, `usage.cost`) follows OpenRouter's current image-generation guide and the model id was confirmed in their live `/models` catalogue, but the first real call is the real test. If the endpoint rejects an unknown field, `aspect_ratio` and `seed` are the two to try removing.
- Anime quality of `flux-3-image-klein` is untested.
- Real Discord / X unfurls: crawlers can't reach `localhost`. Use `curl`, or a temporary tunnel (`cloudflared tunnel --url http://localhost:4000`) that you shut down afterwards.
- Docker compose wasn't run here (no Docker daemon); the build used a local Postgres 16.

---

## Architecture

```
apps/web     React 18 + Vite + Tailwind 4 + React Router. Talks only to /graphql, /og, /generated.
apps/api     Hono + graphql-yoga (SSE subscriptions) + Prisma 6 on Postgres 16.
  src/experiment/assign.ts     FNV-1a bucket, stored assignment, force mode
  src/events.ts                INSERT â€¦ ON CONFLICT (idempotency_key) DO NOTHING; variant copied from assignment
  src/generation/openRouter.ts OpenRouter client: timeout, one retry, circuit breaker, boot model check
  src/generation/service.ts    caps in an advisory-locked transaction â†’ provider call â†’ settle credits + activation
  src/metrics/*.sql.ts         every SQL string the drawer shows is the string that ran
  src/share/                   /remix/:id meta injection (escaped), /og/:id.png via satori + resvg, LRU cache
packages/shared  placeholder config, event names, hash
e2e/             Playwright + test-only OpenRouter stand-in
```

**Generation flow (the interesting part):**
1. Funnel checks (account exists, card exists, prompt valid).
2. One transaction holding `pg_advisory_xact_lock(hashtext(session))`: rate limit â†’ one-in-flight â†’ session caps â†’ global budget â†’ credit balance â†’ insert `generation_job` as `pending`. Two parallel clicks queue on the lock, so they can't both slip past a cap.
3. Provider call **outside** any transaction (holding a DB transaction open for 45 s would be a real outage at scale).
4. On success: save the image, then one transaction does a conditional `UPDATE â€¦ SET credit_balance = credit_balance - cost WHERE credit_balance >= cost`, marks the job `succeeded` with `cost_usd`, and inserts `first_gen_activated` with a once-per-session idempotency key.
5. On failure: job becomes `failed` / `timed_out` / `content_refused`, a `generation_failed` event feeds the error-rate guardrail, and nothing else changes. No credits, no activation, no placeholder image.

---

## Honest trade-offs

| Decision | Why it's good here | Downside / what real teams do |
|---|---|---|
| Real OpenRouter calls, no fake mode | Real latency, failures and **cost per activated user** are growth topics in their own right | Costs money on every click; needs a key to demo generation; caps add friction. A demo with no key can't show the studio's happy path. |
| `flux-3-image-klein` via OpenRouter | ~$0.008/image, seedable, one API for many models, cost returned inline | Not an anime checkpoint. PixAI-style models and **LoRAs are not available on OpenRouter**, so the LoRA pills are recipe metadata approximated as prompt text. Outputs will look more generic than PixAI's. You also take a dependency on a reseller's uptime and catalogue churn (a model listed in September was gone by November). |
| Credits charged only after success | Users never pay for failures; simple to reason about | If the provider bills and our settle step crashes, we ate the cost. Production would use a reservation/hold with a reconciler job. |
| Custom event logger in Postgres | Shows event schemas, idempotency and SQL without a vendor account | Real teams use Amplitude / Mixpanel / PostHog, or Segment â†’ warehouse. Synchronous writes into the OLTP DB don't scale and couple analytics to app uptime. |
| In-house hash assignment | Deterministic, testable, easy to explain | Production uses Statsig / GrowthBook / LaunchDarkly / Optimizely for targeting, holdouts, mutual exclusion and automatic SRM alerts. |
| `localStorage` session id | Zero-friction anonymous identity | New device or incognito = new "session". Real systems stitch anonymous ids to user ids at signup. |
| Frequentist z-test + CI | Industry standard, defensible | Peeking at a live dashboard inflates false positives. Real teams pre-register sample size or use sequential tests and CUPED. |
| Server-rendered meta on one route | Minimum needed for rich unfurls from an SPA | At scale, OG images are rendered at the edge and CDN-cached. Crawlers cache previews for hours, so fixes show up late. |
| PGlite no-Docker path | Lower setup friction | Newer, single-session, needs `pgbouncer=true` with Prisma. Demo only. |
| Synthetic seed data (seeded PRNG) | Dashboard means something on first load; reproducible | Easy to mistake for evidence, so it's labelled everywhere and the outcome isn't hard-coded. With seed 42 it shows a +3.1pt difference that is **not** significant (p â‰ˆ 0.18), which is the honest result at 400 sessions. |
| Forcing a variant starts a new session | A randomised session is never contaminated | A reviewer who forces mid-flow loses their progress (by design). |

## What I'd do differently in production

- Async event ingestion (queue â†’ warehouse), funnel SQL as dbt models, and a real experimentation platform for assignment and SRM alerting.
- Credit holds with a reconciler instead of charge-after-success; idempotency keys on the provider call so a retry can't double-bill.
- A self-hosted or dedicated anime model (where LoRAs actually apply) behind the same `ImageGenerator` interface, with OpenRouter as a fallback.
- Delayed referral bonuses (pay after the referee's first real generation), per-referrer caps and device fingerprinting against referral farming.
- Edge-rendered, CDN-cached OG images; generated images in object storage, not on local disk.
- Sequential testing (or a pre-registered sample size) and a holdout to measure true incrementality of the referral loop.

---

## Interview prep: questions this demo invites

**"Why is assignment on the server?"** So the client can't choose or spoof its variant, and every event copies the variant from the stored assignment. The test `stores the server-owned variant, ignoring a spoofed one` proves it.

**"Your split is 48/52. Is that a problem?"** That's what the SRM check is for (chi-square, alarm at p < 0.001). Here p â‰ˆ 0.48, so no. If it fired I'd stop reading the metric and look for the bug: assignment-dependent redirects, bots hitting one arm, or exposure logged only when one variant renders successfully. That last one is why exposure here is logged after the variant UI renders, for both arms.

**"Is +3pts significant?"** No, and the dashboard says so: p â‰ˆ 0.18, the CI crosses zero, fewer than 10 conversions in an arm triggers the small-sample warning, and you'd need ~2,100 sessions per arm to detect a 2pt lift with 80% power.

**"Why exclude forced sessions instead of just labelling them?"** They aren't randomised, so including them biases the comparison. The test with 5 forced activations proves the counts don't move.

**"What's the real cost per activated user?"** The generation-cost panel: `SUM(cost_usd)` over the arm Ã· activated sessions, from OpenRouter's `usage.cost`, never a hard-coded price. If the provider doesn't report cost it says "unknown" instead of guessing. For a credit-based product GPU cost per activation matters as much as the activation rate.

**"What if activation goes up but something else breaks?"** Guardrails: credits and real USD per activated session, generation error rate, p95 latency, rate-limited share and spam-like sessions, flagged red when the variant is worse than control by more than 20%. A pre-filled expensive recipe could raise activation and GPU cost at the same time.

**"Isn't the lift just novelty?"** Possibly. Run 1â€“2 full weekly cycles and watch the lift-by-day table for decay; track a longer-horizon metric such as a second generation or day-7 retention.

**"How do you attribute a signup to the card?"** Same session, signup after the click, within a 7-day window from exposure (adjustable in the drawer). Short windows undercount slow converters; long ones credit the card for other channels.

**"What's a good K-factor?"** Above 1 is rare and short-lived. 0.2â€“0.5 is meaningful because it lowers blended acquisition cost. Here K = i Ã— c with both terms shown.

**"What happens when OpenRouter is down?"** One retry on 429/5xx within the 45 s budget, then a typed error and an error card with Try again. After a 401/402 or 3 failures in a row the circuit breaker opens for 5 minutes so users fail fast instead of waiting 45 s.

**"How would referral fraud show up?"** Many signups on one code in a short time, near-zero activity after the bonus, shared fingerprints. The spam guardrail (>10 generation attempts in 10 minutes) is the first, crude version of that.
