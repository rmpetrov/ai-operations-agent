# OpsPilot

An AI operations agent that ranks authorized support queues and ties each recommended action to evidence a reviewer can inspect.

[Download the technical demo (MP4, 3:30)](https://github.com/rmpetrov/ai-operations-agent/releases/download/v1.0.0/opspilot-demo.mp4) · [Download the editable presentation (PowerPoint)](https://github.com/rmpetrov/ai-operations-agent/releases/download/v1.0.0/opspilot-technical.pptx) · [View the v1.0.0 release](https://github.com/rmpetrov/ai-operations-agent/releases/tag/v1.0.0)

[![CI on main](https://github.com/rmpetrov/ai-operations-agent/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rmpetrov/ai-operations-agent/actions/workflows/ci.yml?query=branch%3Amain)

**Python · FastAPI · PostgreSQL · SQLAlchemy · Alembic · SQLite · React · TypeScript · Vite · pytest · Vitest · Playwright**

The interactive workspace replays recorded offline executions without sending model requests from the browser.

![Combined incident workspace showing queue rankings, four risk signals on Incident Response, and the actions proposed for review](docs/assets/screenshots/combined-incident.png)

The Combined incident recording captures two authorized queues at one point in time.
Incident Response ranks first. One of its two active tickets is overdue, one is approaching
its deadline, both are unassigned, and the queue has zero agents recorded online.
The first recommendation asks a person to review the overdue ticket. Its evidence
identifies the queue, the rule and the count that triggered it.

[Run the offline demo](#run-the-offline-demo) · [Read the recorded walkthrough](docs/demo/WALKTHROUGH.md) · [Inspect the evidence](docs/SCREENSHOTS.md#linked-recommendation) · [Review the evaluation](#independent-evaluation-lab)

## The operations problem

A support lead needs to decide which queue deserves attention first. Backlog alone can
hide an approaching SLA deadline. Looking up recommendations in a later query can give
the reviewer a different picture from the one that determined the ranking. Queue grants
also limit which facts can contribute to the decision.

OpsPilot evaluates the queues in scope at a fixed time, ranks their assessments and
derives requested recommendations from that same snapshot. The reviewer can follow
each action back to its source before deciding what to do.

## How a decision is made

1. **Establish scope.** Trusted code supplies queue IDs, tool grants, an evaluation time
   and execution limits. A scripted adapter proposes the next tool call. The runtime
   checks its name, arguments and workflow stage before dispatch.
2. **Rank the queues.** A read-only transaction collects queue facts. Deterministic
   policy compares severity, overdue work, approaching deadlines and backlog. Equal
   operational priorities are marked as ties and ordered by queue ID for reproducibility.
3. **Select detail.** When requested, the first ranked queue with a triggered signal
   becomes the only eligible target for the recommendation call. Its captured assessment
   supplies the facts for the ordered actions.
4. **Validate and release.** The runtime checks completeness, the public response
   contract and the answer against its private evidence ledger. A required step that
   fails yields an inability response with empty sources and evidence.

![Cross-queue workflow from a scoped snapshot through target selection and validation, with a separate outcome for denied detail](docs/assets/opspilot-workflow.svg)

## Engineering results

The following measurements describe the Sprint 6C baseline, `7fac14f`. The database
regression jobs exercise the same suite on two dialects. The demonstration and both
evaluations use separate synthetic fixtures and serve different purposes.

| Population | Observed result |
| --- | --- |
| Backend regression, hosted CI | 1,576 passed and four dialect-specific skips on SQLite. The same counts on separately migrated PostgreSQL 16 with `TEST_DATABASE_URL`. |
| Frontend regression | 50 Vitest tests and 14 Playwright tests passed. Playwright covered desktop and tablet views of the production build. |
| Portfolio replay | Six scenarios, eleven recorded executions. Ten answered and one returned the expected `access_denied`. |
| Cross-queue triage evaluation | 32/32 scenario gates. The scorer accepted 13 complete answers and 19 expected errors. |
| Answer quality within triage | 13/13 exact rankings, 13/13 evidence-grounding checks and 6/6 required recommendation membership and order checks. |
| Legacy evaluation | 26/26 scenario gates across discovery, assessment and controlled inability outcomes. |

The triage evaluator observed **48 physical business SELECTs across all 32 cases**,
including **25 across the 13 answered paths**. From return of the triage snapshot through
release it observed zero SQL statements and zero connection checkouts. Across the
measurement windows it observed zero unauthorized dispatches and zero operational write
attempts. Fixture setup and before/after comparison reads are outside those windows.
[Baseline CI logs](https://github.com/rmpetrov/ai-operations-agent/actions/runs/46492357176) · [Triage measurements](docs/OFFLINE_TRIAGE_WORKFLOW_CASE_STUDY.md#where-the-work-occurred)

## Architecture and trust boundaries

![Local system architecture showing the operational backend, offline recording and independent evaluation paths, verified build and browser replay](docs/assets/opspilot-architecture.svg)

The local FastAPI backend owns the operational routes. Alembic owns the PostgreSQL schema.
The recording exporter calls the Python runtime directly with a private in-memory SQLite
engine for each execution. The browser reads the resulting static files over loopback.
The optional OpenAI Responses adapter belongs to a separate, explicitly configured path.
The portfolio uses scripted adapters throughout. [Architecture and contracts](docs/ARCHITECTURE.md)

The runtime enforces queue and tool grants independently of the adapter. In **Required
detail denied**, the triage snapshot succeeds but the grant for recommendations is missing.
The runtime withholds the ranked queues and all evidence. The replay shows the public
error and the trace of how far execution got. [Denial and recorded trace](docs/SCREENSHOTS.md#required-detail-denied)

The build and browser check the selected recording's identity, contract and SHA-256
against the local catalog. Evaluation projections also have to match the frozen case
roster. These checks assume a trusted catalog and build. [Static verification](docs/ARCHITECTURE.md#static-build-and-verification)

## Independent Evaluation Lab

![Cross-queue Evaluation Lab showing 32 passing gates and an expected access denial for a wrong target](docs/assets/screenshots/evaluation-triage.png)

Open **Evaluation Lab**, choose a cohort and inspect the expected and observed outcome
for a case. In cross-queue triage, `wrong-unauthorized-target` passes because the runtime
denies the proposal and releases no evidence. The scorer also checks the execution
leading to that denial. One evaluator test changes an overdue ticket to one due at the evaluation time. The resulting answer passes the
runtime's internal checks, but the independent scorer catches the changed metrics and
recommendations. [Evaluator tests](tests/test_triage_evaluation.py)

The deliberate invalid proposals remain visible in **Quality metrics**. Across 40
triage proposals, 39 named the correct tool for the stage and 36 supplied the expected
arguments. Five proposals were rejected, including a repeated call ID. The accepted
and dispatched sequence matched expectations in all 32 cases. The legacy cohort uses
its own case-based denominators. [Metric definitions](docs/ARCHITECTURE.md#measurement-boundaries)

**Execution and security observations** identifies which counts came from evaluator
probes, SQLAlchemy or the SQLite driver. **Methodology and provenance** identifies the
dataset, report digest, source revision and packaging revision. The workspace trace
counts events from one recording. [Capture details and gallery](docs/SCREENSHOTS.md)

## Run the offline demo

Start in a Git checkout of this repository on macOS or Linux. Use **Python 3.11+**
(hosted CI uses 3.12) and **Node 22.22.0 or later in the 22.x series** with npm.
A fresh machine needs download access for the Python and locked frontend dependencies.
Docker, provider credentials and a running FastAPI server are unnecessary.

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -e .
.venv/bin/python -m ai_operations_agent.demo_replay
cd frontend
npm ci
npm run prepare:evaluations
npm run build
npm run preview
```

Open **[the local preview](http://127.0.0.1:4173)**. Select **Combined incident** and
**Triage with recommendations**, then **Open recorded run**. Choose **View evidence**
beside the overdue-ticket recommendation. Switch to **Required detail denied** for
the contrasting outcome, or open **Evaluation Lab** to inspect either cohort.

`prepare:evaluations` executes both original evaluators afresh. The build verifies and
packages that capture, checks contracts and types, and produces the static distribution.
Opening a recording or switching cohorts reads local assets. Stop the preview with Ctrl+C.
[Scenario matrix and frontend checks](docs/ENGINEERING_GUIDE.md#opspilot-static-replay)

For the **separate local API and PostgreSQL development setup**, follow the migration,
seed and loopback server instructions in the [engineering guide](docs/ENGINEERING_GUIDE.md#quick-start-mac).

## Engineering case studies

| Study | Engineering question |
| --- | --- |
| [Offline triage workflow](docs/OFFLINE_TRIAGE_WORKFLOW_CASE_STUDY.md) | Can one scoped snapshot support a ranked answer and its linked detail, including an atomic failure after capture? |
| [Offline composition comparison](docs/OFFLINE_COMPOSITION_STRATEGY_COMPARISON.md) | What changes when trusted code owns final evidence selection? Compares 22 paired cases and explains four inapplicable final-turn attacks. |
| [Historical live discovery](docs/LIVE_DISCOVERY_CASE_STUDY.md) | What did one operator-reported, bounded synthetic discovery run establish about tool choice and grounded output? |
| [Historical live assessment comparison](docs/LIVE_ASSESSMENT_COMPARATIVE_CASE_STUDY.md) | What did the diagnostics reveal about a rejected assessment and a subsequent accepted answer? |
| [Historical live assessment repeatability](docs/LIVE_ASSESSMENT_REPEATABILITY_STUDY.md) | Across five operator-reported assessments, two passed, two failed final-answer validation and one failed at the provider/adapter boundary. |

The historical reports describe manually initiated experiments on synthetic data.
They contribute no cases to the offline gates. Further live execution requires separate approval.

## Limits and trade-offs

The workspace replays static recordings. Synthetic tickets, fixed times and scripted
adapters make the observations reproducible within these finite populations. They
provide no estimate of live-model accuracy, production reliability, provider latency
or billed cost. Recorded agent presence alone cannot establish staffing capacity.
The ranking policy uses absolute counts, which can favor larger queues.

The operational backend is local-only and unauthenticated. Operational writes belong
to its explicit API routes. The agent tools are read-only, and a human retains ownership
of any ticket or staffing decision.

[Engineering guide and API contracts](docs/ENGINEERING_GUIDE.md) · [Architecture](docs/ARCHITECTURE.md) · [Screenshot gallery](docs/SCREENSHOTS.md) · [Test and database isolation](docs/ENGINEERING_GUIDE.md#tests-and-quality-checks)
