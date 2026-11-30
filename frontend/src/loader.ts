import { validateCatalog, validateRun } from '../.generated/validators.cjs';
import { checkCatalogs, safeEntry, verifyRecording } from './validation';
import type { Catalog, Run, Workflow } from './contracts';

const directory = '/recordings/';

function invalid(): never {
  throw new Error('Recording could not be verified.');
}

async function readLocal(name: string, limit: number, signal?: AbortSignal) {
  const res = await fetch(directory + name, {
    signal,
    mode: 'same-origin',
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
  });
  if (!res.ok || !res.body || Number(res.headers.get('content-length')) > limit) invalid();
  const reader = res.body.getReader();
  const bytes = new Uint8Array(limit);
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (size + chunk.value.byteLength > limit) {
        await reader.cancel();
        invalid();
      }
      bytes.set(chunk.value, size);
      size += chunk.value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return bytes.slice(0, size);
}

function decode(bytes: Uint8Array): unknown {
  const result: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  // Bound inspection of the arbitrary JSON value carried by an evidence item.
  const pending: [unknown, number][] = [[result, 0]];
  while (pending.length) {
    const [value, depth] = pending.pop()!;
    if (depth > 48) invalid();
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) pending.push([child, depth + 1]);
    }
  }
  return result;
}

export async function loadCatalogs(signal?: AbortSignal): Promise<Catalog[]> {
  return checkCatalogs(decode(await readLocal('scenarios.json', 16 * 1024, signal)), validateCatalog);
}

export async function loadRecording(
  catalog: Catalog,
  workflow: Workflow,
  signal?: AbortSignal,
): Promise<Run> {
  const entry = catalog.workflows.find((item) => item.workflow_id === workflow);
  if (!entry || !safeEntry(entry)) invalid();
  const bytes = await readLocal(entry.asset_path, 256 * 1024, signal);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, (value) => value.toString(16).padStart(2, '0')).join('');
  if (hex !== entry.sha256) invalid();
  const run = decode(bytes);
  if (!validateRun(run)) invalid();
  verifyRecording(catalog, workflow, run);
  return run;
}
