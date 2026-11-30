import rosters from '../.generated/schema/evaluation-rosters.json';
import type { OpsPilotEvaluation } from './generated/evaluation';

export type Cohort = OpsPilotEvaluation['cohort_id'];
export const cohorts = ['triage', 'legacy'] as const;

function invalid(): never {
  throw new Error('Evaluation asset could not be verified.');
}

export function evaluationName(cohort: Cohort, digest: string) {
  if (!cohorts.includes(cohort) || !/^[a-f0-9]{64}$/.test(digest)) invalid();
  return cohort + '-' + digest + '.json';
}

export function verifyEvaluation(cohort: Cohort, data: OpsPilotEvaluation) {
  const manifest = rosters[cohort];
  if (
    data.cohort_id !== cohort ||
    data.dataset_version !== manifest.dataset ||
    data.fixture_version !== manifest.fixture ||
    data.dataset_sha256 !== manifest.digest ||
    data.source_provenance !== (cohort === 'legacy' ? 'evaluator_report' : 'evaluation_capture')
  )
    invalid();
  const expected = new Map(Object.entries(manifest.cases));
  if (data.cases.length !== expected.size) invalid();
  for (const row of data.cases) {
    const spec = expected.get(row.case_id);
    if (
      !spec ||
      spec[0] !== row.category ||
      spec[1] !== row.expected_status ||
      spec[2] !== row.expected_error ||
      (row.observed_status === 'error') !== (row.observed_error !== null) ||
      (row.gate_passed &&
        (row.observed_status !== row.expected_status || row.observed_error !== row.expected_error))
    )
      invalid();
    expected.delete(row.case_id);
  }
  for (const group of [data.categories, data.metrics]) {
    if (new Set(group.map((r) => r.key)).size !== group.length) invalid();
    for (const r of group) {
      if ((r.numerator === null) !== (r.denominator === 0) || (r.numerator ?? 0) > r.denominator) invalid();
    }
  }
  const categories = new Set(data.cases.map((c) => c.category));
  if (data.categories.length !== categories.size) invalid();
  for (const cat of data.categories) {
    const rows = data.cases.filter((r) => r.category === cat.key);
    if (
      !rows.length ||
      cat.denominator !== rows.length ||
      cat.numerator !== rows.filter((r) => r.gate_passed).length
    )
      invalid();
  }
  const overall = data.metrics.find(
    (m) => m.key === (cohort === 'triage' ? 'overall' : 'scenario_pass_rate'),
  );
  if (
    overall?.denominator !== data.cases.length ||
    overall.numerator !== data.cases.filter((r) => r.gate_passed).length
  )
    invalid();
  if (new Set(data.operations.map((o) => o.population + '/' + o.key)).size !== data.operations.length)
    invalid();
}
