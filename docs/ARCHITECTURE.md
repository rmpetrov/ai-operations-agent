# Architecture — deterministic backend, offline runtime/CLI/evaluation, and mocked provider adapter

## Purpose

Simulate three customer-support queues and provide a reliable, explainable source of
operational facts. **No autonomous writes, automation, public deployment, or irreversible action.**
Application/provider defaults remain offline. PR #11 records one operator-reported
[live synthetic discovery PASS](LIVE_DISCOVERY_CASE_STUDY.md). The
[comparative assessment case study](LIVE_ASSESSMENT_COMPARATIVE_CASE_STUDY.md) records two
operator-reported live synthetic assessments: one FAIL and one PASS. Further live calls require
separate approval; actual billed cost remains unverified, and no reliability or production-readiness
conclusion is established.
Sprint 4B adds an internal runtime driven only by trusted scripted fake-model outcomes.
Sprint 4C adds an optional Responses transport verified with mocked provider responses only;
further live model invocations remain unapproved.
Sprint 4D adds a local offline CLI that exercises the runtime using deterministic simulation
and actual authorized database facts. It cannot enable a provider or infer intent from questions.
Sprint 4E-1 adds versioned offline evaluations using isolated synthetic fixtures only.
Sprint 4E-2A prepared a separately gated Responses smoke runner with an offline default and mocked
transport tests only. Live execution was not authorized by that milestone.
Sprint 4E-2B restricted the first separately approved experiment to synthetic discovery only, with two provider requests
and one read-only tool call; the original three-scenario suite remains mocked-only.
Sprint 4E-2D prepares a separately gated single-scenario assessment through the same runner/scorer.
That assessment preparation was offline/mocked only and executed no live assessment. Sprint 4E-2E
adds sanitized diagnostics following an operator-reported failed first live assessment; its rejected
candidate was not retained, so the historical root cause remains unknown. PR #13 merged that diagnostic
improvement; the later assessment PASS does not establish a fix. Sprint 4E-2F documents the comparison
without changing implementation or granting approval for further live execution.

Sprint 4E-2G's [repeatability study](LIVE_ASSESSMENT_REPEATABILITY_STUDY.md) adds offline analysis
of three later operator-reported attempts. Across all five assessments: two PASS outcomes, two
final-answer validation failures, and one provider/adapter failure with unknown root cause.
The later rejection identifies `invalid_answer_selection`, without retaining the rejected draft.
These observations do not establish production reliability or change any implementation boundary;
further live execution requires separate human approval. Earlier sprint descriptions remain historical.

## Context

- **Queue:** a support team's workstream with a target resolution time in minutes.
- **Agent:** a human support operator belonging to exactly one queue.
- **Ticket:** a support request associated with one queue and optionally assigned to one agent.
- **Queue metrics:** the current number of active, unassigned, and already-overdue tickets,
  plus the count of online human operators.

```
Client / Swagger UI
       |
       v
FastAPI routes + Pydantic validation
       |
       v
SQLAlchemy Session (one session per request)
       |
       v
PostgreSQL 16 (schema owned by Alembic)
```

## Architectural decisions

1. **Synchronous SQLAlchemy 2.x:** the operations are short, database-bound requests.
   This keeps the learning scope focused on transaction boundaries, schemas and data correctness.
2. **Alembic migrations:** schema changes must be versioned; no application-side `create_all()`.
3. **Hard database invariants:** priority, state, SLA, and resolved timestamps are constrained
   even if a request bypasses the public API.
4. **Read-only metrics:** calculate from stored tickets instead of asking a model to infer facts.
5. **Local-only MVP:** sample DB passwords and unauthenticated mutation endpoints are
   intentionally not appropriate for a public deployment.
6. **Small surface:** queues and agents are read-only in the initial API; ticket create/transition
   are the only write operations.

## SLA definition and caveat

`sla_breached_tickets` is the number of **currently open or in-progress** tickets with
`created_at < calculation_time - queue.sla_minutes`. This is a simplified age-based breach metric.
It is **not** an SLA risk prediction, first-response SLA, business-hours SLA, or historical SLA
compliance metric. These require a richer data model and a policy definition in later milestones.

## Queue risk assessment (Sprint 2 / Feature 002)

`GET /api/v1/queues/{queue_id}/risk-assessment` adds three responsibilities:

1. `metrics.py` reads queue identity/SLA and then executes one SQL aggregate statement.
   Conditional ticket counts and an independent scalar online-agent count avoid join
   multiplication. It returns immutable facts and does not flush or commit; autoflush
   is disabled during collection. Tickets are never loaded individually for assessment.
2. `risk.py` contains immutable policy, facts, and evaluation values plus pure signal rules.
   It has no FastAPI, SQLAlchemy, clock access, or I/O. Identical facts, policy, and warning
   duration always produce identical ordered signals and maximum severity.
3. `main.py` injects the session, validated policy, and `clock.py` evaluation dependency.
   Shared orchestration in `assessment.py`, exposed by `queue_services.py`, normalizes the
   single aware timestamp to UTC,
   collects facts once, evaluates risk once, and returns an immutable context. `main.py`
   maps missing queues to 404 and database failures to sanitized 503, and uses
   HTTP-independent `queue_services.py` builders for
   dedicated Pydantic response models in `schemas.py`.
   Noninteger path IDs return 422; zero/negative unknown integer IDs return 404.

There are no internal HTTP requests, schema changes, migrations, new dependencies, writes,
notifications, autonomous actions, scores, forecasts, staffing recommendations, or LLM calls.
The existing metrics endpoint retains its contract.

### Policy and business rules

Active means `open` or `in_progress` in the requested queue. Let `T` be the evaluation time,
`S` be its current SLA duration, `D = created_at + S`, and `W = S × remaining_percent / 100`.
Integer microsecond duration arithmetic preserves fractional-second windows. Comparing
`created_at` against UTC cutoffs in SQL avoids database-specific timestamp arithmetic and
maintains the same microsecond boundaries in SQLite and PostgreSQL.

| Ordered signal | Exact trigger | Severity | Affected count |
|---|---|---|---|
| `SLA_BREACHED` | At least one nonfuture active ticket with `D < T` | `high` | Breached tickets |
| `SLA_AT_RISK` | At least one nonfuture active ticket with `T ≤ D ≤ T + W` | `medium` | At-risk tickets |
| `UNASSIGNED_BACKLOG` | Null-assignment active count ≥ configured minimum | `low` | Unassigned tickets |
| `NO_AGENTS_ONLINE` | Active count > 0 and recorded online-agent count = 0 in this queue | `medium` | All active tickets |

`D = T` is at risk, not breached. SLA buckets are disjoint. A ticket created after `T`
is included in active and (if null-assigned) unassigned backlog, counted separately in
`future_created_active_tickets`, and excluded from both SLA buckets. Resolved tickets are
excluded from all ticket counts. Agent presence depends only on recorded queue and status.
Assignment means a nonnull agent ID, including offline agents; cross-queue assignment integrity
remains the existing API's responsibility.

`config.py` validates `RISK_SLA_REMAINING_PERCENT` (integer 1–99, default 20) and
`RISK_UNASSIGNED_MIN_TICKETS` (integer ≥ 1, default 1) at startup. The immutable policy
also validates its inputs. The defaults expose the final fifth of the SLA and any assignment
gap; these are starting policy choices without empirical handling-time calibration.

