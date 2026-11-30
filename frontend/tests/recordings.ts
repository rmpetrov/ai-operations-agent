import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Catalog, Run, Workflow } from '../src/contracts';

const path = resolve('replay-input');
export const catalogs: Catalog[] = JSON.parse(readFileSync(resolve(path, 'scenarios.json'), 'utf8'));
export function scenario(id: Catalog['scenario_id']) {
  return catalogs.find((item) => item.scenario_id === id)!;
}
export const catalog = scenario('combined-incident');
export function asset(workflow: Workflow, selected = catalog) {
  const entry = selected.workflows.find((item) => item.workflow_id === workflow)!;
  return readFileSync(resolve(path, entry.asset_path));
}
export function recording(workflow: Workflow, selected = catalog): Run {
  return JSON.parse(asset(workflow, selected).toString());
}
