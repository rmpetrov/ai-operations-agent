# OpsPilot recorded walkthrough

A support lead opens Combined incident, follows an overdue-ticket action to its source, then inspects a case where the runtime withheld the answer. The second half shows how the independent scorers evaluate both answers and denials. The browser reads a production build of the static replay workspace over loopback. [Narration](NARRATION.md) · [English captions](opspilot-demo.en.srt) · [Eight-slide outline and speaker notes](PRESENTATION.md)

## Screen actions

| Time in the review cut | Action | What to look for |
| --- | --- | --- |
| 0:00–0:35 | In **Combined incident**, leave **Triage with recommendations** selected. Choose **Open recorded run**. Move from **Queue overview** to **Ranked queues**, then **Recommendations**. | At 16:00 UTC on 31 October 2026, the two authorized queues have three active tickets, one breached, one at risk, two unassigned and one agent recorded online. Incident Response ranks first. Its four actions cover overdue work, upcoming deadlines, verification of recorded availability and unassigned work, in that order. |
| 0:35–1:10 | Choose **View evidence** on the overdue action. Read the resolved JSON, then select **View parent source**. Inspect the parent queue’s metrics. | The linked source resolves `/recommendations/0`. Its trigger is `SLA_BREACHED` and `sla_breached_tickets` is 1. The parent selection resolves `/queues/0` for Incident Response. |
| 1:10–1:35 | In **Execution trace**, open **Inspect recorded events** and scroll to the validation steps. | Two accepted proposals, one completed snapshot and one snapshot-derived detail dispatch. These logical events describe this run. The evaluator instruments SQL independently. |
| 1:35–2:05 | Return to **Scenario**, select **Required detail denied** and open the recording. Expand **Inspect recorded events**. | The missing recommendation grant produces `access_denied`. One snapshot completed and detail dispatch attempts stayed at zero. The response contains an inability explanation, empty sources and empty evidence. |
| 2:05–3:00 | Open **Evaluation Lab**. In **Cross-queue triage**, select **Security and adversarial** and `wrong-unauthorized-target`. Expand **Execution and security observations**. Find **Physical business SELECTs**, then switch **Measurement population** from **All cases (32)** to **Answered paths (13)**. | All 32 gates passed, including 13 complete answers and 19 expected errors. The selected case shows expected and observed `access_denied`. The SQLite driver counted 48 business SELECTs across all cases, including 25 across answered paths. After snapshot return through release, both statement and checkout counts were zero. Fixture setup and comparison reads fall outside the measurement window. |
| 3:00–3:30 | Switch to **Legacy evaluation**. Select **Security** and `fabricated-evidence`. Open **Methodology and provenance**, then read **Limitations**. | All 26 legacy gates passed. The selected case requires `invalid_answer` and receives it. Inspect the original report digest, source revision and packaging revision. A reviewer can trace the measurement back to the frozen cohort. |

