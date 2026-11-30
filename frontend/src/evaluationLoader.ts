import { validateEvaluation } from '../.generated/validators.cjs';
import index from '../evaluation-input/index.json';
import { evaluationName, verifyEvaluation, type Cohort } from './evaluationValidation';
import { decode, readLocal, verifyDigest } from './staticAssets';

export async function loadEvaluation(cohort: Cohort, signal?: AbortSignal) {
  // Vite embeds this Python-verified index in the application bundle.
  const digest = index[cohort];
  const name = evaluationName(cohort, digest);
  const bytes = await readLocal('/evaluations/' + name, 128 * 1024, signal);
  await verifyDigest(bytes, digest);
  const data = decode(bytes);
  if (!validateEvaluation(data)) throw new Error('Evaluation contract mismatch.');
  verifyEvaluation(cohort, data);
  return { data, digest };
}
