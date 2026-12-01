# OpsPilot narration

English voice script for the 3:30 local walkthrough. Read the spoken paragraphs and leave the screen directions unvoiced. The silent review cut carries visible captions, with the displayed identifiers and numeric spellings. Use the [English SRT](opspilot-demo.en.srt) for cue-level timing.

## 0:00 · Combined incident

*Screen action. Open the selected recording. Move from scoped totals to the four recommendations.*

Which support queue needs attention first? I’ll open a saved run. Trusted code scoped it to two queues. At the snapshot time, three tickets were active across those queues. One was overdue, one was nearing its deadline, and two were unassigned. Incident Response ranks first. Both of its active tickets were unassigned. The first two actions ask a lead to review the overdue ticket and the approaching deadline. The next two ask someone to verify availability and review assignments.

## 0:35 · Linked evidence

*Screen action. Choose View evidence on the overdue action. Open its parent source and scroll the resolved JSON to the metrics.*

Let’s follow the overdue action back to its evidence. The pointer selects recommendation zero, the first item in the linked detail source. The SLA breach signal explains why. The evidence records one overdue active ticket. View parent source takes us to the first ranked queue in the original snapshot. The queue association lets us check whose breach triggered that action. Those metrics came from the same read that established the ranking.

## 1:10 · Execution trace

*Screen action. Expand Inspect recorded events. Read the counts, then the event list.*

The execution trace records two accepted proposals and one completed snapshot. The second dispatch built detail from that snapshot. Before release, the runtime checked the response against its public contract and private evidence. These are logical events. The evaluator measures physical database reads separately.

## 1:35 · Required detail denied

*Screen action. Switch scenarios and open the recording. Expand its trace below the inability response.*

Now watch what happens when the recommendation grant is missing. The request requires detail. The public result is access denied. The snapshot completed once. The detail dispatch count is zero. A successful read alone cannot authorize a partial answer. The lead receives the error and trace. The ranking, sources and evidence stay private.

## 2:05 · Cross-queue Evaluation Lab

*Screen action. Open the Lab. Select the security case, expand the observation table and switch measurement populations.*

The Evaluation Lab compares each run with expectations set before execution. All 32 triage gates passed. 13 required complete answers and 19 required errors. In this case, the adapter proposed an unauthorized queue for detail. Expected and observed both say access denied. The scorer also checks where execution stopped. Independent probes count dispatches. The SQLite driver counts physical reads. It recorded 48 business SELECTs across all 32 cases. That total includes work completed before an expected failure. Switch the population to the 13 answered paths. Those paths account for 25 of the 48 SELECTs. From snapshot return through release, the probes saw zero SQL statements and zero checkouts.

## 3:00 · Legacy Evaluation Lab

*Screen action. Switch cohorts, select the fabricated-evidence case, then open Methodology and provenance. Finish on Limitations.*

The legacy cohort has its own 26 gates. All passed. In fabricated evidence, the expected and observed error is invalid answer. Rejecting that answer is the behavior this case requires. Here are the source revision, the original report digest and the digest of the packaged projection. Together, 58 gates passed on synthetic, scripted cases. Live model accuracy remains unmeasured.
