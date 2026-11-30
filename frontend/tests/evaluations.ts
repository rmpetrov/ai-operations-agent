import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Cohort } from '../src/evaluationValidation';
import type { OpsPilotEvaluation } from '../src/generated/evaluation';

const index: Record<Cohort, string> = JSON.parse(
  readFileSync(resolve('evaluation-input/index.json'), 'utf8'),
);

export function evaluationBytes(cohort: Cohort) {
  return readFileSync(resolve('evaluation-input', cohort + '-' + index[cohort] + '.json'), 'utf8');
}
export function evaluation(cohort: Cohort) {
  return { data: JSON.parse(evaluationBytes(cohort)) as OpsPilotEvaluation, digest: index[cohort] };
}
