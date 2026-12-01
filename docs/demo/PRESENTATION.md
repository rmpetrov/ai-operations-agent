# OpsPilot technical presentation

Eight slides for a technical portfolio review. The editable local deck pairs native slide text with crops from the curated Sprint 6C gallery and architecture diagram. The gallery retains its original provenance. Fresh Sprint 6D-2A capture receipts and hosted regression evidence are identified separately.

## 1. OpsPilot

**On slide**

- Evidence-grounded queue triage for support leads.
- Recorded replay

**Visual references**

[Combined incident · ranked queues](../assets/screenshots/combined-incident.png)

**Speaker notes**

Imagine taking over a support shift with two queues in scope. OpsPilot shows which queue to review first and lets you follow a proposed action to the facts behind it. The browser opens a completed offline execution. A person decides what to do with the recommendation.

**Technical claim and sources**

The replay exporter uses scripted execution, scoped synthetic data and read-only tools. The workspace displays the saved public response. [Portfolio overview](../../README.md) · [Architecture and contracts](../ARCHITECTURE.md)

## 2. Which queue needs attention first?

**On slide**

- Three active tickets across two authorized queues.
- Incident Response has one overdue ticket, one nearing its deadline and two unassigned.
- The first action asks a lead to review the overdue ticket.

**Visual references**

[Combined incident · priority queue and first action](../assets/screenshots/combined-incident.png)

**Speaker notes**

A backlog count alone hides the deadline. Customer Care has one active ticket with no triggered signal. Incident Response has two active tickets and four signals. One breached ticket and one approaching the deadline describe different tickets in this fixture. The same tickets can also count as unassigned. These totals describe the authorized scope at the recorded time.

**Technical claim and sources**

