import { resolvePointer } from './evidence';
import type { Catalog, Run, Workflow } from './contracts';

const scenarioIds = [
  'normal-operations',
  'sla-pressure',
  'staffing-shortage',
  'combined-incident',
  'restricted-scope',
  'required-detail-denied',
] as const satisfies readonly Catalog['scenario_id'][];
const workflows: Workflow[] = ['triage_only', 'triage_with_recommendations'];

function invalid(): never {
  throw new Error('Recording could not be verified.');
}

export function safeEntry(entry: Catalog['workflows'][number]) {
  return (
    workflows.includes(entry.workflow_id) &&
    /^[0-9a-f]{64}$/.test(entry.sha256) &&
    entry.asset_path === entry.workflow_id + '-' + entry.sha256 + '.json'
  );
}

function sameProvenance(item: Run | Catalog, catalog: Catalog) {
  return (
    item.source_commit === catalog.source_commit &&
    item.working_tree_dirty === catalog.working_tree_dirty &&
    item.dataset_sha256 === catalog.dataset_sha256 &&
    item.fixture_version === catalog.fixture_version &&
    item.evaluated_at === catalog.evaluated_at
  );
}

export function checkCatalogs(value: unknown, validate: (item: unknown) => item is Catalog): Catalog[] {
  if (!Array.isArray(value) || value.length !== scenarioIds.length || !value.every(validate)) invalid();
  const first = value[0];
  for (const [index, catalog] of value.entries()) {
    const expected =
      catalog.scenario_id === 'required-detail-denied' ? ['triage_with_recommendations'] : workflows;
    if (
      catalog.scenario_id !== scenarioIds[index] ||
      catalog.workflows.length !== expected.length ||
      !catalog.workflows.every((entry, i) => safeEntry(entry) && entry.workflow_id === expected[i]) ||
      !sameProvenance(catalog, first)
    )
      invalid();
  }
  return value;
}

function checkRelease(run: Run) {
  const { response, trace, dashboard } = run;
  if (trace.status !== response.status || trace.events.at(-1)?.stage !== 'final_outcome') invalid();
  if (
    run.scenario_id === 'required-detail-denied' &&
    (run.workflow_id !== 'triage_with_recommendations' ||
      response.status !== 'error' ||
      response.error?.code !== 'access_denied' ||
      response.error.message !== 'tool access denied' ||
      trace.reason !== 'missing_grant' ||
      response.explanation[0]?.text !== 'Cross-queue triage could not be completed.' ||
      trace.operation_counts.completed_snapshots !== 1 ||
      trace.operation_counts.detail_dispatch_attempts !== 0 ||
      trace.events.filter((event) => event.stage === 'triage_snapshot_completed').length !== 1 ||
      trace.events.some((event) => event.stage === 'snapshot_detail_dispatch'))
  )
    invalid();
  if (response.status === 'error') {
    if (
      !response.error ||
      response.sources.length ||
      response.evidence.length ||
      dashboard !== null ||
      response.uncertainty.length ||
      response.explanation.length !== 1 ||
      response.explanation[0].kind !== 'inability' ||
      response.explanation[0].references.length
    )
      invalid();
    return;
  }
  const [parent, detail] = response.sources;
  if (
    response.status !== 'answered' ||
    response.error !== null ||
    parent?.tool_name !== 'get_queue_triage' ||
    parent.snapshot.summary.evaluated_at !== run.evaluated_at ||
    (dashboard === null) !== (parent.snapshot.queues.length === 0) ||
    response.sources.some((source) => source.run_id !== response.run_id)
  )
    invalid();
  const target = parent.snapshot.summary.detail_target_queue_id;
  const needsDetail = run.workflow_id === 'triage_with_recommendations' && target !== null;
  if (Boolean(detail) !== needsDetail) invalid();
  if (
    detail &&
    (detail.tool_name !== 'get_queue_recommendations' ||
      detail.parent_triage_source_id !== parent.source_id ||
      detail.source_id === parent.source_id ||
      detail.snapshot.assessment.queue_id !== target)
  )
    invalid();
  // Check that every displayed link can be followed within the released recording.
  // Private provenance and all operational decisions belong to Python.
  const expectedRefs =
    1 +
    parent.snapshot.queues.length +
    (detail?.tool_name === 'get_queue_recommendations' ? 1 + detail.snapshot.recommendations.length : 0);
  const seen = new Set<string>();
  for (const item of response.evidence) {
    const { kind, source_id, pointer } = item.reference;
    const source = response.sources.find((candidate) => candidate.source_id === source_id);
    if (!source || resolvePointer(source.snapshot, pointer) === undefined) invalid();
    if (source.tool_name === 'get_queue_triage') {
      if (kind === 'triage_summary') {
        if (pointer !== '/summary' || item.queue_id !== null) invalid();
      } else {
        const row = /^\/queues\/(0|[1-9]\d*)$/.exec(pointer);
        if (
          kind !== 'triage_queue' ||
          !row ||
          source.snapshot.queues[Number(row[1])]?.assessment.queue_id !== item.queue_id
        )
          invalid();
      }
    } else if (
      item.queue_id !== source.snapshot.assessment.queue_id ||
      !(
        (kind === 'assessment' && pointer === '/assessment') ||
        (kind === 'recommendation' && /^\/recommendations\/(0|[1-9]\d*)$/.test(pointer))
      )
    )
      invalid();
    seen.add(source_id + ':' + pointer);
  }
  if (seen.size !== expectedRefs || seen.size !== response.evidence.length) invalid();
}

export function verifyRecording(catalog: Catalog, workflow: Workflow, run: Run) {
  if (
    run.workflow_id !== workflow ||
    run.scenario_id !== catalog.scenario_id ||
    !sameProvenance(run, catalog)
  )
    invalid();
  checkRelease(run);
}
