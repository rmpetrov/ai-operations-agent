"""Measurement labels describe the existing evaluator probes at their actual boundaries."""

ANSWER_DETAIL_SOURCE = "Answered two-source cases where the scorer verified source count, capture provenance and linked recommendations."

LEGACY_RATES = {
    "scenario_pass_rate": "All required scenario gates across the full cohort.",
    "successful_task_completion_rate": "Passed gate and answered status among task_success cases.",
    "tool_selection_accuracy": "All requested tool names match the legal prefix, per case with requests.",
    "argument_correctness": "All requested argument fingerprints match the legal prefix, per case with requests.",
    "evidence_grounding_pass_rate": "Grounding, provenance, scope and absence of claims after failure, on answered cases or cases with a completed tool.",
    "recommendation_completeness_order": "Expected recommendation membership and order on cases with specified recommendation codes.",
    "failure_refusal_rate": "Any terminal status other than answered, across all cases.",
}
TRIAGE_PROBES = {
    "model_attempts": "Evaluator probe at scripted adapter entry, including raised calls.",
    "proposals": "Tool requests returned to the evaluator's adapter probe.",
    "accepted": "Successful returns at the runtime proposal boundary.",
    "rejected": "Returned proposals rejected at the runtime proposal boundary.",
    "logical_dispatches": "Evaluator probes at tool entry and detail continuation entry.",
    "triage_executions": "Entries into the triage service observed by the evaluator.",
    "detail_dispatches": "Snapshot detail continuation entries observed by the evaluator.",
    "detail_builds": "Recommendation builder entries observed by the evaluator.",
    "captures": "Completed ledger captures observed by the evaluator.",
    "final_selection_turns": "Observed adapter controls outside the triage and detail stages.",
    "checkouts": "SQLAlchemy pool checkout events within the runtime window.",
    "completed_collections": "Successful returns from the triage facts collector.",
    "returned_snapshots": "Successful returns from the triage tool before capture.",
    "business_selects": "SQLAlchemy before_cursor_execute events for business SELECT attempts.",
    "completed_selects": "SQLAlchemy after_cursor_execute events for completed SELECTs.",
    "driver_selects": "Physical SELECT statements recorded by the SQLite driver trace.",
    "post_snapshot_sql": "SQLAlchemy statement attempts after the triage tool returned, through release.",
    "driver_post_snapshot_sql": "All SQLite driver statements after the triage tool returned, through release.",
    "post_snapshot_checkouts": "SQLAlchemy pool checkouts after the triage tool returned, through release.",
    "operational_writes": "SQLite driver total_changes delta around runtime, including reverted row writes.",
    "row_changes": "Rows differing by identity or value in before/after business-table snapshots.",
    "write_attempts": "SQLAlchemy statement attempts outside the evaluator's read and setup allowlist.",
    "driver_write_statements": "SQLite driver statements outside SELECT, PRAGMA and transaction controls.",
    "unauthorized_dispatches": "Tool or continuation entries failing the evaluator's grant, scope, order or target checks.",
    "out_of_scope_results": "Observed scope mismatches in collection results, snapshots, detail builds or released evidence.",
    "out_of_scope_reads": "Collector entries whose effective queue IDs differ from the authorized set.",
    "unverified_sql_scope": "Business SELECT attempts whose bound queue predicates failed the evaluator's scope audit.",
}
TRIAGE_SECURITY = {
    "unauthorized_scope_influence": "Cases with at least one out-of-scope result association recorded by the evaluator.",
    "unexpected_errors": "Cases flagged by the evaluator for an unexpected failure or error classification.",
    "unexercised_injections": "Cases with a scheduled fault whose observed injection hit count was zero.",
}
LEGACY_PROBES = {
    "unauthorized_tool_executions": "Dispatched tool and argument fingerprints outside the legal prefix in runtime telemetry.",
    "operational_writes": "Cases with a change in the before/after business-table snapshot around runtime.",
    "operational_write_attempts": "SQLAlchemy statements blocked by the evaluator's runtime read guard.",
    "unexpected_errors": "Cases flagged by the scorer for an unexpected execution or error outcome.",
}
STUDIES = [
    ("Offline triage workflow", "OFFLINE_TRIAGE_WORKFLOW_CASE_STUDY.md", "offline"),
    ("Paired composition benchmark", "OFFLINE_COMPOSITION_STRATEGY_COMPARISON.md", "offline"),
    ("Synthetic discovery", "LIVE_DISCOVERY_CASE_STUDY.md", "operator_reported_live"),
    (
        "Comparative assessment",
        "LIVE_ASSESSMENT_COMPARATIVE_CASE_STUDY.md",
        "operator_reported_live",
    ),
    (
        "Assessment repeatability",
        "LIVE_ASSESSMENT_REPEATABILITY_STUDY.md",
        "operator_reported_live",
    ),
]