The Combined incident recording ranks Incident Response first, followed by Customer Care. Recorded presence is one of the signals. [Combined incident gallery](../SCREENSHOTS.md#combined-incident) · [Scoped totals and ranked rows](../../frontend/e2e/replay.spec.ts)

## 3. Where execution happens

**On slide**

- Local operations · FastAPI serves operational routes. Alembic owns the PostgreSQL schema.
- Offline preparation · Exporters and evaluators call Python directly on private synthetic SQLite.
- Browser replay · React verifies a recording or report projection and reads it over loopback.
- The optional OpenAI Responses adapter is disabled by default. This demo uses scripted adapters.

**Visual references**

[System architecture · production build and browser replay](../assets/opspilot-architecture.svg)

**Speaker notes**

Trace the paths separately. The API is a local development backend with explicit operational routes. The exporter and the independent evaluators each seed isolated databases. Trusted code supplies the grants, the evaluation time and the limits. The scripted adapter can propose a tool. The runtime decides whether to dispatch it. Opening a replay fetches static bytes. Trusted Python code can explicitly configure the optional OpenAI Responses adapter. The recording exporter and evaluators use scripted adapters, and browser replay reads static files.

**Technical claim and sources**

The production frontend build verifies the selected assets. None of the browser interactions needs a FastAPI request, a running Postgres instance or a model call. [Architecture and contracts](../ARCHITECTURE.md) · [Build-time verification](../../frontend/vite.config.ts) · [Loopback preview](../../frontend/scripts/serve.mjs)

## 4. One snapshot supplies the action and its evidence

**On slide**

- The first ranked queue with a triggered signal is the eligible detail target.
- The overdue action links to /recommendations/0.
- Its evidence records one breached active ticket.

**Visual references**

[Linked recommendation · resolved JSON](../assets/screenshots/linked-recommendation.png) · [Cross-queue workflow · detail grant and target](../assets/opspilot-workflow.svg)

**Speaker notes**

Start at the JSON pointer. It resolves within the linked recommendation source, which identifies its parent snapshot. View parent source returns to the same queue at /queues/0. Building the detail from its captured assessment keeps the count consistent with the ranking. The runtime checks completeness, the public response and the candidate against its private evidence ledger before release.

**Technical claim and sources**

The selected detail uses the captured assessment. In the triage measurement window the evaluator observed zero statements or checkouts between snapshot return and release. [Evidence gallery](../SCREENSHOTS.md#linked-recommendation) · [Measurement boundaries](../OFFLINE_TRIAGE_WORKFLOW_CASE_STUDY.md#where-the-work-occurred)

## 5. A missing grant withholds the whole answer

**On slide**

- 1 completed snapshot
- 0 detail dispatch attempts
- 0 released sources or evidence references

**Visual references**

[Required detail denied · public error and trace](../assets/screenshots/required-detail-denied.png)

**Speaker notes**

The caller could read the authorized queues, but this workflow also required recommendations. The runtime checked the missing recommendation grant before dispatching detail. It returned access_denied with an inability explanation and empty sources and evidence. A reviewer can see how far execution got without receiving a partial ranking. Compare this missing grant with the wrong target in the next slide.

**Technical claim and sources**

The trace counters belong to this recording. They count logical runtime events. The independent evaluator supplies physical SQL counts. [Required detail denied](../SCREENSHOTS.md#required-detail-denied) · [Scenario matrix and replay behavior](../../frontend/e2e/replay.spec.ts) · [Workflow and release conditions](../ARCHITECTURE.md)

## 6. How an expected denial earns a pass

**On slide**

- A frozen case specifies the allowed target, public outcome and expected execution.
- The scorer checks the response, released evidence and dispatch observations.
- The SQLite driver saw 48 business SELECTs across 32 cases, including 25 across 13 answered paths.

**Visual references**

[Triage Evaluation Lab · wrong-unauthorized-target](../assets/screenshots/evaluation-triage.png)

**Speaker notes**

In wrong-unauthorized-target, the adapter proposed detail for a hidden queue. The runtime rejected it before the continuation and released no references. Seeing access_denied is one condition for a pass. The scorer also compares the execution with the frozen expectation. Probes observe dispatches, SQLAlchemy observes checkouts and statement attempts, and the SQLite driver observes physical statements. Fixture setup and before/after comparison reads sit outside that window.

**Technical claim and sources**

The evaluator matched the expected and observed denial. The 25 SELECTs are a subset of 48. Both counts belong to triage only. [Independent scorer and worked cases](../OFFLINE_TRIAGE_WORKFLOW_CASE_STUDY.md#three-observed-runs) · [Where the work occurred](../OFFLINE_TRIAGE_WORKFLOW_CASE_STUDY.md#where-the-work-occurred) · [Evaluator regression tests](../../tests/test_triage_evaluation.py)

## 7. What the engineering checks verified

**On slide**

- 32/32 triage gates · 13 complete answers and 19 expected errors.
- 26/26 legacy gates · 10 answers, 12 expected errors and 4 other controlled outcomes.
- Hosted CI at 7fac14f · 1,576 passes and 4 dialect-specific skips per database. The same backend suite ran on SQLite and migrated PostgreSQL 16.
- 50 Vitest tests and 14 Playwright tests passed in that CI run.

**Visual references**

[Triage cohort · result summary](../assets/screenshots/evaluation-triage.png) · [Legacy cohort · result summary](../assets/screenshots/evaluation-legacy.png)

**Speaker notes**

The fresh capture at 3cc5e79 reproduced both gate totals. All thirteen eligible triage answers matched the expected ranking and grounding checks. All six required recommendation lists matched membership and order. Across the separate replay catalog, ten executions answered and one returned its expected denial. The regression counts are historical hosted CI at the Sprint 6C revision. CI ran pytest twice, with TEST_DATABASE_URL set for the separately migrated PostgreSQL instance. Count each dialect independently.

**Technical claim and sources**

The two cohorts contribute 58 passing scenario gates. A gate can require an error or another controlled outcome. Neither that sum nor the database suite measures live-model accuracy. [Fresh capture receipts and verification](WALKTHROUGH.md#capture-provenance) · [Release measurements](../releases/v1.0.0-draft.md#verified-engineering-results) · [Hosted CI logs](https://github.com/rmpetrov/ai-operations-agent/actions/runs/46492357176) · [CI workflow](../../.github/workflows/ci.yml)

## 8. What a support lead can conclude

**On slide**

- The lead can inspect the scoped ranking and verify why an action was suggested.
- Absolute counts can favor larger queues. Recorded presence alone cannot establish staffing capacity.
- The gates cover finite scripted cases. Live-model accuracy, production reliability and billed cost remain unmeasured here.
- Roman Petrov · [https://github.com/rmpetrov/ai-operations-agent](https://github.com/rmpetrov/ai-operations-agent)

**Visual references**

[Combined incident · full recorded availability recommendation and explanation](../assets/screenshots/combined-incident.png)

**Speaker notes**

Return to the staffing recommendation. It asks a person to verify availability before acting. The release boundary and evidence are inspectable in these examples. The checksums bind files to a trusted catalog and build. They cannot authenticate a catalog that someone has replaced. The local operational API is unauthenticated. Separate operator-reported live experiments used synthetic data and contribute no cases to either offline cohort. The decision to change a ticket, an assignment or staffing stays with a person. The closing link opens Roman Petrov’s project repository.

**Technical claim and sources**

The project demonstrates reproducible behavior within its offline fixtures and a local trust boundary. The historical live reports have separate scope and evidence. [Limits and trade-offs](../../README.md#limits-and-trade-offs) · [Build and catalog trust](../ARCHITECTURE.md#static-build-and-verification) · [Separate live assessment evidence](../LIVE_ASSESSMENT_REPEATABILITY_STUDY.md)
