import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { evaluation } from '../tests/evaluations';

test('inspects both cohorts and preserves the selected replay using static GETs', async ({ page }, info) => {
  const urls: URL[] = [];
  const methods: string[] = [];
  page.on('request', (req) => {
    urls.push(new URL(req.url()));
    methods.push(req.method());
  });
  await page.goto('/');
  await page.getByLabel('Scenario', { exact: true }).selectOption('restricted-scope');
  await page.getByRole('button', { name: 'Open recorded run' }).click();
  await expect(page.getByRole('table', { name: 'Ranked queues' })).toBeVisible();
  await page.getByRole('link', { name: 'Evaluation Lab', exact: true }).click();
  const picker = page.getByLabel('Evaluation cohort');
  for (const cohort of ['triage', 'legacy'] as const) {
    await picker.selectOption(cohort);
    const { data } = evaluation(cohort);
    await expect(page.getByLabel('Case ID').locator('option')).toHaveCount(data.cases.length);
    const row = data.cases.find((c) => c.expected_error)!;
    await page.getByLabel('Category', { exact: true }).selectOption(row.category);
    await page.getByLabel('Case ID').selectOption(row.case_id);
    const explorer = page.getByRole('region', { name: 'Case explorer' });
    await expect(explorer.getByText(row.expected_error!, { exact: true })).toHaveCount(2);
    await expect(explorer).toContainText('Expected error handled');
    await expect(page.getByRole('region', { name: 'Gates by category' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await mkdir('review', { recursive: true });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: 'review/evaluation-' + cohort + '-' + info.project.name + '.png' });
  }
  await page.getByRole('link', { name: 'Workspace', exact: true }).click();
  await expect(page.getByLabel('Scenario', { exact: true })).toHaveValue('restricted-scope');
  await expect(page.getByRole('rowheader')).toHaveText(['Returns Desk', 'Customer Care']);
  await page.getByRole('link', { name: 'Evaluation Lab', exact: true }).click();
  await expect(picker).toHaveValue('legacy');
  expect(methods.every((method) => method === 'GET')).toBe(true);
  expect(
    urls.every(
      (url) =>
        url.origin === info.project.use.baseURL &&
        (url.pathname === '/' ||
          url.pathname === '/recordings/scenarios.json' ||
          /^\/assets\/[\w-]+\.(js|css)$/.test(url.pathname) ||
          /^\/recordings\/triage_with_recommendations-[a-f0-9]{64}\.json$/.test(url.pathname) ||
          /^\/evaluations\/(triage|legacy)-[a-f0-9]{64}\.json$/.test(url.pathname)),
    ),
  ).toBe(true);
});

test('clears a verified evaluation on missing or corrupt assets and can recover', async ({ page }) => {
  await page.goto('/#evaluation-lab');
  const picker = page.getByLabel('Evaluation cohort');
  const path = '/evaluations/legacy-' + evaluation('legacy').digest + '.json';
  for (const status of [404, 200]) {
    await expect(page.getByRole('heading', { name: 'Cross-queue triage results' })).toBeVisible();
    await page.route(path, (route) => route.fulfill({ status, body: '{}' }));
    await picker.selectOption('legacy');
    await expect(page.getByRole('alert')).toContainText('Evaluation unavailable');
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.getByLabel('Case ID')).toHaveCount(0);
    await page.unroute(path);
    await page.getByRole('button', { name: 'Retry evaluation' }).click();
    await expect(page.getByRole('heading', { name: 'Legacy evaluation results' })).toBeVisible();
    await picker.selectOption('triage');
  }
});

test('navigates from replay to a legacy case using only the keyboard', async ({ page }) => {
  await page.goto('/');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Evaluation Lab', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Evaluation cohort')).toBeFocused();
  await page.keyboard.type('l');
  await expect(page.getByRole('heading', { name: 'Legacy evaluation results' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Category', { exact: true })).toBeFocused();
  await page.keyboard.type('f');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Case ID')).toBeFocused();
  await page.keyboard.type('provider-refusal');
  await expect(page.getByLabel('Case ID')).toHaveValue('provider-refusal');
  await expect(
    page.getByRole('region', { name: 'Case explorer' }).getByText('unsupported', { exact: true }),
  ).toHaveCount(2);
});
