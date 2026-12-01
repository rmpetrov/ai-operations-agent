# Portfolio release preparation

## Proposed GitHub metadata

**Repository description**

A read-only AI agent for support operations with scoped queue triage, evidence-linked recommendations, and reproducible offline evaluation.

**Topics**

`ai-agents` · `agent-evaluation` · `tool-calling` · `support-operations` · `software-testing` · `python` · `fastapi` · `postgresql` · `react` · `playwright`

**Social preview concept**

Use the OpsPilot title beside a crop of the actual Combined incident ranking and priority queue. Keep “Recorded replay” visible and use a short caption, “Support queue triage with inspectable evidence.” The two ranked queues and the label distinguish the demonstration at thumbnail size. [Source screen](assets/screenshots/combined-incident.png)

At baseline, GitHub listed the public repository as `rmpetrov/ai-operations-agent`, with `main` as the default branch, an empty description, no topics, no detected license and the default social preview. The metadata above is a proposal. [Draft release description](releases/v1.0.0-draft.md)

## Proposed Sprint 6D-2 walkthrough

| Time | Screen and action | Point to make |
| --- | --- | --- |
| 0:00–0:35 | Open Combined incident with recommendations. Read the scoped totals and the first ranked queue. | One overdue ticket helps explain why Incident Response needs review. The snapshot time and authorized scope are visible. |
| 0:35–1:10 | Select **View evidence** beside the overdue-ticket action. Inspect the JSON, then select **View parent source**. | Follow the action to its triggering count, queue association and parent snapshot. |
| 1:10–1:35 | Expand **Inspect recorded events**. | Two logical dispatches completed from one snapshot. The trace shows execution stages. Database measurements come from the independent evaluator. |
| 1:35–2:05 | Open Required detail denied. | One snapshot completed. A missing grant prevented detail dispatch and withheld the entire answer. |
| 2:05–3:00 | Open the triage Lab, select `wrong-unauthorized-target`, then open **Execution and security observations**. Compare all cases with answered paths. | Explain why a denial earns a gate pass, how deliberately invalid proposals are scored, and why 48 physical SELECTs and 25 have different denominators. |
| 3:00–3:30 | Switch to legacy, inspect `fabricated-evidence`, then open **Methodology and provenance**. | Show the independent roster and original report digest. Close on the limits of scripted, synthetic evaluation. |

The walkthrough is an outline for a future recording. The existing gallery supplies the six reference views. [Gallery and capture provenance](SCREENSHOTS.md)

## Evidence for review

- The main-branch CI run at the Sprint 6C revision records the dialect-specific backend runs, Alembic migration, frontend contract checks, Vitest and Playwright. [Hosted CI run](https://github.com/rmpetrov/ai-operations-agent/actions/runs/46492357176) · [Workflow definition](../.github/workflows/ci.yml)
- The clean-baseline reproduction used the minimal Python installation, locked frontend dependencies, eleven new recordings and fresh captures from both original evaluators. The production build checked schemas, types, digests and identities. Playwright exercised all scenario/workflow selections at desktop and tablet widths. [Quick start](../README.md#run-the-offline-demo) · [Browser checks](../frontend/e2e)
- The detailed engineering guide retains the operational API setup, contracts, examples, milestone history, database safety procedure and learning plan from the previous root README. [Engineering guide](ENGINEERING_GUIDE.md)
