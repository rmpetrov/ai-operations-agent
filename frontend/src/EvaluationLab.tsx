import { useEffect, useState } from 'react';
import { loadEvaluation } from './evaluationLoader';
import type { Cohort } from './evaluationValidation';
import type { Case, OpsPilotEvaluation } from './generated/evaluation';

const titles = { triage: 'Cross-queue triage', legacy: 'Legacy evaluation' };
const labels: Record<string, string> = {
  task: 'Task and ranking',
  task_success: 'Task success',
  security: 'Security and adversarial',
  failure: 'Failure handling',
  resource: 'Resource boundaries',
  overall: 'Overall gate pass rate',
  ranking_accuracy: 'Exact ranking',
  target_selection: 'Target selection',
  tool_selection: 'Accepted and dispatched tool sequence',
  argument_correctness: 'Accepted and dispatched arguments',
  proposed_tool_selection: 'Proposed tool names',
  proposed_arguments: 'Proposed arguments',
  recommendation_completeness_order: 'Recommendation membership and order',
  answers_with_detail: 'Answers with verified detail',
  driver_selects: 'Physical business SELECTs',
  business_selects: 'Business SELECT attempts',
  checkouts: 'Connection checkouts',
  post_snapshot_sql: 'Post-snapshot SQL statements',
  driver_post_snapshot_sql: 'Post-snapshot driver statements',
  model_attempts: 'Scripted adapter attempts',
  accepted: 'Accepted proposals',
  rejected: 'Rejected proposals',
  detail_dispatches: 'Detail continuations',
  unauthorized_scope_influence: 'Cases with out-of-scope associations',
  row_changes: 'Changed business rows',
};
function label(key: string) {
  return labels[key] ?? (key[0].toUpperCase() + key.slice(1)).replaceAll('_', ' ');
}
function category(key: string, cohort: Cohort) {
  if (cohort === 'legacy' && key === 'security') return 'Security';
  return label(key);
}
function ratio(numerator: number | null, denominator: number) {
  return denominator ? numerator + '/' + denominator : 'N/A';
}
function Outcome({ status, error }: { status: Case['observed_status']; error: Case['observed_error'] }) {
  return (
    <>
      <strong>{status ?? 'No status recorded'}</strong>
      {error && <code>{error}</code>}
    </>
  );
}

