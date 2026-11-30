import { validateCatalog, validateRun } from '../.generated/validators.cjs';
import { checkCatalogs, safeEntry, verifyRecording } from './validation';
import type { Catalog, Run, Workflow } from './contracts';
import { decode, readLocal, verifyDigest } from './staticAssets';

function invalid(): never {
  throw new Error('Recording could not be verified.');
}

export async function loadCatalogs(signal?: AbortSignal): Promise<Catalog[]> {
  return checkCatalogs(decode(await readLocal('/recordings/scenarios.json', 16 * 1024, signal)), validateCatalog);
}

export async function loadRecording(
  catalog: Catalog,
  workflow: Workflow,
  signal?: AbortSignal,
): Promise<Run> {
  const entry = catalog.workflows.find((item) => item.workflow_id === workflow);
  if (!entry || !safeEntry(entry)) invalid();
  const bytes = await readLocal('/recordings/' + entry.asset_path, 256 * 1024, signal);
  await verifyDigest(bytes, entry.sha256);
  const run = decode(bytes);
  if (!validateRun(run)) invalid();
  verifyRecording(catalog, workflow, run);
  return run;
}