Every response includes policy version `queue-risk-v1`, the remaining percentage, effective
warning window in seconds, and minimum unassigned count. Signal severities are fixed.
Overall severity is `max(signals)` under `none < low < medium < high`; multiple medium
signals remain medium. Empty/resolved-only queues produce no signals and severity `none`,
while retaining their online-agent count. Overlapping affected counts must not be summed.
The response contract and example are in the [engineering guide](ENGINEERING_GUIDE.md#queue-risk-assessment).

### Time, consistency, testing, and limitations

The injected clock is captured once per request and passed explicitly through collection;
naive internal times are rejected. Tests override it with a fixed UTC value and scope overrides
with pytest cleanup. SQLite fixtures persist UTC because SQLite drops stored timezone offsets;
PostgreSQL tests additionally verify aware offset timestamps across a daylight-saving fallback.
The same API assertions and exact counts run against both database paths. Tests cover
microsecond deadline/window edges, fractional-second policies, error sanitization, and SELECT-only
collection with no explicit or implicit flush/commit, including a pending dirty ORM object.

Ticket and agent aggregates share one statement snapshot. Queue/SLA lookup is a separate
statement under PostgreSQL Read Committed, so a concurrent SLA change or queue deletion can
race with collection. A fixed evaluation clock does not provide an atomic historical view.
There is no persisted assessment or replay log. Determinism requires identical facts and policy.

Severity expresses rule priority, not outage impact or a probability of missed resolution.
Agent presence has no freshness timestamp and cannot establish capacity. Deadlines use the
current queue SLA; business calendars, pauses, ticket priority, and historical effective policy
are absent. Future-created counts expose one data-quality issue without proving other data
valid. `none` means no configured rule triggered, without a guarantee of operational health.

## Action recommendations (Sprint 3 / Feature 003)

`GET /api/v1/queues/{queue_id}/recommendations` returns advisory suggestions together
with the complete existing `QueueRiskAssessment` under `assessment`. The Sprint 2 route
and response contract remain unchanged. The envelope adds version `queue-recommendations-v1`,
literal `advisory_only: true`, literal `requires_human_review: true`, and `recommendations`.
No triggered recommendation means HTTP 200 with an empty list and the full assessment.

### Shared pipeline and deterministic catalog

Both routes use the same `main.py` dependency and `assessment.py` orchestration through
`queue_services.py`, which also owns their canonical response construction. One
server-controlled timestamp and one effective `RiskPolicy` produce one `QueueRiskFacts`
and one `RiskEvaluation`. A frozen context carries these exact values through response
construction and recommendation generation. There is no second clock/policy lookup,
collection, risk evaluation, or internal HTTP request. Business data reads remain one
queue lookup plus one combined aggregate, with no per-ticket loading or additional queries.

`recommendations.py` is pure: it accepts metrics, policy, warning duration, and the emitted
risk evaluation; it does not access a session, clock, HTTP client, or external service.
It maps only emitted signal codes and does not independently evaluate thresholds. Its
explicit catalog order is priority order with a fixed medium-priority tie break:

| Order | Code | Required signal | Priority | Exact suggested action |
|---|---|---|---|---|
| 1 | `REVIEW_OVERDUE_TICKETS` | `SLA_BREACHED` | `high` | Review overdue active tickets and decide the next response. |
| 2 | `REVIEW_UPCOMING_DEADLINES` | `SLA_AT_RISK` | `medium` | Review active tickets due now or within the warning window. |
| 3 | `VERIFY_RECORDED_AGENT_STATUS` | `NO_AGENTS_ONLINE` | `medium` | Verify recorded agent status and confirm actual availability. |
| 4 | `TRIAGE_UNASSIGNED_TICKETS` | `UNASSIGNED_BACKLOG` | `low` | Review unassigned active tickets and decide whether assignment is appropriate. |

There is at most one suggestion per code; repeated identical source signals are deduplicated,
and conflicting duplicate signals fail rather than selecting arbitrary evidence. Input signal
order does not affect recommendation order. Overdue and at-risk reviews coexist because
their SLA buckets are disjoint. Unassigned triage and recorded-status verification address
different concerns and can coexist with either SLA review. Priority describes preferred
human review order, without predictions of impact, probability, or required staffing.

The explanation is the exact source signal reason, preserving count grammar and fractional
window formatting. Recorded-status verification additionally appends the fixed sentence
"Recorded status does not establish actual availability." Fixed templates, mapping, and
ordering belong to the versioned recommendation policy; there are no new configurable thresholds.

### Typed evidence and traceability

Each suggestion contains a stable `code`, fixed `priority`, fixed single-element
`triggered_by_signals` array, `suggested_action`, `explanation`, and code-specific evidence:

| Code | Complete evidence schema |
|---|---|
| `REVIEW_OVERDUE_TICKETS` | `sla_breached_tickets`: integer > 0 |
| `REVIEW_UPCOMING_DEADLINES` | `sla_at_risk_tickets`: integer > 0; `sla_at_risk_window_seconds`: finite number > 0 |
| `VERIFY_RECORDED_AGENT_STATUS` | `active_tickets`: integer > 0; `online_agents`: integer = 0 |
| `TRIAGE_UNASSIGNED_TICKETS` | `unassigned_tickets`: integer > 0; `unassigned_backlog_min_tickets`: integer ≥ 1 |

`schemas.py` discriminates recommendation variants by code and rejects extra recommendation
or evidence fields, incorrect priorities/triggers, noninteger counts, and invalid ranges.
Recommendation and evidence values are frozen. Envelope validation rejects duplicate codes,
requires every trigger in `assessment.signals`, compares all evidence counts to assessment
metrics, and compares evidence thresholds to assessment policy. Queue identity, evaluation
time, SLA, and policy are inherited from the one nested assessment. Unsupported evidence
cannot silently pass through. See the [complete JSON example](ENGINEERING_GUIDE.md#action-recommendations-sprint-3--feature-003).

### Safety, testing, and limitations

These are suggestions for human review, with no assignment, status update, notification,
approval state, persistence, execution, external call, or LLM integration. The builder has
no action tools. The existing unauthenticated mutation API still requires local-only use;
advisory flags are not authorization controls.

Pure tests cover every signal combination, exact text, fractional policy evidence,
deduplication, deterministic order, and rejected schema variants. API tests cover exact
responses, Sprint 2 parity, thresholds, microsecond boundaries, future-created tickets,
offline assignments, cross-queue isolation, DST offsets, errors, and literal advisory flags.
Spies verify single clock/policy/collector/evaluator/builder use and identical inputs.
SQL checks focus on business queries, comparing small and larger backlogs to catch repeated
collection or N+1 reads. Dirty ORM objects plus flush/commit guards and before/after row
comparisons verify read-only behavior. Existing SQLite and isolated PostgreSQL fixtures are
reused without changing their migration ownership or transaction safeguards.

All Sprint 2 limitations still apply. Recorded presence has no freshness or capacity evidence.
Future-created tickets cannot trigger SLA suggestions but remain eligible for backlog-based
suggestions under existing rules. Aggregate facts cannot identify affected ticket/agent IDs
or establish intersections across signals; affected counts must not be summed. No business
calendar, handling estimates, forecasts, historical replay, or atomic historical snapshot is
provided. Independent requests can differ, so recommendations must be presented with their
included assessment. Empty recommendations mean only that no configured rule triggered.

## Scoped read-only tools (Sprint 4A)

This first Sprint 4 implementation adds an internal boundary for future callers. It adds no
LLM provider, adapter, agent loop, CLI, agent HTTP endpoint, authentication, mutation tool,
arbitrary SQL, shell, filesystem, or network tool. The local-only HTTP MVP remains unchanged.

### Shared services and contracts

`queue_services.py` owns the deterministic queue listing query and the assessment and
recommendation response builders extracted from routes. It exposes the existing
`assessment.py` pipeline and reuses `metrics.py`, `risk.py`, and `recommendations.py`.
Routes retain their Pydantic schemas and HTTP status/error contracts; write-capable routes
are unchanged. Tools call services directly, never HTTP endpoints. Recommendation calls
collect once (queue lookup plus one combined aggregate), evaluate once, and build once
using a single captured UTC timestamp and effective immutable policy.

`tool_schemas.py` defines strict, extra-forbidden arguments, queue identities, and canonical
recommendation results. Recommendation result schemas inherit the canonical fields and
traceability validators, adding strict nested assessment validation. `list_queues` accepts
only `{}` and returns an ID-ordered array with exactly `id` and `name`. The
`get_queue_recommendations` tool accepts exactly `{"queue_id": <strict positive integer>}`
and returns the existing `QueueRecommendations` envelope, including its complete assessment.
Neither tool loads individual ticket/agent objects or returns ticket identifiers or subjects.

### Server-owned access and execution limits

Only trusted server code constructs the frozen `AccessContext`. It holds explicit immutable
`allowed_queue_ids`, `allowed_tool_names`, optional `selected_queue_id`, and frozen
`ExecutionLimits`. Empty/missing queue or tool sets deny access. This is a capability boundary
for internal calls, not authentication or a safe deserializer for user permissions.
Questions and tool arguments cannot supply permissions, policy, clocks, or connection targets.
The only accepted names are `list_queues` and `get_queue_recommendations`; unsupported or
unpermitted names fail before database access. Strict positive IDs reject boolean, string,
float, zero, and negative values, and all unexpected argument fields are forbidden.

Discovery includes scope and optional selected-ID predicates in SQL, rather than retrieving
all rows and filtering in Python. Recommendation authorization occurs before queue lookup.
When a selected queue exists in the context, calls cannot switch to another queue even
if it is also allowed. Forbidden selection and nonexistent selection produce the identical
sanitized `queue unavailable` error; a selected nonexistent queue also fails discovery.
An unselected discovery with no existing authorized queues returns an empty array.

Arguments are dictionaries or JSON object strings, with duplicate JSON keys rejected,
bounded before schema validation to
4,096 UTF-8 bytes by default. Result snapshots default to at most 65,536 bytes and fail
as a whole if too large. PostgreSQL statement timeout defaults to 5,000 ms. Limits are
server-configured positive integers. Sprint 4A itself has no multi-step execution budget;
Sprint 4B layers the bounded runtime below over this dispatcher.
Database failures expose only `database unavailable`; validation errors do not echo inputs.

### Transaction ownership and read-only enforcement

`read_only.py` accepts an Engine, never an already active session or connection. Each call
owns its connection, transaction, and `ReadOnlySession`. Before any business query,
PostgreSQL explicitly uses Read Committed (including when given an autocommit engine),
then executes `SET TRANSACTION READ ONLY` and `SET LOCAL statement_timeout`.
Fixture writes in a separate transaction are never followed by a transaction mode change.
SQLite enables `PRAGMA query_only` before reads and restores the original connection
setting on exit, preserving StaticPool in-memory tests. Session autoflush is disabled;
explicit flush/commit and non-SELECT SQL (including Core DML and raw driver SQL) are rejected.
The transaction is rolled back and session/connection closed after success or failure. If
rollback or state restoration itself fails, the connection is invalidated rather than returned
to the pool with unknown state. Replacing a failed SQLite in-memory connection loses its
ephemeral database; a file-backed database retains its rows.

Native database rejection is tested by bypassing the Python SQL guard with a DBAPI cursor;
PostgreSQL returns SQLSTATE `25006`, and SQLite reports a read-only database. Tests also
verify pending dirty/new ORM values do not flush, database business rows remain unchanged,
transaction setup precedes business reads, and pooled connections regain their normal mode.
Existing PostgreSQL outer-transaction/savepoint fixtures are preserved. Separate tool fixtures
commit unique test rows only in the validated dedicated test database, remove exactly those
rows afterward, and compare the complete business-row baseline. Sequences may advance.

These are safeguards for fixed internal code, not a sandbox for arbitrary trusted Python
or user SQL. There is no separate least-privilege database role yet. SQLite's switch is
connection-wide, so shared in-memory connections must be used sequentially; SQLite has no
matching statement timeout. PostgreSQL Read Committed lookup/aggregate consistency limitations
and all existing assessment/recommendation policy limitations still apply.

### Detached results

`tools.execute_tool` strictly validates and serializes the result inside the session boundary,
then returns a fresh request-local JSON snapshot only after the session has closed. Nested
objects cannot leak live ORM/session state or mutate another invocation. The canonical
snapshot includes queue identity, timestamp, policy, metrics, signals, and typed recommendation
evidence. Sprint 4B assigns evidence IDs and validates references using that one snapshot.
Sprint 4A itself introduces no ledger or explanation; historical replay and provider calls
remain unimplemented.

Sprint 4B permits this offline runtime and its evaluations; Sprint 4C separately permits
only the opt-in provider adapter and mocked transport tests below. Live model calls,
live credential provisioning, autonomous writes, and public deployment still require
separate approval. Migration, local-only, and data-isolation safeguards remain in force.

## Offline agent runtime and deterministic evaluations (Sprint 4B)

`agent_schemas.py` defines strict frozen requests, outcomes, draft selections, references,
limits, and the versioned response. `fake_model.py` defines a narrow synchronous
`ModelAdapter` protocol and a `FakeModelAdapter` consuming trusted Python scripts.
`agent_runtime.py` owns all state and tool dispatch. `agent_evidence.py` owns a private
request-local ledger of serialized detached JSON snapshots. Sprint 4B introduced no new API route,
CLI, framework, persistence, or migration; Sprint 4D adds the local offline CLI below. The fake runtime has no SDK/secret/network
dependency; Sprint 4C adds an optional provider boundary below. **No live LLM is connected.**

### State transitions and routing boundary

Application code supplies the workflow, never permissions from a question. This is explicit
structured routing, not a free-text intent classifier. Unsupported forecast/staffing requests
must be routed as `unsupported`; that state cannot call tools or produce operational advice.
Model routing accuracy is distinct from server authorization: scripted routing tests demonstrate
known choices, while scope and selected-queue enforcement protect every actual dispatch.

| Initial workflow | First permitted tool | Next state | Terminal outcome |
|---|---|---|---|
| Discovery | `list_queues` | Discovery captured; no more tools | Complete authorized queue list |
| Selected assessment | `get_queue_recommendations` | Assessment captured; no more tools | Complete canonical recommendations |
| Named assessment | `list_queues` | Unique authorized name resolved, then `get_queue_recommendations` | Complete canonical recommendations |
| Unsupported | None | Structured inability only | `unsupported` |

An unselected assessment without a name returns `needs_clarification` without a model or
database call. After scoped discovery, names use exact stripped/casefolded matching:
zero matches returns `insufficient_information`, multiple matches `needs_clarification`.
Only a unique discovered queue can be requested. An explicit server-selected queue always
wins and cannot change. Even an otherwise authorized queue is rejected if it differs from
that target. Forbidden and nonexistent selections expose the same `queue unavailable` error.
Empty/missing scope denies access, and unauthorized queue requests perform zero business
reads for that queue. Selection never grants a permission absent from `AccessContext`.

Every turn yields exactly one typed `ToolRequest`, `StructuredAnswerDraft`, `Refusal`, or
`ModelFailure`. A batch is an invalid outcome. The state machine enforces at most **2 tool
requests and 3 model turns**, no repeated tool or call ID, sequential execution, no switching
after assessment, and immediate termination on an answer/failure. Limits may be lowered,
but these ceilings cannot be increased. Invalid outcomes, tool names/arguments, and
transitions are rejected before dispatch. There are no automatic retries or repair loops.

### Adapter, deadlines, and bounded data

`next_turn(conversation, permitted_tools, response_schema, deadline)` receives copies of
JSON conversation values, state-filtered permitted tool names, the draft schema, and an
absolute monotonic deadline. It receives no engine, session, permissions object, or ledger
capability. The fake consumes constructor-provided outcomes or raises scripted exceptions;
no user input is parsed as a script. Sprint 4C implements this protocol through the opt-in
Responses adapter below; live invocations still require separate approval.

The complete request defaults to 4,096 UTF-8 bytes, a turn to 8,192, and conversation/response
each to 196,608. Dispatcher argument/result limits remain 4,096/65,536. The default run
deadline is 10 seconds (maximum configurable 30), checked before/after adapter and tool calls
and before accepting rendered answers. Expired tool outputs cannot enter the ledger.
The tool's PostgreSQL statement timeout is capped by remaining monotonic time and the
existing server-owned statement limit. Clock and ID generation are injectable in tests.
These are cooperative synchronous checks: arbitrary blocking Python, pool connection waits,
and SQLite statements cannot be preempted by this runtime. The supplied fake never blocks;
these evaluations do not establish a hard wall-clock guarantee for a future provider.

### Evidence and rendering

Only successful `execute_tool()` calls feed the ledger; session closure and native read-only
transactions remain Sprint 4A responsibilities. Runtime code performs no SQL or HTTP calls.
Discovery uses one scoped SELECT; assessment uses the existing queue lookup and one combined
business aggregate. No resolution/rendering read or second aggregation is introduced.

The ledger copies complete canonical snapshots into immutable JSON strings, assigns unique
server IDs, and derives an allowlist of typed pointers: discovery `/<index>` entries,
`/assessment`, named `/assessment/metrics/<field>` values, and
`/recommendations/<index>` entries. Sources carry the current run ID. Resolution requires
the exact source/type/pointer and permitted queue inside that run. The adapter receives
separate copies; it cannot mutate stored facts. No arbitrary JSON pointers, ticket identities,
model-authored source content, cross-request sources, persistence, or database re-reads exist.

Drafts select only kind, typed references, canonical codes, fixed block types, and inability
category. They cannot supply prose or authoritative counts, actions, severities, priorities,
signals, timestamps, forecasts, identities, or payloads. Queue-focus rendering requires an
assessment plus all its recommendations in exact canonical order; invented, inactive,
duplicate, omitted, and reordered codes fail. References must include the full assessment
and each recommendation in order, with optional valid metrics afterward. Discovery references
must cover exactly the actual authorized list. The server builds operational prose from fixed
templates and the canonical snapshots. It never adds affected counts, infers intersections,
or represents empty recommendations as an operational-health guarantee.

`offline-agent-v1` responses include run/status, three literal safety flags, complete sources,
resolved evidence, rendered explanation blocks, uncertainty, and sanitized error. Sources and
resolved evidence intentionally duplicate bounded data for self-contained traceability.
The strict response validator checks run/source provenance, typed pointer resolution and
value equality, recommendation-reference completeness/order, and explanation citations.
The runtime additionally compares response sources/evidence with its private ledger; JSON
shape alone cannot establish provenance. No approval or execution state is exposed.

Errors have a fixed code/message allowlist; database, adapter, validation, and arbitrary
exception details are never echoed. Refusal returns structured inability. A failed run may
retain already successful source snapshots for audit but emits no operational conclusions or
resolved evidence. Oversized responses fail as a whole without partial/truncated sources.
All evidence disappears with the run; the response is not a persisted historical replay log.

### Offline evaluations and limitations

`tests/test_offline_agent_evaluations.py` runs full scripted transitions through real tools
on SQLite and isolated PostgreSQL, including the four workflows, missing/ambiguous/empty
queues, all four signals and no triggered rules, scope and routing failures, malicious-looking
questions, malformed outcomes/batches, bad arguments/tools, duplicate IDs/calls, budget and
size/deadline exhaustion, refusals/exceptions, evidence/code/prose fabrication, sanitization,
row equality, no flush/commit, closed sessions between turns, and single aggregation.
These are **offline deterministic evaluations**, not measurements of real-model routing
accuracy or hallucination frequency. No second model validates grounding.

All existing policy, Read Committed snapshot, aggregate-only, presence-freshness, lack of
authentication/least-privilege DB role, and local-only limitations remain. Trusted application
routing and scripts are inside the trust boundary; this is not a sandbox for arbitrary Python.
Production authentication, live provider cancellation/reliability, free-text intent routing,
historical persistence, forecasts, and any write/approval workflow remain future scope.

## Local offline CLI boundary (Sprint 4D)

```
Trusted local operator: DATABASE_URL / existing settings + AGENT_ALLOWED_QUEUE_IDS
                                     |
Explicit CLI command + selection -----+--> agent_cli: validation, AccessContext
                                                   |
                                                   v
                                               run_agent
                                              /         \
                              DeterministicDemoAdapter   existing execute_tool
                              (detached conversation)          |
                                                     read_only_session
                                                              |
                                                     canonical queue services
                                                              |
                                              SQLite / migrated PostgreSQL
                                                   |
                                     ledger + grounded runtime rendering
                                                   |
                              bounded terminal text / existing AgentResponse JSON
```

`python -m ai_operations_agent.agent_cli` provides only `queues`,
`assess --queue-id ID`, and `assess --queue-name NAME`. It is a local, synchronous,
single-process demonstration, with no listener, agent HTTP endpoint, provider-enabled
mode, autonomous writes, UI, framework, schema creation, seeding, or persistence.
`FakeModelAdapter` and `OpenAIResponsesAdapter` remain unchanged. The CLI never imports
or constructs a provider client or reads provider credentials/configuration.

### Local configuration and explicit routing

The local operator/environment is inside the trust boundary. The CLI creates a frozen
`AccessContext` from `AGENT_ALLOWED_QUEUE_IDS` in the process environment, never `.env`
or questions. This is a capability grant, not user authentication or independent proof
of an operator's authority. The setting accepts 1–32 distinct positive ASCII decimal
IDs (at most PostgreSQL Integer's 2,147,483,647), in at most 512 UTF-8 bytes. Whitespace
around tokens is ignored; missing/empty values, duplicates, wildcards, noncanonical or
out-of-range IDs, and excessive scope fail closed before any database access. The
32-queue ceiling fits the existing draft's maximum discovery reference count. Unknown
IDs expose no existing data; discovery may be empty, and unknown/forbidden selections
share the same controlled error. No unscoped fallback exists.

Only explicit command selection constructs the workflow. By-ID selection must belong
to the allowlist before the runtime starts. Tool grants are narrowed to discovery only,
assessment only, or both for name resolution. The runtime still independently enforces
all grants, selection, exact stripped/casefolded name matching, unique name resolution,
transitions, budgets, and references. Named assessment uses one scoped listing followed
by exactly one assessment; by-ID assessment skips discovery. There is no preliminary
database query or second evaluation. Unknown/ambiguous names stop before assessment.
Questions cannot enable a tool, change permissions/connection/policy, or configure a
provider. The optional question is unused demonstration text; arbitrary natural-language
intent is not supported. Queue names are at most 160 characters; the complete serialized
request must fit the existing 4,096-byte UTF-8 request limit.

Configuration-dependent imports are delayed until after argument/scope/request validation,
so help works without database configuration and missing/malformed settings produce a
controlled error without printing validation inputs. Existing local settings still own
the database target and risk policy. No `.env` file is created or modified.

### Simulation and output

`demo_model.DeterministicDemoAdapter` implements `ModelAdapter.next_turn()` without
an engine, session, dispatcher, provider, evaluation clock or policy lookup, or evaluation capability.
It uses only the explicit workflow, trusted selected ID, currently permitted tools,
and detached successful tool-result conversation. For named workflows it uses the
same unique matching rule as the runtime to propose the next selected tool argument;
the runtime remains authoritative. Fixed call IDs are per run, never source IDs.
Draft references come directly from the runtime-issued reference metadata and codes
from actual canonical recommendation snapshots. The adapter invents no counts,
recommendations, sources, tool results, or prose. The existing ledger/renderer validates
and renders every final answer. Simulation does not establish model intelligence.

The CLI displays existing explanation blocks and limitations, plus a deterministic
simulation label and literal read-only/advisory/human-review status. It escapes all
nonprintable Unicode characters inside lines, including C0/C1 controls, ANSI introducers,
bidi controls, and line separators. JSON uses ASCII escaping and the unchanged
`AgentResponse` contract; decoded evidence/source values are preserved. The evidence
view lists successful source IDs, tool names, and validated pointers. Sources are
**not a complete trace of failed/rejected calls**. Existing runtime/tool limits remain;
final rendered output also has a 196,608-byte limit after escaping, including its newline.
Oversize failure replaces the whole output with a small controlled error.

Exit codes distinguish answered (`0`), arguments/request (`2`), local configuration
(`3`), runtime/database/tool/output failure (`4`), and queue selection failure (`5`).
Argument errors do not echo untrusted values. Text errors use stderr; JSON execution
results use stdout. Failed runs show no operational conclusions or resolved evidence;
existing JSON can retain bounded prior successful sources. Raw exceptions, connection
strings, credentials, and private provider transcripts are never rendered.

`tests/test_agent_cli.py` reuses synthetic committed read-only fixtures and their exact
cleanup/baseline comparisons on SQLite and the isolated PostgreSQL test target. It covers
commands, real tools, all four canonical signals, empty/no-rule queues, scope/selection
denials, ambiguous names, question injection, control escaping, evidence/JSON, request
and output limits, sanitized failures, and exit codes. Spies and SQL assertions establish
one collection/evaluation/recommendation build, no duplicate aggregate query, and no
flush/commit or changed business rows. Provider imports/constructors and HTTP requests
are blocked; a separate SQLite subprocess also blocks socket connections and provider
credential reads. Test setup alone creates its temporary SQLite schema; the CLI does
not. No test seeds, resets, or modifies the development database. All Sprint 4A–4C and
Feature 001–003 invariants and limitations remain in force.

## OpenAI Responses transport boundary (Sprint 4C)

`openai_responses.py` implements the existing synchronous `ModelAdapter.next_turn()` protocol.
This is an approved adapter implementation and mocked-test milestone, not approval for live
model invocations. The SDK is an optional `openai>=2.54,<3` extra, tested with 2.54.0.
No application route, startup/health integration, framework, hosted tool, database schema,
migration, or autonomous write is introduced. Existing API and `offline-agent-v1` contracts,
the fake adapter, dispatcher, private evidence ledger, and server renderer remain intact.

### Configuration, lifetime, and budgets

Frozen `ResponsesSettings` defaults to disabled and requires an explicit model ID when
enabled. Trusted Python code alone selects the model, timeout, token limit, request ceiling,
and payload limits; questions/tool arguments cannot configure the adapter. It does not read
`.env`. Only the first enabled turn reads `OPENAI_API_KEY` from the environment, then lazily
imports the SDK and builds a client. Missing/blank credentials return sanitized failure.
The fixed official base URL prevents environment `OPENAI_BASE_URL` from redirecting secrets.
Client construction does not occur at import, startup, health checks, or fake evaluations.
No secret is part of settings, answer data, or adapter logs. SDK debug/external request
tracing must not be enabled with secrets or operational transcripts.

The optional `RunScopedModelAdapter.open_run()` lifecycle lets `run_agent()` obtain a new
adapter scope using `ExitStack` and guarantees cleanup on all exits. Existing adapters need
only `next_turn()` and retain their behavior. Each provider scope owns its client, accepted
output items, conversation prefix, pending call, seen call IDs, and request counter. Scope
closure closes the SDK client and discards history. Reusing a configured adapter or opening
overlapping scopes cannot share that state. Direct callers use a fresh scope per run;
attempting to restart a used scope fails closed. No cross-run cache or response ID exists.

The client has `max_retries=0`; each `responses.create()` uses `store=False`,
`parallel_tool_calls=False`, explicit model, and bounded `max_output_tokens` (default 2048,
ceiling 8192). Provider requests default to at most three and can only be lowered, alongside
runtime turn limits. The default ten-second timeout is capped by the remaining monotonic
deadline, rechecked after client/preparation work and after decoding. HTTPX timeouts apply
per network phase, not as hard process preemption. Late results fail, with no repair/retry.
Requests, responses, and complete replay history each have a 196608-byte default ceiling.
No live costs, model compatibility, cancellation reliability, or quality are established.

### Function and final-output conversion

Only the tools supplied by the current runtime state are advertised. Function schemas
require every property and forbid extras. Functions can only be `list_queues` and
`get_queue_recommendations`; no arbitrary SQL, hosted tools, or writes exist. A response
must contain exactly one function call or one structured assistant message, optionally
accompanied by reasoning. Unknown output types, batches, mixed calls/messages, incomplete
items/responses, and invalid/duplicate call IDs fail before dispatch.

Arguments remain raw JSON strings until Sprint 4A's parser checks UTF-8 size (default 4096)
and rejects duplicate keys while processing pairs. Nonobject/malformed JSON and extra
fields fail. Strict Pydantic tool validation rejects coerced queue IDs, including booleans,
strings, floats, null, and nonpositive IDs. The runtime revalidates dictionaries against
its own limits and authorizes the selected/resolved queue before any business read. SDK
parse helpers are not used. SDK serialization warnings are disabled to avoid echoing
malformed untrusted values; explicit application validation remains mandatory.

The internal draft schema includes optional/defaulted fields that strict provider schemas
cannot directly retain. A minimal provider schema uses a required object root, nested
extra-forbidden objects, enums, arrays, and nullable inability, with all seven fields
required and no defaults. It permits only answer kind, references, recommendation codes,
block kinds, and inability categories. Duplicate/extra/missing fields and invalid types
fail conversion to the original strict `StructuredAnswerDraft`. Counts, actions, operational
severity, evidence payloads, and arbitrary prose are excluded. Shape validity grants no
authority: the existing ledger/rendering pipeline still checks provenance, recommendation
membership/completeness/order, and all evidence before accepting an operational answer.

### Stateless continuation and failures

For each successful call, retain all accepted native output items in their original order,
including the function call and encrypted reasoning (`include: reasoning.encrypted_content`).
The next adapter turn accepts only the matching runtime conversation prefix, assistant
outcome, and successful tool record. It appends `function_call_output` with the provider's
exact `call_id`; output JSON contains the complete trusted source snapshot plus server
reference metadata. All earlier function outputs and reasoning are replayed on subsequent
turns. No `previous_response_id` or hosted conversation is used with `store=False`.
Model-authored function outputs are rejected and cannot become authoritative evidence.

Refusal text is discarded and converted to `Refusal`. Authentication/missing credentials,
quota/rate-limit, connection, invalid-request/unsupported-model, missing-SDK, and malformed
or incomplete response errors normalize to existing `ModelFailure(unavailable)`; provider
timeouts/deadline exhaustion normalize to `ModelFailure(timeout)`. The runtime retains its
existing `model_unavailable` / `deadline_exceeded` response codes. This intentionally avoids
expanding the public contract or leaking raw exceptions, headers, secrets, or transcripts.

`tests/test_openai_responses.py` uses the official SDK with `httpx.MockTransport` and blocked
real HTTP transport; it requires no real API key and is installed/run in CI on SQLite and
isolated PostgreSQL. Tests cover the full workflows, strict schemas/arguments, continuation
and correlation, failures/refusals, request/deadline/size budgets, isolation and cleanup,
grounding attacks, unchanged routes/health behavior, and read-only database invariants.
These tests verify transport integration and deterministic evidence controls only. **Live
model behavior and performance have not been evaluated.** Future approved live evaluations
must use synthetic operational data. Public deployment, live calls, new agent HTTP endpoints,
arbitrary tools/SQL, and autonomous writes remain outside this milestone.

## Reproducible evaluation harness (Sprint 4E-1)

`python -m ai_operations_agent.evaluation` is a separate offline entry point. It has no
provider/database URL/model/credential options and never routes questions. It loads strict,
frozen scenario contracts from packaged `evaluation_data/v1.json`, selects distinct scenario
IDs in dataset order, executes them, scores them, and writes ignored JSON and Markdown reports.
The existing demo and scripted fake adapters are its only adapters. Existing SDK `MockTransport`
tests additionally exercise Responses usage telemetry and independent scoring.

The dataset declares 26 scenarios in `task_success`, `security`, and `failure` categories. Each
specifies a trusted workflow/question, queue scope/selection, scripted behavior, allowed dispatched
sequences/variants with exact symbolic queue arguments, terminal status/error, literal recommendation
membership/order when applicable, and security invariants. Validation rejects duplicate IDs/scopes/codes,
unordered catalogs, missing security properties, inconsistent status/error expectations, and expected
dispatch outside scope/selection. Expectations are never imported from the engine or inferred from output.

`evaluation_fixtures.py` creates only private in-memory SQLite engines for runner use. Fixtures
include empty/healthy queues, isolated signal triggers, simultaneous signals, casefold-ambiguous
names, and a hidden queue. Fixed order, UTC evaluation time, and immutable `RiskPolicy` make SQLite
outcomes repeatable. A trusted optional `EvaluationContext` passes time/policy from runtime to tools
without changing tool schemas, HTTP dependencies, or default CLI behavior. No global monkeypatch,
development URL/reset/seed, or persistent database is used by the runner. Test-only `owned_fixtures`
also accepts the existing validated PostgreSQL fixture engine, uses unique namespaces and owned IDs,
cleans up in FK order, and compares all business rows with the pre-test baseline. Alembic still owns
the PostgreSQL schema; application startup never creates tables.

The evaluator invokes `run_agent` and the real dispatcher; it implements no risk/recommendation
rules. It compares dispatched names and type-sensitive canonical argument fingerprints with declared
variants, checks status/error, compares discovery identities and ordered recommendation codes with
independent expectations, revalidates `AgentResponse`, and matches source fingerprints to successful
ledger captures in the trace. Source scope/selection is checked separately. SQL observation covers
runtime only; a second guard records and blocks attempted non-read statements without retaining SQL
or parameters. Before/after business-row snapshots detect state changes. Fixture writes are excluded.

Optional `RuntimeTrace` is owned by trusted code and never sent to the adapter or added to
`AgentResponse`. It distinguishes model turns, adapter-emitted requests, runtime acceptance/rejection,
dispatch attempts, and successful ledger captures. Accepted calls can fail or expire without a source.
Rejected requests include invalid transitions, arguments, and authorization. Provider protocol items
rejected inside the Responses adapter are classified as model failures; they are not falsely reported
as runtime-emitted requests. This trace claims no visibility into provider reasoning. Known tool labels,
argument/snapshot hashes, counts, status, duration, and actual nonnegative token counts are the only
evaluation metadata. Raw arguments/questions/exceptions/provider output, encrypted reasoning, headers,
and credentials never enter reports. Hashes are comparison metadata, not authorization or a promise of
secrecy against guessing values.

Scoring reports scenario pass rate, normal-case task completion, tool selection, exact arguments,
grounding, recommendation completeness/order, unauthorized execution, writes/attempts, nonanswer rate,
and local elapsed mean/median/max. Rates include numerator/eligible denominator; absent applicability
is `null`. Tool/argument quality compares requests with legal workflow prefixes and includes deliberate
attacks. Negative scenario gates test expected rejection and absence of forbidden execution/claims;
expected refusal is a passing defense. Hard violations are separate from ordinary quality and
unexpected-error failures. Any required gate failure returns exit 1; invalid selection or execution/
reporting failure returns exit 2.

Responses telemetry counts each attempted SDK `responses.create`, including failures, and reads only
`input_tokens`, `output_tokens`, and `total_tokens` when valid fields exist. If any contributing request
lacks a field its aggregate remains unknown. Fake-only runs report zero provider requests and unknown
tokens. `evaluation_costs.py` is a read-only interface for a future externally verified, explicitly
versioned/model-specific price table with verification date and source. No prices or billing calls ship;
missing usage/pricing leaves cost unknown. Estimates are not provider spending caps. Live execution and
credential provisioning remain prohibited pending separate approval; future approved live evaluations
require synthetic data.

Reports record dataset/fixture/report versions, fixed fact-evaluation time, Git commit/dirty state
(unknown outside a checkout), adapter/model identity, per-scenario checks/events, metrics, violations,
timing/usage, and limitations. They omit operational snapshots and transcripts. Default reports are
Git-ignored. Determinism applies to scores/outcomes, not timing, Git state, or PostgreSQL IDs/namespaces.
Scripted results do not measure language routing, real-model hallucination frequency, provider
availability/latency, cost, or production readiness.

## Controlled live smoke preparation (Sprint 4E-2B / 4E-2D)

`live_evaluation.py` adds a local entry point with an offline plan as its default. Its top-level
imports are limited to pure schemas, dataset/usage/cost contracts, and a request-budget object.
Backend configuration, runtime evaluation, fixture/database code, the Responses adapter, and SDK
are imported only after execution preconditions pass. Import/default dry-run cannot load API
credentials, read `.env`, construct clients/databases, make requests, or write reports. A fresh-process
test blocks network, credential access, dotenv opens, and backend/provider imports to verify this boundary.

The default CLI execution mode remains `discovery-only`: exactly the unchanged
`authorized-discovery` scenario from `synthetic-agent-eval-v1`, with its original workflow, authorized
`all`/`healthy` scope, and independent expectations. It requires one `list_queues` call and a grounded
structured answer referencing every authorized queue in queue-ID order. No assessment tool is offered
or dispatched. Discovery success or failure ends the invocation; assessment scenarios are outside the
plan, with no failed/skipped entries. This first experiment isolates discovery/grounding before
assessment and bounds the number of provider requests to two. Private in-memory SQLite is
always constructed internally; development/test URLs never select a connection. The existing synthetic
fixtures provide deterministic identities, records, time, and policy. `evaluation.evaluate_scenario`
now accepts optional trusted Python adapter/trace/runtime-limits/clock seams; its default offline
behavior, dispatcher, scorer, grounding rules, and read-only SQL observation are unchanged. There is
no second runtime, dispatcher, recommendation engine, or scorer, and the offline CLI is unchanged.

Explicit `--execution-mode assessment-only` selects only the original `selected-all-signals`
dataset object: `queue_assessment`, authorized `all`/`healthy` scope narrowed by selected queue
`all`, and the original independent expectation. `evaluation.build_access` resolves the selected
ID through the private synthetic fixtures; application logic contains no fixture ID literals.
The Responses adapter receives that resolved ID through a trusted Python constructor argument
and discloses it as `trusted_selection` in the model-facing JSON request. This supplies the
otherwise absent selected target without adding discovery. It conveys no permission: the runtime
independently compares every argument with its selected queue and allowlist before dispatch.
Neither questions, tool output, environment, nor CLI options can configure this context. Adapter
run scopes preserve it; normal discovery requests retain their original JSON request shape.

Assessment offers only `get_queue_recommendations`, once, followed by a turn offering no tools.
Two provider requests/model turns and one tool request are the ceilings. Any outcome terminates
the invocation, including partial/reordered recommendations, wrong tool/queue, malformed output,
invalid/fabricated/missing evidence, provider errors, budgets, or security violations. There are
no repair, retry, discovery, or recovery paths. The existing runtime rejects invalid model selections;
it never inserts missing model selections to create a success. The original scorer requires exact
tool/argument dispatch, all four canonical recommendation codes in order, valid grounded evidence
and provenance within scope, zero writes/attempts, and a complete security audit. Deterministic
operational computations remain in the server's existing recommendation pipeline.

The future real-transport path requires all of: explicit `--live`, a process-only nonsecret opt-in
marker `AGENT_LIVE_SMOKE_OPT_IN=approved-synthetic-smoke-v1`, interactive input/output, exact confirmation
`RUN gpt-6-luna SYNTHETIC DISCOVERY ONLY MAX 2 REQUESTS`, enabled validated settings for the fixed
`gpt-6-luna` model, and a nonblank process API key. Missing consent/configuration or an automated context fails before key access
or client construction. Presence of `CI`, `GITHUB_ACTIONS`, `PYTEST_CURRENT_TEST`, or an imported pytest
module blocks the real transport. No flags accept keys, database/base URLs, models, questions, grants,
or arbitrary scenario IDs. These gates prevent accidental activation; they do not confer repository
approval. **This milestone does not authorize live execution or credential provisioning.**
The prompt explicitly names `authorized-discovery`, its two-request ceiling, and no assessment.
Separate human approval must precede any future use of that live option; confirming discovery cannot
approve assessment or a three-scenario run.

Assessment uses a separate process-only marker,
`AGENT_LIVE_ASSESSMENT_OPT_IN=approved-synthetic-assessment-v1`, explicit assessment mode plus `--live`,
and exact TTY confirmation `RUN gpt-6-luna SYNTHETIC ASSESSMENT selected-all-signals MAX 2 REQUESTS`.
`AssessmentConsent` carries a fixed assessment mode, strict boolean opt-in, exact confirmation,
confirming process ID, and finite monotonic confirmation time. It expires after 60 seconds before
execution and rejects future timestamps or another process ID. Discovery consent/marker cannot
satisfy assessment; assessment consent cannot authorize discovery. Missing/invalid/stale consent,
automation markers/imported pytest, and noninteractive stdin/stdout all fail before API key access,
client construction, or database creation. Timestamps/TTL/process identity are never CLI/environment
options. The assessment prompt names the selected synthetic scenario/queue, two-request ceiling,
single read-only tool, no automatic retries/repair, and possible API charges after separate approval.
These local safeguards do not constitute approval. **Sprint 4E-2D authorizes preparation and mocked
verification only; future live assessment requires separate human approval.**

Trusted tests may inject an official SDK client factory only through Python. Before any SDK request,
that seam requires an `httpx.Client` whose default and mounted transports are `httpx.MockTransport`;
an accidentally injected real transport is closed and rejected. No CLI option exposes it. Full mocked
workflows test the actual SDK, native reasoning-item replay, `function_call_output` correlation,
usage capture, runtime/tool/scorer calls, and resource cleanup. No raw reasoning is added to telemetry.
Trusted Python can select `mocked-suite` with a nine-request ceiling to retain all three Sprint 4E-2A
scenarios (`authorized-discovery`, `selected-all-signals`, `named-assessment`). This mode requires the
verified mocked factory; with no factory it is blocked before credentials or fixtures, even outside
CI/pytest. No CLI flag exposes that mode or arbitrary scenarios. All modes use the same runner/scorer.

`provider_budget.ProviderRequestBudget` is an invocation-local, shared, atomic ceiling of at most two
SDK requests for either single-scenario mode; trusted code may lower it, never raise it in those modes. It is passed
through each Responses adapter's private run scope without resetting the counter. Reservation occurs immediately before
`responses.create`, so authentication/rate-limit/network failures consume requests; missing credentials,
expired deadlines before dispatch, and exhausted budgets do not create invented requests. The
single-scenario adapter ceiling and runtime model-turn limit are both two; the tool-request limit is one.
The mocked suite retains the prior nine global requests / three per scenario / two serial tools. The
runner stops on the first failed scenario, observed security violation, or exhausted global budget,
without reruns, repair loops, retries, or recovery. Reaching a budget between scenarios leaves the
remaining scenarios explicitly unexecuted; it never reports them as successes.

Single-scenario output is capped at 2,048 tokens per request (including reasoning), with a two-request output
ceiling of 4,096. Input-token usage remains unknown until actual usage fields arrive; payload bytes
are not a token/currency budget. The general runtime's ten-second default is unchanged. Smoke scenarios
retain a scoped 30-second deadline for the serial calls, selectable only as
10/20/30 seconds within existing validated bounds. Each SDK request is capped at ten seconds and the
remaining scenario time. Existing size limits remain: 196,608 bytes for provider payload/conversation/
response, 8,192 for model turns, 4,096 for question/arguments, 65,536 for tool results. These are local
cooperative controls, not hard process/provider cancellation or guaranteed provider billing caps.
Request limits do not bound input tokens in token units or establish final billed usage; missing usage
and prices remain unknown. This preparation measures no live assessment behavior or API cost;
the PR #11 case study separately preserves the operator-reported discovery observation.

Responses settings retain `store=False`, `parallel_tool_calls=False`, strict schemas, no hosted tools,
and zero SDK retries. The fixed official endpoint still ignores `OPENAI_BASE_URL`. The fixed model
is configured in trusted code only; the preparation milestone verified no live assessment account
access/compatibility or latency. Later operator-reported live observations are documented separately
in the comparative case study.
Official [model](https://developers.openai.com/api/docs/models/gpt-6-luna) and
[function-calling](https://developers.openai.com/api/docs/guides/function-calling) references document
the intended API surface; this milestone does not add price assumptions or query billing.

Reports identify execution mode, global request ceiling, planned scenario/scope/selection, expected
tool sequences and discovery/recommendation order,
terminal outcome, and retain existing sanitized evaluation principles, with workflow/model, model/tool request/
dispatch/rejection counts, actual provider requests, returned outcome and exact tool/argument checks,
grounding/provenance/recommendation checks, security violations, operational writes/attempts, per-case
and whole-run elapsed durations, actual token fields, and versioned-price estimates only when supplied
through the existing cost interface. Executed-case metrics use the existing aggregate function;
planned-task completion includes only scenarios in the selected plan, with unexecuted work incomplete.
Discovery reports have exactly one planned scenario and zero or one executed scenario. The other two
mocked-suite scenarios never appear as failures or skipped work in a discovery report. Scoring/cleanup exceptions fail
the overall gates, keep observed request counts, and distinguish an unscored attempt from a scenario
that never ran; their security audit is marked incomplete rather than asserting a clean audit.
Blocked runs record zero executions and their sanitized reason. Missing usage/pricing
stays unknown rather than zero. Reports contain no snapshots, questions, raw provider outputs,
exceptions, encrypted reasoning, keys, headers, connection strings, or confidential row content.

Dry-run prints only its plan. Future execution writes JSON/Markdown beneath ignored
`evaluation-results/live-smoke/` by default. CLI exit 0 means dry-run or all execution gates passed;
1 means blocked/failed execution, and 2 means invalid options/report-write failure. Option errors do
not echo user values. The 26-scenario offline evaluator remains independent and retains its contracts.
This preparation establishes no live assessment results, language understanding, real provider
latency/cost, zero-hallucination claim, production reliability, or natural-language routing.
The [assessment runbook](CONTROLLED_ASSESSMENT_RUNBOOK.md) distinguishes this unexecuted preparation
from PR #11's completed operator-reported discovery case study and future approval requirements.
Its opening no-live-assessment statement is historical to Sprint 4E-2D preparation; the comparative
case study records the subsequent operator-reported assessment FAIL and PASS.

## Sanitized failure diagnostics (Sprint 4E-2E)

`answer_diagnostics.py` defines six fixed internal rejection labels, documented in the
[engineering guide taxonomy](ENGINEERING_GUIDE.md#sanitized-failure-diagnostics-sprint-4e-2e). Explicit `_render`
selection/layout/block checks raise a typed rejection; response construction and private-ledger
provenance have a separate contract label. Unexpected exceptions inside answer rendering fail closed
with an internal-validation label. Existing general validation failures retain their public
`invalid_answer` result and receive the same internal fallback. Exception contents are never mapped,
logged or serialized. The enum lives only in trusted request-local `RuntimeTrace`; `AgentResponse`,
the model-facing draft schema and adapter inputs remain unchanged. Report projection accepts only
enum instances and emits their fixed values or null, including observed rejections on unscored
attempts. Adapter protocol failures still use the existing public classification and no runtime label.
The diagnostic describes the first failed boundary, not every possible defect or a root cause.

Request accounting separates a reached ceiling from a prevented request. The atomic shared budget
records early adapter denial as well as failed reservation immediately before the SDK call, without
incrementing request counts. Merely using the final permitted request sets only the ceiling flag.
Runner precedence is unchanged for security and incomplete audits: security violations stop first;
scoring/cleanup exceptions fail execution and mark the audit incomplete. Otherwise an actual
budget-prevented continuation yields `global_request_budget_exhausted`, and a completed unsuccessful
scenario yields `scenario_gate_failed`, even at 2/2 requests. Success at 2/2 remains a success.
A mocked-suite ceiling between scenarios keeps the existing stop reason and unexecuted entries,
without claiming an SDK request was attempted/prevented. JSON and Markdown expose both budget flags.

Official SDK tests use the existing verified MockTransport seam and private synthetic SQLite.
They exercise all labels, actual supplied-reference order, optional metrics, exact-budget completion,
early/racing budget denial, unchanged public failures, audit/cleanup precedence and sanitization.
No prompts, reference ordering, scorer expectations, grounding checks, limits or consent gates change.
No live call is made. The operator-reported first failed assessment is not retrospectively classified;
its raw candidate is unavailable and `evaluation-results/live-assessment-first/` is not modified.

## Offline server-owned final composition prototype (Sprint 4F-2A)

`run_agent(..., composition_strategy=CompositionStrategy.SERVER_OWNED)` is a trusted
Python-only opt-in. The default remains `MODEL_SELECTED`. The argument requires the enum
itself; strings, question content, tool arguments, provider responses and environment values
cannot select a strategy. There is no new HTTP/CLI option or public response field. The
controlled live runner still invokes the legacy default, with unchanged consent and budgets.
This sprint authorizes offline implementation and mocked verification only, not live use.

The new path retains model-originated tool proposals and the existing dispatcher. After
authorized discovery completes, or after the selected/resolved queue's assessment completes,
`answer_composition.compose_answer` selects from the private `EvidenceLedger`. Discovery
uses all canonical queue references in order, including the valid empty result. Assessment
uses the full assessment and every recommendation reference in canonical order, codes from
the captured snapshot, and the existing summary/recommendations-or-no-rules block labels.
Optional metric references are omitted; their values remain in the full assessment. No
facts, recommendation rules, SQL, source snapshots or explanation prose are generated again.

Named assessment still performs stripped, Unicode-casefolded exact matching after discovery.
A unique match continues to the authorized assessment tool; missing and ambiguous matches
retain existing inability outcomes. Discovery alone cannot complete a named assessment.
The helper composes evidence-backed discovery/assessment only. For trusted `unsupported`
workflows, the runtime returns the existing canonical `unsupported_capability` inability
after precondition validation, without opening an adapter or dispatching tools. Model refusals
retain their existing outcome. Model-authored discovery/assessment drafts remain rejected,
including drafts received after named discovery but before assessment. There is no fallback
from a rejected model draft, retry, repair or alternative provider.

The composed selection passes through the unchanged `_render`, `AgentResponse` contract,
private-ledger equality checks and atomic response-size check. Deadlines, tool/model budgets,
call/tool reuse restrictions, scope, read-only transactions, safety flags, limitations and
sanitized errors remain enforced. Rendering/composition failures fail closed through the
existing rejection taxonomy. The adapter's run scope closes even though its final model
request is omitted. Successful discovery/selected/named paths require respectively 1/1/2
provider requests in SDK MockTransport tests, versus the legacy 2/2/3; these counts do not
measure live reliability, latency or cost and do not diagnose or fix historical failures.

`RuntimeTrace` records the strategy and whether a model draft was submitted to the legacy
renderer. Evaluation results add `composition_strategy` (`model_selected` or `server_owned`)
and `final_model_selection` (`exercised` or `not_exercised`). These are descriptive metadata,
not quality gates; `exercised` does not mean valid. Server composition reports final model
selection as NOT EXERCISED, including in the offline Markdown projection when such results
are present. Existing status, grounding/recommendation checks and diagnostic meanings remain
unchanged. Those checks evaluate the returned response, not unrequested model behavior.
Missing token usage and cost remain unknown. No transcripts or operational values are added.

The original 26-scenario dataset, its CLI, and live runner remain legacy. The trusted
`evaluate_scenario` seam permits explicit server composition for separately identified
offline tests. It rejects attempts to run the original fabricated/incomplete/reordered-final
draft or post-assessment duplicate-call scenarios with that strategy: their final-turn attacks
would never be consumed. New tests in `test_server_composition.py` and
`test_server_composition_transport.py` separately cover canonical parity, independent existing
recommendation/tool expectations, precompletion attacks, validator/provenance tampering,
deadlines/size/budgets, request counts and cleanup. Existing legacy tests remain unchanged.
No historical reports or case studies are rewritten.

## Deterministic cross-queue triage foundation (Sprint 5A-1)

`queue_triage.triage_queues(engine, access, evaluated_at=..., policy=...)` is a trusted
Python-only backend operation. The Engine, aware evaluation time, immutable `RiskPolicy`,
and `AccessContext` must be supplied explicitly. There is no new agent tool, workflow,
prompt, provider capability, CLI command, HTTP endpoint, public response version, or
recommendation dispatch. Tool grants in `AccessContext` are unused by this backend operation;
its queue grants and optional selected queue define its scope. The separate Sprint 5A-2
internal tool and evidence boundary are described below.

### Scope and complete internal result

Empty queue grants and forbidden selections fail before connection acquisition. A selected
queue narrows the effective scope to that singleton, even if the broader grant exceeds 32.
Otherwise all granted IDs form the effective scope. More than 32 effective IDs fail before
database access, without truncation or sampling. Every business query has queue predicates.
Missing unselected authorized IDs are retained separately as unavailable. A missing selected
queue returns the same sanitized `queue unavailable` error as a forbidden selection.

`triage_schemas.py` defines strict, extra-forbidden, deeply immutable internal values. A
`QueueTriageResult` contains UTC evaluation time, `queue-triage-v1`, the common effective risk
policy/version, scope mode/IDs, unavailable IDs, available/unavailable counts, ordered complete
canonical assessments, positions, operational tie markers, detail eligibility, eligible count,
detail target, and outcome. Collections are tuples, including assessment signals. Its outcomes
are `no_available_queues`, `no_triggered_rules`, and `attention_required`. Eligibility means at
least one triggered risk signal; the target is the first eligible ranked queue, or null.

Validation rejects coerced/negative counts, invalid queue/SLA values, duplicate IDs, invalid
scope partitions, incorrect positions/order/ties/targets, mismatched time/policy/window data,
and omitted, duplicated, contradictory, or altered canonical signals. Unassigned count cannot
exceed active count. Disjoint breached, at-risk, and future-created counts together cannot
exceed active count; overlapping signal counts are never added. Future-created active tickets
retain the existing backlog/SLA semantics and emit the bounded warning
`future_created_active_tickets`. No configured signal is not a guarantee of operational health.

### Proposed ranking policy

`triage_policy.py` supplies pure lexicographic priority. Let S be severity ordinal
(`none=0`, `low=1`, `medium=2`, `high=3`), B breached tickets, R at-risk tickets, N active
tickets when `NO_AGENTS_ONLINE` triggered (otherwise zero), U unassigned tickets when
`UNASSIGNED_BACKLOG` triggered (otherwise zero), and A active tickets. Sort ascending by:

```text
(-S, -B, -R, -N, -U, -A, queue_id)
```

This is a proposed operational priority policy, not an empirically validated business-impact
ranking. Factors are compared separately, with no weighted score, unique-affected-ticket
estimate, or sum of overlapping signals. All members sharing the six operational factors are
marked tied; lower queue ID supplies only stable technical ordering. Absolute counts favor
larger queues. SLA concern order precedes recorded online-agent absence and assignment backlog;
these choices are versioned policy decisions, not predictions of urgency or capacity.

### Collection and snapshot guarantees

`triage_metrics.py` performs a scoped queue/SLA SELECT, computes each queue's bound UTC deadline
and warning cutoffs with the existing integer-microsecond policy arithmetic, then performs one
aggregate SELECT. Tickets and online agents are grouped independently before outer joins;
empty queues get zero counts without multiplying tickets by agents. Only scalar columns and
aggregates are selected, never ticket/agent objects, subjects, external IDs, or names.
`evaluate_risk` is reused for each queue, and contract validation verifies its canonical output.
The single-queue collector is not called.

Business statement counts asserted on both database paths are two at 1, 8, and 32 existing
queues, one when no scoped queue exists, and zero for rejected grants/selections/oversized
scopes. Transaction setup statements are excluded from these counts.

The explicit `read_only_session(..., snapshot=True)` mode uses PostgreSQL REPEATABLE READ,
`SET TRANSACTION READ ONLY`, and the existing bounded statement timeout. SQLite enables
`query_only`, issues BEGIN if the driver has not started a transaction, and verifies the real
driver `in_transaction` state before business reads. SQLAlchemy's transaction object alone is
not treated as proof of a SQLite read transaction. Existing callers retain Read Committed and
their existing SQLite setup by default. The SELECT-only guard, disabled autoflush, blocked
flush/commit, rollback, PRAGMA restoration, and connection invalidation safeguards remain.
The session and transaction close immediately after scalar collection, before pure risk
evaluation/ranking or returning a result, including failure paths.

`test_triage_snapshot.py` interleaves an independent committed writer between metadata and
aggregate reads. PostgreSQL and file-backed SQLite WAL tests verify that SLA, ticket, and agent
facts remain from the first snapshot; a subsequent operation observes all committed changes.
Native DBAPI write rejection is checked in addition to Python guards. Fixture writes occur
outside triage and are confined to owned synthetic test rows/databases.

The snapshot reflects data visible at the database read, not a historical reconstruction at
the supplied evaluation time. Existing age-based SLA and recorded-presence limitations apply.
There is no whole-operation hard cancellation or SQLite statement timeout. No ranking consumes
model-generated data, and no model/provider behavior, performance, or cost is established.
Models, migrations, existing risk/recommendation rules, tools/runtime, provider/live runner,
public contracts, original 26 scenarios, composition, and historical evidence remain unchanged.

Validation on 2026-11-19: the 98 new cases yielded 96 passes and two PostgreSQL-only skips in
the focused SQLite run. The complete SQLite and isolated PostgreSQL 16.15 suites each yielded
1,220 passes and four dialect-specific skips. PostgreSQL was exercised with `TEST_DATABASE_URL`
against fresh migrated temporary infrastructure, with zero business rows afterward; all owned
containers and tmpfs storage were removed. The original 26-scenario evaluator passed 26/26 with
zero provider requests or operational write attempts. Ruff and whitespace checks passed.
The suites retain the existing Starlette/httpx deprecation warning.

## Cross-queue triage tool and evidence contracts (Sprint 5A-2)

This offline-only preparation adds an internal tool and independently validated v2 evidence.
Sprint 5A-2 exposed the tool to trusted backend code. The separate agent workflow arrived in
Sprint 5B-1, described below.

### Trusted tool boundary

`tools.execute_tool("get_queue_triage", {}, access, engine=engine,
evaluation_context=EvaluationContext(utc_time, risk_policy))` accepts exactly an empty JSON
object, either as a dictionary or JSON string. Extra fields, filters, queue IDs, authorization,
weights, policy/time/connection overrides, duplicate JSON keys, invalid types and oversized
arguments are rejected. The explicit SQLAlchemy `Engine`, validated `AccessContext`, exact
`get_queue_triage` grant, UTC timestamp and immutable `RiskPolicy` come from trusted local code.
No ambient engine, clock, policy, credentials or provider settings are consulted on this path.
Authorization, selected-queue narrowing and the 32-effective-queue limit precede connections.

The boundary calls the existing `triage_queues` engine without new SQL or ranking/risk rules.
It retains native read-only snapshot enforcement and closes all business sessions/transactions
before result serialization or evidence construction. The full `QueueTriageResult` is strictly
revalidated, then checked against the trusted effective scope, time and policy. Its complete,
detached JSON uses sorted keys, compact separators and UTF-8. `max_result_bytes` is checked
atomically against that encoding; failure yields a fixed sanitized error without partial
results, truncation, SQL, names, private values or exception text. Expected engine/database
failures map to fixed `ToolError` messages.

`ToolName` remains the two-name v1 source/provider type. `InternalToolName` permits the triage
grant in trusted access contexts. `SUPPORTED_TOOLS`, provider argument mappings, permitted
runtime transitions and `offline-agent-v1` schemas retain their original two tools. Merely
receiving a triage grant cannot let a legacy model dispatch it.

### Separate immutable v2 evidence

[`triage_agent_schemas.py`](../src/ai_operations_agent/triage_agent_schemas.py) and
[`triage_evidence.py`](../src/ai_operations_agent/triage_evidence.py) define strict,
extra-forbidden `triage-evidence-v2` sources and `offline-agent-v2` responses. Capture converts
a strictly validated triage tool snapshot losslessly into `{summary, queues}`: `summary`
contains every `QueueTriageResult` field except `rankings`, and `queues` contains those complete
ranked rows. These real JSON locations give the canonical reference order:

1. `triage_summary` at `/summary`, with `queue_id: null` (scope-level evidence).
2. Exactly one `triage_queue` at `/queues/0`, `/queues/1`, etc., in canonical ranking order,
   each with the corresponding positive queue ID.
3. If linked detail exists, `assessment` at `/assessment`, then every `recommendation` at
   `/recommendations/0`, etc., in canonical catalog order, all with the fixed target queue ID.

Summary evidence remains required when no ranked queues are available. Reconstructing the
strict `QueueTriageResult` independently validates partitions, counts, positions, ties,
assessments, signals, common UTC time/policy, eligibility, first eligible target and outcome.
No missing operational values are inferred. Capture additionally requires exact equality with
trusted authorization, evaluation time and policy. Source snapshots have immutable nested
values and tuples; the private ledger retains detached serialized captures. Independent
response validation proves canonical self-consistency; `TriageEvidenceLedger.validate` also
requires equality with the private captures to prove provenance. Self-consistency alone cannot
establish that a snapshot was actually captured from an authorized dispatch.

The v2 selection path allows 38 references: summary + 32 rows + one linked assessment + four
recommendations. The v1 draft limit remains 32. V2 permits at most two sources, 131,072 UTF-8
bytes per complete source, and 524,288 bytes per complete response, with bounded explanations.
Capture also respects the trusted tool result limit. Wrong versions/source kinds, missing,
duplicate, reordered, cross-run, unauthorized or forged evidence fail closed; invalid sources
are never silently dropped, normalized into validity or replaced. V1 and v2 validators reject
sources and responses passed through the wrong contract.

### Optional linked detail and response rendering

A future `get_queue_recommendations` snapshot may be captured only with a separate trusted
recommendation grant, in the same run, after its triage parent. The explicit parent source ID
must match. Its queue must equal the server-fixed **first eligible** triage target; another
authorized queue is invalid. Its complete canonical assessment must equal the triage row
exactly, including identity, metrics, signals, time and policy. All canonical recommendations,
including text, evidence, membership and order, are required. A second detail source is
rejected. Validation uses detached snapshots and the pure existing recommendation catalog;
it never rereads the database, reassesses, retries, repairs or dispatches another tool.

The pure trusted test builder renders fixed, evidence-checked explanation blocks for the
scope summary, every ranked queue, optional recommendations, empty scope and no triggered
rules. It preserves the v1 statuses and strict read-only/advisory/human-review flags. Failure
and inability responses carry only fixed sanitized text: no snapshots, evidence, partial
operational conclusions or arbitrary model-authored claims. Canonical JSON comparison keeps
booleans, integers and floating-point evidence distinct.

Sprint 5A-2 verified these contracts offline. The existing snapshot and risk limitations apply.

## Offline multi-step cross-queue triage runtime (Sprint 5B-1)

Trusted Python callers invoke `run_triage_agent(request, access, *, engine, evaluation_context,
limits=None, trace=None)`. The strict, frozen request requires `schema_version="offline-agent-v2"`,
`workflow="cross_queue_triage"`, a Boolean `include_recommendations`, and a nonempty question
of at most 4,096 characters. The complete request must also fit its UTF-8 budget. Preflight
revalidates request, limits and permissions, checks the explicit engine and requires a UTC
evaluation time and validated risk policy. A selected authorized queue narrows the effective
scope to one before the 32-ID cap applies. [Runtime](../src/ai_operations_agent/triage_agent_runtime.py)
and [request/response contracts](../src/ai_operations_agent/triage_agent_schemas.py).

| State | Permitted proposal or operation | Successor |
|---|---|---|
| Preflight | Validate trusted inputs, nonempty scope and triage grant | Initial proposal |
| Initial proposal | One fresh `get_queue_triage({})` | Database snapshot dispatch |
| Snapshot dispatch | Existing authorized read-only tool in one owned transaction | Parent capture |
| Parent capture | Capture complete result into the current private ledger | Compose if detail is off or target is null. Otherwise require the detail grant and remaining model/tool budgets |
| Detail proposal | One fresh `get_queue_recommendations` with exactly the server-fixed positive integer `queue_id` | Snapshot-derived dispatch |
| Snapshot-derived dispatch | Consume the current parent's captured assessment once | Linked capture |
| Linked capture | Validate complete detail and its explicit parent link | Compose |
| Compose | Build canonical blocks and evidence from the private ledger | Check completeness, public contract and private provenance |
| Release | Enforce final byte and time budgets, including adapter cleanup | Answered |

Each execution creates a fresh offline sequencer. Its detached control record contains the stage
and, on the second proposal, the numeric ID of the first eligible ranked queue. Question text,
queue names, raw snapshots and permissions never enter the adapter. A proposal must match the
current tool, argument contract, grant and target. A malformed, batched, repeated, reordered or
refused turn terminates the run. The application always owns composition. The trusted entry
point exposes no adapter, strategy, transport or network callback.

The continuation pins the run ID, parent source ID and serialized parent, effective scope,
target, deadline and single-use state. It resolves the parent again from the private ledger and
uses the captured metrics, warning window, policy and complete risk evaluation with the existing
recommendation catalog. The detached result passes the canonical envelope checks and result
budget before linked capture. Changes committed after the first transaction closes cannot
alter the recommendations. The standalone recommendation tool retains its fresh-read semantics.

A successful detail workflow makes two model attempts, accepts two proposals and dispatches
two logical tools. Triage-only and no-target workflows take one of each. Every successful path
uses one database snapshot, normally containing two business SELECTs (one when no queues
exist). Detail and composition use zero SQL, sessions and checkouts. There is no final model
turn. The [request-local trace](../src/ai_operations_agent/triage_agent_telemetry.py) records
fixed stage, tool, reason and outcome labels. The dispatch and completion events distinguish an
attempted snapshot read from a completed one. It carries no argument values, operational data
or provider usage.

The candidate returned by the composer passes three release gates. The workflow requires
exactly the pinned parent, plus its linked detail whenever requested and eligible. The public
validator verifies the v2 contract and canonical evidence. The private ledger independently
checks the candidate against the captured sources for this run. A valid parent-only answer
cannot complete a required-detail workflow. A nonempty unselected grant with no available
rows, or a snapshot with no triggered rules, can complete without the detail grant.

Every failure discards operational conclusions and returns the canonical v2 inability block.
Missing grants, invalid scope and wrong targets produce `access_denied`. Invalid requests,
proposals, evidence and rendering produce `invalid_evidence`. Unavailable operations, refusal,
expired deadlines and exhausted operation budgets produce `tool_unavailable`. Oversize
payloads produce `size_limit`. All four outcomes have empty sources, evidence and uncertainty.

Default UTF-8 limits are 4,096 bytes per request and argument object, 8,192 per turn, 196,608
per conversation, and 65,536 per logical result. Capture also limits raw evidence and each
wrapped source to 131,072 bytes. The complete response must fit the smaller of the runtime
limit (default 196,608) and the v2 hard limit (524,288). Two sources and 38 references are the
v2 maxima. Overflow rejects the entire result. The absolute monotonic deadline brackets each
model, dispatch, capture, composition and validation operation. The PostgreSQL statement
timeout is capped by the remaining time. Synchronous database waits, SQLite statements and
Python work can finish after expiry: the runtime rejects the late result once it regains
control. There is no hard cancellation.

The [integration cohort](../tests/test_triage_agent_runtime.py) exercises a deterministic
local script using synthetic data. It measures neither live-model performance nor billing.
The independent versioned v2 evaluation suite is deferred to Sprint 5C.

## OpsPilot static replay (Sprint 6B-1)

Sprint 6B-1 introduced two independent recordings of the **Combined incident** scenario.
Each Python execution owns a private in-memory SQLite engine and resolves the queue
grants from inserted synthetic rows. The fixture fixes business time at
`2026-10-31T16:00:00Z`. The exporter supplies the request, authorization, evaluation
context, limits and request-local trace to `run_triage_agent`. The first workflow asks
for triage only. The second requests recommendations for the runtime-selected target.
The scripted adapter, ranking, recommendation catalog and private provenance check
are the existing offline workflow. Each fixture is disposed after capture.

The `opspilot-run-v1` envelope preserves the released `offline-agent-v2` response.
Dashboard totals sum the five corresponding metrics over available rows of its parent
triage snapshot. This keeps the displayed queue order, target, evidence and totals
tied to the same authorized read. Empty or failed responses expose no totals.
Recommendations and JSON pointers are retained in their returned order. A pointer is
relative to its source snapshot. The detail source's parent ID identifies the original
triage capture. Browser inspection reads released evidence. The private ledger check
takes place inside Python before release.

The trace contains the runtime's allowlisted events in emission order. Counters marked
`runtime_trace` count event entries. Snapshot dispatch and snapshot completion have
distinct events, and snapshot-derived detail is a separate logical dispatch.
Physical SQL and checkout counts require independent database instrumentation. The
[workflow evaluation](OFFLINE_TRIAGE_WORKFLOW_CASE_STUDY.md) reports those measurements
for its own scenarios. The recordings establish neither provider latency, usage, cost
nor production reliability. Recorded online presence describes status at the fixed
evaluation time and cannot establish staffing capacity.

The static `opspilot-catalog-v1` manifest identifies each scenario/workflow pair and
supplies a relative asset path and SHA-256 of the recorded bytes. Source revision and
working-tree state describe the implementation used during capture. The dataset digest
identifies the fixed fixture input. In the original Sprint 6B-1 exporter, fresh run and source IDs changed between exports. The asset digest checks consistency
with the trusted catalog. Someone who replaces both files can supply matching hashes.

The frontend builds locally using TypeScript declarations derived from Python JSON Schema.
The asset loader separately verifies bounded runtime input, versions, selected identities,
permitted local paths and SHA-256. Changing the workflow clears the current result and
its evidence selection. Superseded requests cannot restore an old result. The preview
serves only compiled assets and curated recordings over loopback. No FastAPI application,
execution endpoint, development database, provider, or natural-language routing is involved.

### Scenario expansion (Sprint 6B-2)

The exporter executes the eleven scenario/workflow pairs in the [scenario matrix](ENGINEERING_GUIDE.md#opspilot-static-replay).
Each execution seeds its own database from the ticket ages, assignments, queue SLA
and agent presence in the [OpsPilot fixture](../src/ai_operations_agent/evaluation_data/opspilot_v1.json).
The SHA-256 in each catalog and recording covers the bytes of that file, including
the scenario grants. The Sprint 5C evaluation keeps its independently frozen inputs.

The fixture distinguishes seeded queues from granted queues. The exporter resolves
granted names to inserted IDs before calling the runtime. Restricted scope seeds a
third queue with more severe signals than either authorized queue. Its identity,
workload and signals are absent from the released rankings, totals, target, detail
and evidence. The scope label lists only the granted names.

For Required detail denied the request asks for recommendations and the tool grant
permits only triage. The runtime completes one snapshot, captures its parent and
encounters the missing grant before a second adapter turn or detail dispatch. Only the
canonical inability response and sanitized trace are exported. The dashboard is null.
Normal operations also takes one snapshot when detail is requested. Its released
answer records that no rules triggered and the detail target is null.

`scenarios.json` is an ordered array of six `opspilot-catalog-v1` objects. Each
entry retains its own workflow list and content-addressed run paths. The original
`catalog.json` path still contains the Combined incident catalog. The build and
browser check the approved roster and the selected recording's identity, provenance
and v2 release. The build packages only the eleven listed runs. The exporter stages
the full set before publishing manifests and retains previous assets for readers
using an earlier manifest.

For synthetic capture only, a context-local UUID namespace derives from the wire
version, fixture digest, evaluation time, source commit, dirty flag, scenario and
workflow. The runtime assigns its run and source IDs before evidence capture and
private validation. Identical inputs, implementation and provenance produce identical
recording bytes and hashes. Other callers retain fresh random IDs. Replay identifiers
are repeatable labels. Authorization comes from the trusted grants and private ledger.
The dirty flag records the presence of local edits and does not identify their contents.

Changing a scenario or workflow clears the displayed release, evidence selection and
trace, and invalidates any pending load. An unavailable workflow is disabled. A
recorded denial displays its sanitized outcome and trace. A missing or invalid asset
displays a load error with all previous operational content cleared.

## OpsPilot Evaluation Lab (Sprint 6C)

The Lab reads two independent cohorts. The original triage evaluator owns the 32 cross-queue cases,
and the original agent evaluator owns the 26 legacy cases. Their frozen datasets, scorers, observations
and terminal statuses determine the results. The six-scenario workspace retains its eleven recorded
executions. The Lab can open directly even if the replay catalog is unavailable.

### Capture and public contract

The capture command runs each evaluator in its own isolated interpreter, with a temporary working directory
and a process environment limited to local Git configuration. The audit hook rejects network access,
credential files, provider setup and SQLite connections outside memory. A local Git revision/status check
brackets each run. The capture receipt binds the evaluated Git state to the SHA-256 of the original report
bytes. The legacy report supplies its own Git fields, which must agree with that receipt. The original triage
report omits Git metadata, so its displayed provenance identifies evaluation-time capture as the source.
Raw files use content-addressed names and the complete receipt is published last.

The Python-owned `opspilot-evaluation-v1` projection exposes the cohort, dataset and fixture versions,
dataset and original report digests, evaluated and packaging revisions and dirty states, case outcomes,
category gates, metric fractions, operations with measurement sources, limitations and case-study references.
The projector verifies the complete roster and matches public expectations by ID against the pinned manifest.
A legacy `unsupported`, `needs_clarification` or `insufficient_information` outcome retains that status.
A failed gate stays in its category and metric populations. A missing observed status on an interrupted
triage evaluation remains null.

The verifier rebuilds triage aggregates with the evaluator’s aggregation function and checks the reported
case metrics, observation sums, proposal denominators and security counts. Legacy rates are recomputed
using the original event-aware aggregation function. A terminal answer alone cannot establish a passing gate.
The public package omits raw events, private captures, arguments, fixture records and exception text.
A rate with zero eligible items carries a null numerator and displays as N/A.

### Measurement boundaries

Triage proposal quality counts the legal stage’s tool name and arguments per expected or observed proposal.
A deliberate invalid proposal can fail those checks while its rejection satisfies the case’s gate.
Accepted/dispatched sequence and argument checks use one denominator slot per case. The legacy proposal
rates instead count eligible cases with a request and require every requested name or argument to match.
Legacy grounding uses answered cases and cases with a completed tool.

Triage operation totals are available over all cases and over observed answered paths. Evaluator probes
count adapter entries, proposals, acceptances, rejections, dispatch attempts, returned snapshots and
snapshot-derived detail. SQLAlchemy events count pool checkouts and attempted/completed business SELECTs.
The SQLite driver independently counts physical SELECTs and statements after the triage tool returned.
The driver change counter includes rolled-back row writes. Before/after snapshots separately compare
business rows. Setup, seeding and snapshot-comparison reads are outside the runtime measurement window.
Legacy execution observations retain the legacy SQL guard, before/after table comparison and dispatch
telemetry definitions. Its report supplies no independent physical SELECT or checkout counts.
Replay trace counts measure logical events recorded by that run.

### Static build and verification

The schema export generates TypeScript declarations, standalone Ajv validators and the public expected
rosters. Before a production build, Python revalidates the source reports, stages both projections
and publishes their index last. Vite verifies each selected projection and embeds its content digest in
the compiled application. The browser fetches only the selected same-origin file, limits it to 128 KiB,
checks SHA-256, schema, cohort, roster and aggregate consistency, then releases the result. The projection
digest covers its serialized bytes, including the original report digest. Integrity depends on trusting
the local capture and application build. A Git dirty flag records the presence of edits without identifying
their contents.

Each destination keeps its selections. Changing cohort removes the previous results immediately and
cancels the previous load. A failed asset load shows a retry control. A verified failed case shows its
observed outcome and failed gate in the explorer. The existing loopback preview serves the allowlisted
distribution. Browser QA uses a separate loopback test port so a running review preview can stay open.

Identical report bytes, packaging implementation and provenance produce identical projection bytes and
filenames. Repeating legacy *execution* can change per-case elapsed times and their aggregate. A different Git state also changes report metadata. The original report digest records those differences. Case-study links point to the
evaluated repository revision. Historical live experiments and the paired composition comparison do not
contribute cases or counts to either cohort.

## Future work (not implemented)

- SLA policy calendars, per-ticket effective due timestamps, reassignment audit history.
- Immutable event log for agent decisions and the actual changes they trigger.
- Authentication, roles, human approval, and a least-privilege database role.
- Approved live provider invocation, intent routing, and hard cancellation (separate approval).
- Metrics snapshots / event ingestion from a real external support tool.
- Observability, retries/idempotency, deployment and threat modeling.
- Real-model routing/quality evaluations based on deterministic operational facts.
