import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { catalog, catalogs, recording } from '../tests/recordings';

test('inspects both recorded workflows using only static assets', async ({ page }, info) => {
  const requests: { path: string; method: string; origin: string }[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    requests.push({ path: url.pathname, method: request.method(), origin: url.origin });
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  const open = page.getByRole('button', { name: 'Open recorded run' });
  await expect(open).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(page.getByText('Skip to workspace')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('combobox', { name: 'Scenario' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('combobox', { name: 'Workflow' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(open).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('2 available queues')).toBeVisible();
  const kpis = page.getByRole('region', { name: 'Queue overview' });
  for (const [label, value] of Object.entries({
    'Active tickets': '3',
    'SLA breached': '1',
    'SLA at risk': '1',
    Unassigned: '2',
    'Online agents': '1',
  }))
    await expect(kpis.locator('dt').filter({ hasText: label }).locator('..').locator('dd')).toHaveText(value);
  const rows = page.getByRole('table', { name: 'Ranked queues' }).getByRole('rowheader');
  await expect(rows).toHaveText(['Incident Response', 'Customer Care']);
  await expect(page.getByRole('region', { name: 'Priority queue' })).toContainText('Incident Response');
  const run = recording('triage_with_recommendations');
  const detail = run.response.sources.find((s) => s.tool_name === 'get_queue_recommendations')!;
  await expect(
    page.getByRole('region', { name: 'Recommendations' }).getByRole('heading', { level: 3 }),
  ).toHaveText(detail.snapshot.recommendations.map((rec) => rec.suggested_action));
  const evidence = page.getByRole('button', { name: 'View evidence' });
  for (const [index, rec] of detail.snapshot.recommendations.entries()) {
    await evidence.nth(index).click();
    await expect(page.getByRole('heading', { name: 'Evidence explorer' })).toBeFocused();
    expect(JSON.parse(await page.getByLabel('Resolved evidence value').innerText())).toEqual(rec);
  }
  await page.getByRole('button', { name: 'View parent source' }).click();
  await expect(page.getByLabel('Resolved evidence value')).toContainText('Incident Response');
  await expect(page.getByText(detail.parent_triage_source_id, { exact: true })).toBeVisible();
  await page.getByText('Inspect recorded events').click();
  await expect(page.getByText('Checked the answer against private evidence')).toBeVisible();
  await page.getByText('Inspect recorded events').click();
  await page.getByLabel('Evidence reference').selectOption('0');
  await page.getByRole('heading', { name: catalog.title }).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await mkdir('review', { recursive: true });
  await page.screenshot({ path: 'review/opspilot-' + info.project.name + '.png', fullPage: true });

  await page.getByRole('combobox', { name: 'Workflow' }).selectOption('triage_only');
  await expect(page.getByRole('table')).toHaveCount(0);
  await open.click();
  await expect(page.getByText('Recommendations were not requested.')).toBeVisible();
  await expect(evidence).toHaveCount(0);
  await expect(rows).toHaveText(['Incident Response', 'Customer Care']);
  expect(errors).toEqual([]);
  const assets = catalog.workflows.map((entry) => '/recordings/' + entry.asset_path);
  expect(requests.filter((req) => req.path.startsWith('/recordings/')).map((req) => req.path)).toEqual([
    '/recordings/scenarios.json',
    assets[1],
    assets[0],
  ]);
  expect(
    requests.every(
      (req) =>
        req.method === 'GET' &&
        req.origin === info.project.use.baseURL &&
        (['/', '/recordings/scenarios.json', ...assets].includes(req.path) ||
          /^\/assets\/[\w-]+\.(js|css)$/.test(req.path)),
    ),
  ).toBe(true);
});

test('clears a previous answer if the selected asset is corrupt or missing', async ({ page }) => {
  await page.goto('/');
  const open = page.getByRole('button', { name: 'Open recorded run' });
  await open.click();
  await expect(page.getByRole('table')).toBeVisible();
  const path = '/recordings/' + catalog.workflows[1].asset_path;
  for (const status of [200, 404]) {
    await page.route(path, (route) => route.fulfill({ status, contentType: 'application/json', body: '{}' }));
    await open.click();
    await expect(page.getByRole('alert')).toContainText('Recording unavailable');
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Evidence explorer' })).toHaveCount(0);
    await page.unroute(path);
  }
});

test('serves only curated distribution files from the loopback origin', async ({ request }) => {
  const reply = await request.get('/');
  expect(reply.status()).toBe(200);
  expect(reply.headers()['content-security-policy']).toContain("connect-src 'self'");
  for (const path of [
    '/.env',
    '/.git/HEAD',
    '/src/main.tsx',
    '/evaluation-results/report.json',
    '/recordings/triage_v1.json',
    '/api/v1/tickets',
    '/docs',
  ]) {
    expect((await request.get(path)).status()).toBe(404);
  }
  expect((await request.post('/recordings/catalog.json')).status()).toBe(405);
  expect((await request.get('/', { headers: { Host: 'other.invalid' } })).status()).toBe(403);
});

test('opens all eleven catalog selections and releases only the selected scope', async ({ page }) => {
  await page.goto('/');
  const selector = page.getByLabel('Scenario', { exact: true });
  const workflows = page.getByLabel('Workflow', { exact: true });
  const open = page.getByRole('button', { name: 'Open recorded run' });
  await expect(selector.locator('option')).toHaveCount(6);
  let executions = 0;
  for (const selected of catalogs) {
    await selector.selectOption(selected.scenario_id);
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.getByLabel('Resolved evidence value')).toHaveCount(0);
    for (const entry of selected.workflows) {
      await workflows.selectOption(entry.workflow_id);
      await open.click();
      executions++;
      const run = recording(entry.workflow_id, selected);
      if (selected.scenario_id === 'required-detail-denied') {
        await expect(workflows.locator('option[value=triage_only]')).toBeDisabled();
        await expect(page.getByRole('alert')).toContainText('access_denied');
        await expect(page.getByRole('table')).toHaveCount(0);
        await expect(page.getByRole('heading', { name: 'Queue overview' })).toHaveCount(0);
        await expect(page.getByLabel('Resolved evidence value')).toHaveCount(0);
        await page.getByText('Inspect recorded events').click();
        await expect(page.getByText('error · missing grant')).toBeVisible();
        continue;
      }
      const parent = run.response.sources[0];
      if (parent.tool_name !== 'get_queue_triage') throw new Error('Missing triage source');
      await expect(page.getByRole('rowheader')).toHaveText(
        parent.snapshot.queues.map((r) => r.assessment.queue_name),
      );
      if (selected.scenario_id === 'normal-operations')
        await expect(page.getByText('No configured rules triggered.')).toBeVisible();
      if (selected.scenario_id === 'restricted-scope')
        await expect(page.locator('main')).not.toContainText('Partner Escalations');
    }
  }
  expect(executions).toBe(11);
});