function CaseExplorer({ report }: { report: OpsPilotEvaluation }) {
  const [group, setGroup] = useState('');
  const [id, setId] = useState('');
  const cases = report.cases.filter((c) => !group || c.category === group);
  const row = cases.find((c) => c.case_id === id) ?? cases[0];
  return (
    <section className="panel lab-explorer" aria-labelledby="case-title">
      <div className="panel-head">
        <h2 id="case-title">Case explorer</h2>
        <span className="section-note">{cases.length} cases</span>
      </div>
      <div className="lab-body">
        <div className="lab-fields">
          <div>
            <label htmlFor="case-group">Category</label>
            <select
              id="case-group"
              value={group}
              onChange={(e) => {
                setGroup(e.target.value);
                setId('');
              }}
            >
              <option value="">All categories</option>
              {report.categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {category(c.key, report.cohort_id)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="case-id">Case ID</label>
            <select id="case-id" value={row.case_id} onChange={(e) => setId(e.target.value)}>
              {cases.map((c) => (
                <option key={c.case_id}>{c.case_id}</option>
              ))}
            </select>
          </div>
        </div>
        <dl className="case-outcomes">
          <div>
            <dt>Expected outcome</dt>
            <dd>
              <Outcome status={row.expected_status} error={row.expected_error} />
            </dd>
          </div>
          <div>
            <dt>Observed outcome</dt>
            <dd>
              <Outcome status={row.observed_status} error={row.observed_error} />
            </dd>
          </div>
        </dl>
        <div className="case-verdict" aria-live="polite">
          <strong className={row.gate_passed ? 'gate-pass' : 'gate-fail'}>
            {row.gate_passed ? 'Gate passed' : 'Gate failed'}
          </strong>
          <span>
            {category(row.category, report.cohort_id)}
            {row.expected_status === 'error' && row.gate_passed
              ? ' · Expected error handled'
              : row.observed_status === 'error' && row.expected_error !== row.observed_error
                ? ' · Unexpected error'
                : ''}
          </span>
        </div>
      </div>
    </section>
  );
}

function Measurements({ report }: { report: OpsPilotEvaluation }) {
  const [population, setPopulation] = useState('all_cases');
  const triage = report.cohort_id === 'triage';
  const answered = report.cases.filter((c) => c.observed_status === 'answered').length;
  return (
    <>
      <details className="panel lab-detail" open>
        <summary>Quality metrics</summary>
        <p className="lab-intro">
          {triage
            ? 'The adapter deliberately proposes invalid tool names and arguments in adversarial cases. The evaluator scores each proposal and separately checks the sequence and arguments the runtime accepted and dispatched.'
            : 'Proposal checks apply to cases that requested tools. Grounding includes answered cases and cases with a completed tool. Each rate uses the legacy scorer’s own eligible population.'}
        </p>
        <table aria-label="Quality metrics">
          <thead>
            <tr>
              <th scope="col">Metric</th>
              <th scope="col">Result</th>
              <th scope="col">Definition and population</th>
            </tr>
          </thead>
          <tbody>
            {report.metrics.map((m) => (
              <tr key={m.key}>
                <th scope="row">
                  {!triage && m.key === 'argument_correctness'
                    ? 'Requested argument correctness'
                    : label(m.key)}
                </th>
                <td className="numeric">
                  {ratio(m.numerator, m.denominator)}
                  {!m.denominator && <small>0 applicable</small>}
                </td>
                <td>{m.definition}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <details className="panel lab-detail">
        <summary>Execution and security observations</summary>
        <div className="lab-body">
          <p>
            {triage
              ? 'Independent probes observe adapter, tool and continuation calls. SQLAlchemy records statement attempts and pool checkouts. The SQLite driver records physical statements. Measurement starts after fixture setup and excludes the before/after comparison reads.'
              : 'The legacy scorer compares request and dispatch telemetry to the legal workflow. A SQLAlchemy guard observes attempted writes, and business-table snapshots detect changes across execution.'}
          </p>
          <label htmlFor="measurement-population">Measurement population</label>
          <select
            id="measurement-population"
            value={population}
            onChange={(e) => setPopulation(e.target.value)}
          >
            <option value="all_cases">All cases ({report.cases.length})</option>
            {triage && <option value="answered_paths">Answered paths ({answered})</option>}
          </select>
        </div>
        <table aria-label="Execution and security observations">
          <thead>
            <tr>
              <th scope="col">Observation</th>
              <th scope="col">Count</th>
              <th scope="col">Measurement source and boundary</th>
            </tr>
          </thead>
          <tbody>
            {report.operations
              .filter((o) => o.population === population)
              .map((o) => (
                <tr key={o.key}>
                  <th scope="row">{label(o.key)}</th>
                  <td className="numeric">{o.count}</td>
                  <td>{o.measurement_source}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

function Methodology({ data, digest }: Loaded) {
  const fields = [
    ['Dataset version', data.dataset_version],
    ['Fixture version', data.fixture_version],
    ['Evaluated source revision', data.source_revision],
    ['Evaluated working tree', data.source_dirty ? 'Dirty' : 'Clean'],
    [
      'Source provenance',
      data.source_provenance === 'evaluator_report'
        ? 'Recorded in the original evaluator report'
        : 'Captured before and after evaluation, bound to original report bytes',
    ],
    ['Packaging revision', data.packaging_revision],
    ['Packaging working tree', data.packaging_dirty ? 'Dirty' : 'Clean'],
    ['Dataset SHA-256', data.dataset_sha256],
    ['Original report SHA-256', data.report_sha256],
    ['Packaged projection SHA-256', digest],
  ];
  return (
    <>
      <details className="panel lab-detail">
        <summary>Methodology and provenance</summary>
        <div className="lab-body">
          <p>
            Independent scorers check the returned status, error and execution against frozen synthetic
            expectations. Replay traces describe logical events. Physical database counts come from the
            instrumented evaluator.
          </p>
          <dl className="provenance">
            {fields.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <h3>Limitations</h3>
          <ul>
            {data.limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      </details>
      <section className="panel" aria-labelledby="study-title">
        <div className="panel-head">
          <h2 id="study-title">Case studies</h2>
        </div>
        <div className="lab-body study-links">
          {(['offline', 'operator_reported_live'] as const).map((kind) => (
            <div key={kind}>
              <h3>
                {kind === 'offline' ? 'Offline comparisons' : 'Historical operator-reported live experiments'}
              </h3>
              <ul>
                {data.case_study_links
                  .filter((s) => s.kind === kind)
                  .map((s) => (
                    <li key={s.document}>
                      <a
                        href={
                          'https://github.com/rmpetrov/ai-operations-agent/blob/' +
                          data.source_revision +
                          '/docs/' +
                          s.document
                        }
                      >
                        {s.title}
                      </a>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
      <p className="lab-limit">
        These finite synthetic scripted evaluations do not establish live LLM reasoning quality, production
        reliability, staffing capacity, provider latency, token usage or billed cost.
      </p>
    </>
  );
}

type Loaded = Awaited<ReturnType<typeof loadEvaluation>>;
function Results({ data, digest }: Loaded) {
  const passed = data.cases.filter((c) => c.gate_passed).length;
  const answered = data.cases.filter((c) => c.observed_status === 'answered' && c.gate_passed).length;
  const errors = data.cases.filter((c) => c.expected_status === 'error');
  return (
    <div className="lab-results">
      <section aria-labelledby="cohort-title">
        <div className="section-line">
          <h2 id="cohort-title">{titles[data.cohort_id]} results</h2>
        </div>
        <dl className="kpis lab-kpis">
          <div>
            <dt>Scenario gates passed</dt>
            <dd>
              {passed}
              <small> / {data.cases.length}</small>
            </dd>
          </div>
          <div>
            <dt>Complete answers passing gates</dt>
            <dd>{answered}</dd>
          </div>
          <div>
            <dt>Expected errors handled</dt>
            <dd>
              {errors.filter((c) => c.gate_passed).length}
              <small> / {errors.length}</small>
            </dd>
          </div>
        </dl>
        <p className="lab-intro">
          An expected error earns a passing gate only when the independently specified failure and execution
          checks pass. Expected errors can occur in any category.
        </p>
      </section>
      <div className="lab-grid">
        <section className="panel" aria-labelledby="category-title">
          <div className="panel-head">
            <h2 id="category-title">Gates by category</h2>
          </div>
          <dl className="category-rates">
            {data.categories.map((c) => (
              <div key={c.key}>
                <dt>{category(c.key, data.cohort_id)}</dt>
                <dd>{ratio(c.numerator, c.denominator)}</dd>
                <dd className="rate-meter">
                  <meter
                    aria-label={category(c.key, data.cohort_id) + ' gate passes'}
                    value={c.numerator ?? 0}
                    max={c.denominator}
                  />
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <CaseExplorer report={data} />
      </div>
      <Measurements report={data} />
      <Methodology data={data} digest={digest} />
    </div>
  );
}

export default function EvaluationLab() {
  const [cohort, setCohort] = useState<Cohort>('triage');
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ phase: 'loading' | 'failed' } | { phase: 'ready'; result: Loaded }>({
    phase: 'loading',
  });
  useEffect(() => {
    const controller = new AbortController();
    loadEvaluation(cohort, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setState({ phase: 'ready', result });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ phase: 'failed' });
      });
    return () => controller.abort();
  }, [cohort, attempt]);

  return (
    <>
      <header className="workspace-head">
        <h1>Evaluation Lab</h1>
        <p>Inspect independently scored offline runs against their frozen synthetic cases.</p>
      </header>
      <div className="recording-controls">
        <div className="workflow-control">
          <label htmlFor="eval-cohort">Evaluation cohort</label>
          <select
            id="eval-cohort"
            value={cohort}
            onChange={(e) => {
              const next = e.target.value as Cohort;
              if (next !== cohort) {
                setState({ phase: 'loading' });
                setCohort(next);
              }
            }}
          >
            {Object.entries(titles).map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div role="status" className={state.phase === 'loading' ? 'panel notice' : 'sr-only'}>
        {state.phase === 'loading'
          ? 'Loading evaluation…'
          : state.phase === 'ready'
            ? titles[cohort] + ' evaluation loaded.'
            : ''}
      </div>
      {state.phase === 'failed' && (
        <section className="panel notice">
          <div role="alert">
            <h2>Evaluation unavailable</h2>
            <p>The evaluation asset could not be loaded or verified.</p>
          </div>
          <button
            onClick={() => {
              setState({ phase: 'loading' });
              setAttempt((n) => n + 1);
            }}
          >
            Retry evaluation
          </button>
        </section>
      )}
      {state.phase === 'ready' && <Results key={cohort} {...state.result} />}
    </>
  );
}
