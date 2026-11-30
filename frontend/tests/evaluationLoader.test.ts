// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { validateEvaluation } from '../.generated/validators.cjs';
import { loadEvaluation } from '../src/evaluationLoader';
import { cohorts, verifyEvaluation } from '../src/evaluationValidation';
import { evaluation, evaluationBytes } from './evaluations';

afterEach(() => vi.unstubAllGlobals());

it.each(cohorts)('verifies exact %s bytes before releasing the report', async (cohort) => {
  const fixture = evaluation(cohort);
  const fetcher = vi.fn().mockResolvedValue(new Response(evaluationBytes(cohort)));
  vi.stubGlobal('fetch', fetcher);
  expect(await loadEvaluation(cohort)).toEqual(fixture);
  expect(fetcher.mock.calls[0]).toMatchObject([
    '/evaluations/' + cohort + '-' + fixture.digest + '.json',
    { mode: 'same-origin', credentials: 'omit', redirect: 'error' },
  ]);
});

it.each(['corrupt', 'missing', 'oversize', 'swapped'])('rejects a %s evaluation asset', async (defect) => {
  const body =
    defect === 'oversize' ? ' '.repeat(131073) : defect === 'swapped' ? evaluationBytes('legacy') : '{}';
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response(body, { status: defect === 'missing' ? 404 : 200 })),
  );
  await expect(loadEvaluation('triage')).rejects.toThrow();
});

it.each([
  'schema',
  'cohort',
  'digest',
  'duplicate',
  'missing',
  'unknown',
  'aggregate',
  'gate',
  'metric',
  'extra',
])('rejects %s drift in the decoded contract', (defect) => {
  const { data } = evaluation('triage');
  const row = data.cases[0];
  switch (defect) {
    case 'schema':
      Object.assign(data, { schema_version: 'v0' });
      break;
    case 'cohort':
      data.cohort_id = 'legacy';
      break;
    case 'digest':
      data.report_sha256 = 'unknown';
      break;
    case 'duplicate':
      data.cases[1] = row;
      break;
    case 'missing':
      data.cases.pop();
      break;
    case 'unknown':
      row.case_id = 'unknown';
      break;
    case 'aggregate':
      data.categories[0].numerator = 0;
      break;
    case 'gate':
      row.observed_status = 'error';
      row.observed_error = 'size_limit';
      break;
    case 'metric':
      data.metrics.find((m) => m.denominator === 0)!.numerator = 0;
      break;
    case 'extra':
      Object.assign(row, { raw: 'private' });
      break;
  }
  expect(() => {
    if (!validateEvaluation(data)) throw new Error('schema');
    verifyEvaluation('triage', data);
  }).toThrow();
});