The sequence follows the approved portfolio walkthrough. The original six reference screens remain available in the gallery. [Portfolio walkthrough](../PORTFOLIO_RELEASE.md#proposed-sprint-6d-2-walkthrough) · [Curated screenshots](../SCREENSHOTS.md)

## Capture provenance

| Item | Verified state |
| --- | --- |
| Git source | Main fast-forwarded to `3cc5e7976d7a57dfb061837cf967367bbfb83e6c`, the Sprint 6D-1 squash merge. The local branch is `docs/opspilot-demo-presentation`. The initial working tree and the separate capture checkout both had empty porcelain status. |
| Replay preparation | The standard exporter produced six scenarios and eleven recordings in the capture checkout. All eleven catalog-selected hashes matched the bytes in the production distribution. Every run reports the source above and `working_tree_dirty=false`. Ten answered. Required detail denied returned the single expected denial. |
| Evaluation preparation | The fresh capture ran both original evaluators on private synthetic in-memory SQLite. Both receipt hashes matched the original report bytes. The triage report gets its Git provenance from the capture bracketing execution. The legacy report supplies its own Git fields. Both projections recorded clean evaluated and packaging revisions at the source above. |
| Build and browser | Python 3.13.3, Node 22.22.0, npm 10.9.4, Vite 7.3.8, Playwright 1.65.1 and Chromium headless shell 159.0.8154.6. The production build passed contract checks and TypeScript compilation. The capture used the existing test preview on `127.0.0.1:4174` while the reviewer preview occupied port 4173. |
| Recorded interaction | Playwright verified the two selected recordings, the linked JSON, the two case outcomes and both SELECT counts in the rendered app. All eight browser requests were local GETs. Each response body matched its production file byte for byte. There were no page errors. |
| Media preparation | Playwright FFmpeg n7.0.1, build 1013, captured the 1440 × 720 browser viewport. Blender 5.1.0 scaled the complete viewport to 1920 × 960 and placed a 120-pixel caption band below it. The 25 fps edit begins 15 frames into the continuous capture. macOS AVFoundation decoded all 5,250 frames of the final MP4. A decoded midpoint from each of the 38 caption cues matched the SRT text rendered at its intended location. A frame after each of the 23 screen actions matched the corresponding browser checkpoint within encoding and scaling differences. |
| Presentation and preview | The local Artifact Tool bundle 26.1123.11515 produced native PowerPoint text and notes. All eight slides were rendered again after final polish. The closing slide links to the repository. Chromium rasterized the local architecture SVG. Pillow 13.0.0 cropped the original gallery screenshots and composed the PNG using the project colors and Arial font fallback. |

### Asset digests

| Captured object | SHA-256 |
| --- | --- |
| Combined incident with recommendations | `9db09d1d84f95f784c8e19a8f0522aaddf6ceb6ad428e348b4917c6296634431` |
| Required detail denied | `817b8a598718ab3b8d96e1c86105267f73d9b835155d933be14a6dc55cae69e1` |
| Original triage report | `edeb33c3c8bd011527c35773961054ee0936ad95f34b8d4b9c38927e42f19022` |
| Original legacy report | `3705d8ead6426d2ea2d8faa6b339c2a63fb3b92675ab324f8a06957cdaec2ed2` |
| Served triage projection | `7783068d4e4a2f22abe3e71fd4f2c43e36372a9fa343fc089db14b1b8d15a5f0` |
| Served legacy projection | `d87cffdc2d31adb88d4a9bdde6dda5430989974c3e522aa8447cce8331746641` |

The deck and social image use the existing gallery, captured at clean Sprint 6C revision `7fac14fbe480936dcb9cd2f0a7ec3f3722072d4a`. The social preview shows the actual adjacent ranking and priority panels from Combined incident, cropped at `(240, 426)–(1404, 639)` in the original 1440 × 1000 PNG. That source PNG hashes to `fb623be0a15674a183bdd7d6019f0c673d24e23422b02dcfde28f7d9fa0cb104`. The review video shows the fresh Sprint 6D-2A replay. [Gallery provenance](../SCREENSHOTS.md#capture-provenance)

## Claim checks

- **Test populations.** The 58 scenario gates combine two finite scripted cohorts. A passing gate can require an error, its exact classification and the corresponding execution and release behavior. Legacy also includes four other controlled outcomes. This evaluation supplies no estimate of live-model accuracy. [Measurement boundaries](../ARCHITECTURE.md#measurement-boundaries)
- **Database observations.** The replay trace counts runtime stages. Independent probes observe dispatches, SQLAlchemy observes statement attempts and pool checkouts, and the SQLite driver observes physical statements. The triage evaluator observed zero unauthorized dispatches and zero operational write attempts within its measurement windows. [Triage case study](../OFFLINE_TRIAGE_WORKFLOW_CASE_STUDY.md#where-the-work-occurred)
- **Regression results.** In hosted CI at `7fac14f`, the same backend suite passed 1,576 tests with four dialect-specific skips on each of SQLite and separately migrated PostgreSQL 16. The PostgreSQL job used `TEST_DATABASE_URL`. The archived CI logs also show 50 Vitest and 14 Playwright passes. The frontend suites passed again in the new capture checkout. The backend counts here come from hosted CI. [CI logs](https://github.com/rmpetrov/ai-operations-agent/actions/runs/46492357176) · [Workflow](../../.github/workflows/ci.yml)
- **Operational interpretation.** Recorded presence describes the fixture at one time. A lead must verify actual availability before any staffing decision. Absolute-count ranking can favor larger queues. The local FastAPI backend is unauthenticated. The browser reads static assets, and the integrity checks assume a trusted build and catalog. [Architecture](../ARCHITECTURE.md#static-build-and-verification) · [Limits](../../README.md#limits-and-trade-offs)
- **Live evidence.** Operator-reported live experiments used separate synthetic cases. Their results do not enter these gates. Production reliability, live inference quality and billed cost remain outside this capture. [Historical assessment study](../LIVE_ASSESSMENT_REPEATABILITY_STUDY.md)

## Reproducing the screens

Use a fresh local checkout of the source commit to preserve existing reports and the capture's clean provenance. Follow the repository quick start. The packaging step in the build consumes the capture receipt. Fresh legacy report digests can vary with evaluator timing. [Offline quick start](../../README.md#run-the-offline-demo) · [Capture contract](../ARCHITECTURE.md#capture-and-public-contract)

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -e .
.venv/bin/python -m ai_operations_agent.demo_replay
cd frontend
npm ci
npm run prepare:evaluations
npm run build
npm run preview
```

Open `http://127.0.0.1:4173` for the ordinary demo. For the capture port, use `npm run preview -- --test-preview` and open `http://127.0.0.1:4174`. The authoring run used the locked npm packages from the local cache. To record another take, follow the screen actions above with the caption timings. Keep the error explanation and trace together during the denial, and show the population selector before scrolling to each SQL count. Press Ctrl+C to stop your preview.

## Local review files

Paths in this table are relative to the repository root. The media and capture checkout live under the existing ignored `frontend/review/` directory. The caption file and the three Markdown documents are the portable source materials. A byte-identical copy of the SRT sits beside the MP4, PowerPoint and PNG for release handoff.

| Local file | Format | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| `frontend/review/6d-2a/opspilot-demo.mp4` | H.264 MP4, 1920 × 1080, 25 fps, 3:30.00, English open captions, zero audio tracks | 41,920,298 | `03707c1da4104e28088937251ae62ea6e2aef4ba7d1931a8673479150d3c931c` |
| `docs/demo/opspilot-demo.en.srt` | UTF-8 English SubRip, 38 cues spanning 0:00 to 3:30 | 3,951 | `126d8b44670b9c1832d26728be53f672dd1639a7ec717ed75e6a65fb388ccc44` |
| `frontend/review/6d-2a/opspilot-technical.pptx` | Editable 16:9 PowerPoint, 13⅓ × 7½ in, eight slides with notes | 286,193 | `54c4f8df7d1a8ebf097508fd7e5fdb9ffe856452589c8aeebaf3e505dec28abb` |
| `frontend/review/6d-2a/opspilot-social-preview.png` | RGB PNG, 1280 × 640 | 58,569 | `c6d55a82f30a7342493549701463d35b735df1a39dcb3b647b27f995c89cfd45` |
| `frontend/review/6d-2a/work/browser-master.webm` | Uncaptioned Playwright master, VP9 WebM, 1440 × 720, 25 fps, 3:32.28 | 28,769,610 | `1704da4483d4dcc0b7815231d1bb4edf1d15a2a7e0e838af142ff912e8f84476` |

The capture checkout is at `frontend/review/6d-2a/work/source/`. Its `evaluation-results/lab/capture.json` receipt identifies the original report files. Its `frontend/dist/` holds the verified production build. The local interaction script and its screen and request log are `frontend/review/6d-2a/work/capture.cjs` and `frontend/review/6d-2a/work/take/receipts.json`.

The MP4 is silent and includes open English captions. A human voiceover is optional. To add one, record the narration locally against the SRT cue times and mix it with the picture. The uncaptioned WebM retains the original viewport for an alternate edit.
