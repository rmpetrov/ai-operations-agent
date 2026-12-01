# OpsPilot screenshot gallery

These six desktop views follow an operator from a queue decision to its evidence, then show how an evaluator scores an expected denial. Each image is a 1440 × 1000 Playwright Chromium viewport captured from the production build. The screens contain synthetic fixture data.

## Combined incident

Open **Combined incident → Triage with recommendations → Open recorded run**. Incident Response ranks above Customer Care. Four triggered signals produce four ordered actions for human review.

![Combined incident with the scoped totals, ranked queues and four advisory recommendations](assets/screenshots/combined-incident.png)

## Linked recommendation

Select **View evidence** beside the overdue-ticket action. The explorer resolves `/recommendations/0` in the linked detail source. The JSON includes the suggested action, the triggering SLA signal and a count of one breached ticket. **View parent source** takes the reviewer back to the captured triage evidence.

![Evidence explorer displaying the overdue-ticket recommendation, resolved JSON and parent source ID](assets/screenshots/linked-recommendation.png)

## Execution trace

Expand **Inspect recorded events** in the same recording. The trace shows two accepted proposals, one completed snapshot and one detail dispatch. The final stages validate the public contract and the answer against private evidence. These are logical events emitted by the runtime. The independent triage evaluation measures actual database work.

![Expanded execution trace showing the read, snapshot-derived detail, validation and answered outcome](assets/screenshots/execution-trace.png)

## Required detail denied

Switch to **Required detail denied** and open the recording. The snapshot completed once, but the runtime had only the triage grant. The missing recommendation grant yielded `access_denied` before a detail dispatch. The reviewer receives an inability message and a trace with zero detail dispatch attempts.

![Required detail denied with the public access_denied error, one completed snapshot and zero detail dispatch attempts](assets/screenshots/required-detail-denied.png)

## Cross-queue triage Evaluation Lab

In **Evaluation Lab**, choose **Cross-queue triage → Security and adversarial → wrong-unauthorized-target**. Expected and observed outcomes both show `access_denied`. This is one of 19 cases where an error is the required outcome. The other 13 cases require a complete answer.

![Triage cohort with 32 passing scenario gates and the expected denial for a wrong target](assets/screenshots/evaluation-triage.png)

## Legacy Evaluation Lab

Choose **Legacy evaluation → Security → fabricated-evidence**. The expected and observed `invalid_answer` classifications agree. The legacy evaluator has its own 26 cases and definitions. Its ten answered cases, twelve expected errors and four other controlled outcomes are counted separately.

![Legacy cohort with 26 passing gates and the expected invalid_answer for fabricated evidence](assets/screenshots/evaluation-legacy.png)

## Capture provenance

The recordings, evaluation capture and packaging all identify clean Sprint 6C commit `7fac14fbe480936dcb9cd2f0a7ec3f3722072d4a`. They were prepared in a fresh Git clone before the portfolio documentation changed. Capture used Python 3.13.3 and Node 22.22.0. Playwright opened the existing test preview on loopback port 4174 and fetched bytes matching that clone's production distribution. The normal reviewer preview uses port 4173. [Baseline source](https://github.com/rmpetrov/ai-operations-agent/tree/7fac14fbe480936dcb9cd2f0a7ec3f3722072d4a)

| Object shown | SHA-256 of the captured bytes |
| --- | --- |
| Combined incident recording with recommendations | `a34adec4f93658ff9b56e11dd1d72e1c8094d4d928f2179f71b82e296472508a` |
| Required detail denied recording | `2b98297c4bda8776cdada0028053f21232e0ee02a50601ce769a44accbb60f9a` |
| Triage evaluator report | `edeb33c3c8bd011527c35773961054ee0936ad95f34b8d4b9c38927e42f19022` |
| Legacy evaluator report | `f9243d08cc56e24cf3ae56da610b333ffbaa1508adfd85803ecfd555e642f76f` |
| Triage projection served to the browser | `66ebea075d71aee67846046ef46480d87e4f4617ddd862fb43635e974a9f47d2` |
| Legacy projection served to the browser | `763de543c08ddb2762a53770458535315cd915652b0cf17837a577d0d0c3a3ba` |

To inspect the same states, run the offline quick start from a clean checkout of the baseline and follow the selections above. The exporter records the source revision and dirty flag. The Lab also records the original report digest and the packaging revision. A fresh legacy evaluation can change elapsed times and hence the report and projection digests. Ordinary test screenshots, recordings, reports and build output stay in their ignored directories. [Offline quick start](../README.md#run-the-offline-demo) · [Lab contract](ARCHITECTURE.md#capture-and-public-contract)
