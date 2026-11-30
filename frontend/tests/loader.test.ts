// @vitest-environment node
import { createHash } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { loadCatalogs, loadRecording } from '../src/loader';
import { asset, catalog, catalogs, recording, scenario } from './recordings';

const detail = 'triage_with_recommendations';
afterEach(() => vi.unstubAllGlobals());

it('loads only the manifest and its selected content-addressed recording', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json(catalogs))
    .mockResolvedValueOnce(new Response(asset(detail).toString()));
  vi.stubGlobal('fetch', fetchMock);
  const manifests = await loadCatalogs();
  const manifest = manifests.find((item) => item.scenario_id === catalog.scenario_id)!;
  expect(await loadRecording(manifest, detail)).toEqual(recording(detail));
  expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
    '/recordings/scenarios.json',
    '/recordings/' + catalog.workflows[1].asset_path,
  ]);
  expect(fetchMock.mock.calls[1][1]).toMatchObject({
    mode: 'same-origin',
    redirect: 'error',
    credentials: 'omit',
  });
});

it.each(['../unlisted.json', 'https://example.invalid/demo.json', '/outside.json'])(
  'rejects unsafe catalog paths before requesting the artifact',
  async (badPath) => {
    const manifest = structuredClone(catalog);
    manifest.workflows[0].asset_path = badPath;
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        Response.json(catalogs.map((c) => (c.scenario_id === manifest.scenario_id ? manifest : c))),
      );
    vi.stubGlobal('fetch', fetchMock);
    await expect(loadCatalogs()).rejects.toThrow();
    await expect(loadRecording(manifest, 'triage_only')).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  },
);

it.each([
  'truncated',
  'missing',
  'oversized',
  'invalid-json',
  'bad-shape',
  'identity',
  'bad-link',
  'bad-pointer',
  'missing-reference',
  'version',
])('rejects %s recordings atomically', async (problem) => {
  const manifest = structuredClone(catalog);
  const run = recording(detail);
  let body: string;
  if (problem === 'oversized') body = ' '.repeat(262145);
  else if (problem === 'invalid-json') body = '{';
  else {
    if (problem === 'bad-shape') Reflect.deleteProperty(run.response, 'evidence');
    if (problem === 'identity') run.workflow_id = 'triage_only';
    if (problem === 'version') Object.assign(run, { schema_version: 'unknown' });
    if (problem === 'bad-pointer') run.response.evidence[0].reference.pointer = '/missing';
    if (problem === 'missing-reference') run.response.evidence.pop();
    if (problem === 'bad-link') Object.assign(run.response.sources[1], { parent_triage_source_id: 'other' });
    body = JSON.stringify(run);
  }
  // Intentionally valid digest for shape/identity cases so these exercise post-hash checks.
  const sha = createHash('sha256').update(body).digest('hex');
  const entry = manifest.workflows[1];
  entry.sha256 = sha;
  entry.asset_path = entry.workflow_id + '-' + sha + '.json';
  const reply = new Response(problem === 'truncated' ? body.slice(1) : body, {
    status: problem === 'missing' ? 404 : 200,
  });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply));
  await expect(loadRecording(manifest, detail)).rejects.toThrow();
});

it('rejects duplicate workflow identities and oversized catalogs', async () => {
  const invalid = { ...catalog, workflows: [catalog.workflows[0], catalog.workflows[0]] };
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(catalogs.map((c) => (c.scenario_id === invalid.scenario_id ? invalid : c))),
      )
      .mockResolvedValueOnce(new Response(' '.repeat(16385))),
  );
  await expect(loadCatalogs()).rejects.toThrow();
  await expect(loadCatalogs()).rejects.toThrow();
});

it('rejects a missing scenario and duplicate identities in the scenario index', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json(catalogs.slice(1)))
      .mockResolvedValueOnce(Response.json(catalogs.map((c, i) => (i === 0 ? catalog : c)))),
  );
  await expect(loadCatalogs()).rejects.toThrow();
  await expect(loadCatalogs()).rejects.toThrow();
});

it('rejects an unavailable workflow before fetching any asset', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  await expect(loadRecording(scenario('required-detail-denied'), 'triage_only')).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  'cross-scenario',
  'unexpected-answer',
  'wrong-denial',
  'partial-data',
  'partial-text',
  'extra-detail',
])('rejects a valid digest for a %s recording', async (problem) => {
  const denied = structuredClone(scenario('required-detail-denied'));
  const run =
    problem === 'cross-scenario' || problem === 'unexpected-answer'
      ? recording(detail)
      : recording(detail, denied);
  if (problem === 'unexpected-answer') run.scenario_id = denied.scenario_id;
  if (problem === 'wrong-denial') run.trace.reason = 'invalid_scope';
  if (problem === 'partial-data') run.response.sources.push(recording(detail).response.sources[0]);
  if (problem === 'partial-text') run.response.explanation[0].text = 'Partial operational facts';
  if (problem === 'extra-detail')
    run.trace.events.splice(-1, 0, { stage: 'snapshot_detail_dispatch', tool: null });
  const body = JSON.stringify(run);
  const digest = createHash('sha256').update(body).digest('hex');
  Object.assign(denied.workflows[0], { sha256: digest, asset_path: detail + '-' + digest + '.json' });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body)));
  await expect(loadRecording(denied, detail)).rejects.toThrow();
});
