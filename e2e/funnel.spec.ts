import { expect, test, type Page } from '@playwright/test';

async function freshSession(page: Page, mode: 'Auto (50/50)' | 'Force Variant' | 'Force Control') {
  await page.goto('/');
  await page.getByRole('button', { name: 'New session' }).click();
  await page.getByRole('radio', { name: mode }).click();
}

test('variant funnel: card → remix → signup → generate → share, events in order, credits drop', async ({ page, context }) => {
  const consoleErrors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(e.message));

  // Tab A: the Growth drawer with the live stream
  const drawer = await context.newPage();
  await drawer.goto('/growth');
  await drawer.getByRole('button', { name: 'Advanced (stats & SQL)' }).click();
  await expect(drawer.getByTestId('stream-status')).toHaveText('Live (SSE)', { timeout: 15_000 });

  await freshSession(page, 'Force Variant');
  const sessionId = await page.evaluate(() => localStorage.getItem('r2r.sessionId'));
  await page.goto('/remix/cyber-kitsune-01');
  await expect(page.getByTestId('variant-page')).toBeVisible();
  await page.getByTestId('cta').click();
  await page.getByTestId('handle').fill('e2e_tester');
  await page.getByTestId('password').fill('e2e-password');
  await page.getByTestId('signup').click();
  await expect(page).toHaveURL(/\/studio\?remix=cyber-kitsune-01/);
  await expect(page.getByTestId('prompt')).toHaveValue(/fox ears/);
  await expect(page.getByTestId('credit-balance')).toHaveText('50,000 credits');
  await page.getByTestId('generate').click();
  await expect(page.getByTestId('result')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('credit-balance')).toHaveText('49,550 credits');
  await expect(page.getByText(/Generated via OpenRouter · black-forest-labs\/flux-3-image-klein · \$0\.0079/)).toBeVisible();
  await page.getByTestId('share').click();
  await expect(page.getByTestId('share-url')).toHaveValue(/\/remix\/cyber-kitsune-01-r-[0-9a-f]{6}$/);

  // The drawer saw the whole funnel for this session, in order, via SSE
  const expected = ['experiment_exposure', 'card_viewed', 'remix_clicked', 'signup_attributed', 'first_gen_activated', 'remix_shared'];
  const rows = drawer.locator(`[data-testid="event-stream"] li[data-session="${sessionId}"]`);
  await expect(rows).toHaveCount(expected.length, { timeout: 10_000 });
  const names = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-event')));
  expect(names.reverse()).toEqual(expected); // stream is newest-first
  await expect(rows.first().getByText('forced, excluded')).toBeVisible();

  // The new card's share URL serves card-specific OG tags
  const shareUrl = await page.getByTestId('share-url').inputValue();
  const html = await (await page.request.get(shareUrl)).text();
  expect(html).toMatch(/<meta property="og:title" content="Cyber Kitsune remix · Remix this OC">/);

  expect(consoleErrors).toEqual([]);
});

test('provider failure shows the error card with Try again, never a placeholder image, no credits taken', async ({ page }) => {
  await freshSession(page, 'Force Control');
  await page.goto('/remix/mecha-pilot-03');
  await expect(page.getByTestId('control-page')).toBeVisible();
  await page.getByTestId('cta').click();
  await page.getByTestId('handle').fill('e2e_control');
  await page.getByTestId('password').fill('e2e-password');
  await page.getByTestId('signup').click();
  await expect(page).toHaveURL(/\/studio\?card=mecha-pilot-03/);
  await expect(page.getByTestId('prompt')).toHaveValue(''); // control: empty studio
  await page.getByTestId('prompt').fill('1girl, robot arm FAIL_PLEASE');
  await page.getByTestId('generate').click();
  await expect(page.getByTestId('error-card')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('error-card')).toContainText('No credits were taken');
  await expect(page.getByTestId('try-again')).toBeVisible();
  await expect(page.getByTestId('result')).toHaveCount(0);
  await expect(page.locator('img[alt="Your generated remix"]')).toHaveCount(0);
  await expect(page.getByTestId('credit-balance')).toHaveText('50,000 credits');
});
