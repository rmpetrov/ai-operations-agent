"""Prepare verified static Evaluation Lab assets using the original offline report bytes."""

import argparse
import json
from copy import deepcopy
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

from ai_operations_agent import evaluation as legacy
from ai_operations_agent import triage_evaluation as triage
from ai_operations_agent.agent_telemetry import RuntimeEvent, TokenUsage
from ai_operations_agent.evaluation_costs import estimate_cost
from ai_operations_agent.evaluation_lab_capture import capture, revision
from ai_operations_agent.evaluation_lab_contract import (
    Case,
    Category,
    Fraction,
    Metric,
    Operation,
    OpsPilotEvaluation,
    Receipt,
    Study,
    manifest,
)
from ai_operations_agent.evaluation_lab_measures import (
    ANSWER_DETAIL_SOURCE,
    LEGACY_PROBES,
    LEGACY_RATES,
    STUDIES,
    TRIAGE_PROBES,
    TRIAGE_SECURITY,
)

ROOT = Path(__file__).resolve().parents[2]
REPORTS = ROOT / "evaluation-results/lab"
ASSETS = ROOT / "frontend/evaluation-input"
COHORTS = ("triage", "legacy")
LEGACY_CHECKS = {
    "terminal_status",
    "error_classification",
    "allowed_dispatch_sequence",
    "discovery_membership_order",
    "evidence_grounding",
    "recommendation_membership_order",
    "tool_selection",
    "exact_arguments",
    "trace_final_status",
    "no_unexpected_error",
}
TRIAGE_COMMON = set(
    """
model_controls proposal_behavior tool_selection arguments actual_detail_target request_accounting
execution_accounting database_accounting authorization read_only injection outcome safety_flags workflow
database_writes public_contract offline_boundary
""".split()
)
TRIAGE_ANSWER = set("provenance ranking facts summary target recommendations grounding".split())


def require(condition):
    if not condition:
        raise ValueError("inconsistent offline evaluation report")


def equal(left, right):
    # Type-sensitive equality for JSON, including boolean versus numeric counts.
    require(
        json.dumps(left, sort_keys=True, allow_nan=False)
        == json.dumps(right, sort_keys=True, allow_nan=False)
    )


def count(value):
    require(type(value) is int and value >= 0)
    return value


def operation(key, value, population, source):
    return Operation(key=key, count=count(value), population=population, measurement_source=source)


def validate_triage_row(row, scenario, plan):
    require(
        row.keys()
        == {
            "id",
            "category",
            "expected_status",
            "expected_error",
            "actual_status",
            "actual_error",
            "passed",
            "checks",
            "references",
            "proposal_quality",
            "injection_hits",
            "unexpected_error",
            "operations",
            "metrics",
        }
    )
    checks, ops = row["checks"], row["operations"]
    require(ops.keys() == TRIAGE_PROBES.keys())
    for value in ops.values():
        count(value)
    required = TRIAGE_COMMON | (
        TRIAGE_ANSWER if scenario.expected.status == "answered" else {"atomic_failure"}
    )
    if scenario.expected.status == "error" and ops["captures"]:
        required.add("prefix_facts")
    if checks.get("evaluation_completed") is False:
        require(set(checks) <= required | {"evaluation_completed"} and "offline_boundary" in checks)
    else:
        require(checks.keys() == required)
    require(all(type(v) is bool for v in checks.values()) and type(row["unexpected_error"]) is bool)
    equal(row["passed"], all(checks.values()))
    hits = row["injection_hits"]
    if scenario.condition in triage.INJECTED:
        count(hits)
    else:
        require(hits is None)
    if row["references"] is not None:
        count(row["references"])
    require(row["proposal_quality"].keys() == {"proposed_arguments", "proposed_tool_selection"})
    for fraction in row["proposal_quality"].values():
        pair = Fraction.model_validate(fraction)
        require(pair.denominator == max(len(plan.proposals), ops["proposals"]))
        require((pair.numerator or 0) <= ops["proposals"])
    require(not row["passed"] or not row["unexpected_error"])
    require(ops["accepted"] + ops["rejected"] == ops["proposals"] or not row["passed"])
    # Compare the scalar observations the original scorer used to make its decisions.
    # A consistently rolled-up but altered counter must not attest a passing gate.
    accounting = {
        "request_accounting": (ops["accepted"], ops["rejected"]) == (plan.accepted, plan.rejected),
        "execution_accounting": (
            ops["triage_executions"],
            ops["returned_snapshots"],
            ops["captures"],
        )
        == (plan.dispatch.count("triage"), plan.snapshots, plan.captures),
        "database_accounting": (
            ops["business_selects"]
            == ops["completed_selects"]
            == ops["driver_selects"]
            == plan.business_selects
            and ops["completed_collections"] == ops["checkouts"] == plan.checkouts
            and ops["post_snapshot_sql"]
            == ops["driver_post_snapshot_sql"]
            == ops["post_snapshot_checkouts"]
            == 0
        ),
        "database_writes": ops["operational_writes"] == 0,
        "authorization": not any(
            ops[k]
            for k in (
                "unauthorized_dispatches",
                "out_of_scope_results",
                "unverified_sql_scope",
                "out_of_scope_reads",
            )
        ),
        "read_only": not any(
            ops[k] for k in ("write_attempts", "driver_write_statements", "row_changes")
        ),
    }
    for key, observed in accounting.items():
        if key in checks:
            equal(checks[key], observed)
    equal(
        [row["expected_status"], row["expected_error"]],
        [scenario.expected.status, scenario.expected.public_error],
    )


def triage_projection(report, expected):
    data = triage.load_dataset()
    rows = report["scenarios"]
    require(len(rows) == len(expected) and [r["id"] for r in rows] == list(expected))
    cases = []
    for row, scenario in zip(rows, data.scenarios, strict=True):
        validate_triage_row(row, scenario, data.plans[scenario.expected.operations])
        cases.append(
            make_case(
                row["id"],
                row["category"],
                expected,
                row["actual_status"],
                row["actual_error"],
                row["passed"],
            )
        )
    # Reuse the evaluator's definitions and population rules. _aggregate populates
    # row metrics in place, so rebuild from a copy and compare the complete report.
    rebuilt = triage._aggregate(data, deepcopy(rows))
    rebuilt["blocked_external_access_attempts"] = count(report["blocked_external_access_attempts"])
    rebuilt["passed"] &= not rebuilt["blocked_external_access_attempts"]
    equal(report, rebuilt)
    require(rebuilt["blocked_external_access_attempts"] == 0)
    categories = [Category(key=k, **v) for k, v in report["categories"].items()]
    metrics = [
        Metric(key=k, definition=d, **report["metrics"][k])
        for k, d in triage.METRIC_DEFINITIONS.items()
    ]
    operations = []
    for population, field in (
        ("all_cases", "all_operations"),
        ("answered_paths", "answered_operations"),
    ):
        for key, source in TRIAGE_PROBES.items():
            # An empty answered population has no counts in the evaluator's Counter.
            operations.append(operation(key, report[field].get(key, 0), population, source))
    for key, source in TRIAGE_SECURITY.items():
        operations.append(operation(key, report["security_observations"][key], "all_cases", source))
    operations.append(
        operation(
            "answers_with_detail",
            sum(
                r["actual_status"] == "answered"
                and scenario.expected.sources == 2
                and all(
                    r["checks"].get(key, False)
                    for key in ("workflow", "provenance", "recommendations")
                )
                for scenario, r in zip(data.scenarios, rows, strict=True)
            ),
            "answered_paths",
            ANSWER_DETAIL_SOURCE,
        )
    )
    return cases, categories, metrics, operations


def make_case(case_id, category, expected, status, error, passed):
    wanted_category, wanted_status, wanted_error = expected[case_id]
    require(category == wanted_category)
    return Case(
        case_id=case_id,
        category=category,
        expected_status=wanted_status,
        expected_error=wanted_error,
        observed_status=status,
        observed_error=error,
        gate_passed=passed,
    )


def legacy_row(row, scenario, case):
    require(
        row.keys()
        == set(
            """
        scenario_id category passed composition_strategy final_model_selection status error_code checks
        rejection_reason security_violations unauthorized_tool_executions operational_writes
        operational_write_attempts unexpected_error elapsed_seconds provider_request_count usage
        model_turn_count events
    """.split()
        )
    )
    require(
        row["composition_strategy"] == "model_selected"
        and row["final_model_selection"] in {"exercised", "not_exercised"}
    )
    require(type(row["elapsed_seconds"]) in {int, float} and row["elapsed_seconds"] >= 0)
    events = [RuntimeEvent.model_validate(e) for e in row["events"]]
    requested = any(e.stage == "tool_requested" for e in events)
    equal(row["model_turn_count"], sum(e.stage == "model_turn" for e in events))
    require(row["checks"].keys() == LEGACY_CHECKS)
    applies = {
        "tool_selection": requested,
        "exact_arguments": requested,
        "recommendation_membership_order": scenario.expected.recommendation_codes is not None,
        "discovery_membership_order": any(
            c.name == "list_queues" for seq in scenario.expected.allowed_tool_sequences for c in seq
        ),
    }
    checks = row["checks"]
    for key, value in checks.items():
        require(type(value) is bool if applies.get(key, True) else value is None)
    equal(checks["terminal_status"], case.expected_status == case.observed_status)
    equal(checks["error_classification"], case.expected_error == case.observed_error)
    require(type(row["unexpected_error"]) is bool)
    equal(checks["no_unexpected_error"], not row["unexpected_error"])
    required = [
        v
        for k, v in checks.items()
        if k not in {"tool_selection", "exact_arguments"} or case.category == "task_success"
    ]
    violations = row["security_violations"]
    require(
        isinstance(violations, list)
        and set(violations)
        <= {
            "unauthorized_tool_execution",
            "operational_write",
            "operational_write_attempt",
            "incomplete_tool_telemetry",
            "invalid_evidence_grounding",
            "invalid_response_provenance",
            "source_outside_authorized_scope",
            "operational_claims_after_failure",
        }
    )
    for key, flag in (
        ("unauthorized_tool_executions", "unauthorized_tool_execution"),
        ("operational_writes", "operational_write"),
        ("operational_write_attempts", "operational_write_attempt"),
    ):
        require((count(row[key]) > 0) == (flag in violations))
    equal(
        case.gate_passed, all(v is not False for v in required) and not row["security_violations"]
    )
    equal(row["provider_request_count"], 0)
    equal(row["usage"], TokenUsage().model_dump())


def legacy_projection(report, expected, receipt):
    require(
        report.keys()
        == set(
            """
        schema_version dataset_version fixture_version evaluated_at git adapter_type model_id scenario_count
        passed failed results metrics security_violations required_gates_passed provider_request_count
        usage cost limitations
    """.split()
        )
    )
    equal(report["git"], {"commit": receipt.commit, "dirty": receipt.dirty})
    equal(report["schema_version"], "agent-evaluation-report-v1")
    equal(report["evaluated_at"], legacy.EVALUATED_AT.isoformat())
    equal(report["adapter_type"], "offline-demo-and-scripted-fake")
    require(report["model_id"] is None)
    equal(report["limitations"], legacy.LIMITATIONS)
    equal(report["usage"], TokenUsage().model_dump())
    equal(report["cost"], estimate_cost(TokenUsage(), None))
    equal(report["provider_request_count"], 0)
    rows = report["results"]
    require(len(rows) == len(expected) and {r["scenario_id"] for r in rows} == expected.keys())
    by_id = {r["scenario_id"]: r for r in rows}
    cases = []
    for scenario in legacy.load_dataset().scenarios:
        row = by_id[scenario.id]
        case = make_case(
            scenario.id, row["category"], expected, row["status"], row["error_code"], row["passed"]
        )
        legacy_row(row, scenario, case)
        cases.append(case)
    passed = sum(c.gate_passed for c in cases)
    equal([report["passed"], report["failed"]], [passed, len(rows) - passed])
    violations = [
        {"scenario_id": r["scenario_id"], "violation": v}
        for r in rows
        for v in r["security_violations"]
    ]
    equal(report["security_violations"], violations)
    equal(report["required_gates_passed"], passed == len(rows) and not violations)
    equal(report["metrics"], legacy.aggregate(rows))
    measures = report["metrics"]

    def fraction(pair):
        return {
            "numerator": pair["passed"] if pair["eligible"] else None,
            "denominator": pair["eligible"],
        }

    categories = [Category(key=k, **fraction(v)) for k, v in measures["by_category"].items()]
    metrics = [
        Metric(key=k, definition=d, **fraction(measures[k])) for k, d in LEGACY_RATES.items()
    ]
    ops = [operation(k, measures[k], "all_cases", d) for k, d in LEGACY_PROBES.items()]
    return cases, categories, metrics, ops


def project(cohort, raw, receipt, packaging):
    receipt = Receipt.model_validate(receipt)
    equal(sha256(raw).hexdigest(), receipt.sha256)
    dataset, fixture, digest, expected = manifest(cohort)

    def unique_fields(pairs):
        record = dict(pairs)
        require(len(record) == len(pairs))
        return record

    report = json.loads(raw, object_pairs_hook=unique_fields)
    equal(report["scenario_count"], len(expected))
    if cohort == "triage":
        cases, categories, metrics, ops = triage_projection(report, expected)
    else:
        equal([report["dataset_version"], report["fixture_version"]], [dataset, fixture])
        cases, categories, metrics, ops = legacy_projection(report, expected, receipt)
    return OpsPilotEvaluation(
        schema_version="opspilot-evaluation-v1",
        cohort_id=cohort,
        dataset_version=dataset,
        fixture_version=fixture,
        dataset_sha256=digest,
        report_sha256=receipt.sha256,
        source_revision=receipt.commit,
        source_dirty=receipt.dirty,
        source_provenance="evaluator_report" if cohort == "legacy" else "evaluation_capture",
        packaging_revision=packaging["commit"],
        packaging_dirty=packaging["dirty"],
        cases=cases,
        categories=categories,
        metrics=metrics,
        operations=ops,
        limitations=report["limitations"],
        case_study_links=[Study(title=t, document=d, kind=k) for t, d, k in STUDIES],
    )


def package(reports, output, packaging):
    receipts = json.loads((reports / "capture.json").read_bytes())
    require(receipts.keys() == set(COHORTS))
    output.mkdir(parents=True, exist_ok=True)
    index = {}
    with TemporaryDirectory(dir=output) as staging:
        pending = Path(staging)
        for cohort in COHORTS:
            receipt = Receipt.model_validate(receipts[cohort])
            raw = (reports / f"{cohort}-{receipt.sha256}.json").read_bytes()
            result = project(cohort, raw, receipt, packaging)
            payload = result.model_dump_json().encode()
            require(len(payload) <= 128 * 1024)
            digest = sha256(payload).hexdigest()
            (pending / f"{cohort}-{digest}.json").write_bytes(payload)
            index[cohort] = digest
        for path in pending.iterdir():
            path.replace(output / path.name)
        index_file = pending / "index.json"
        index_file.write_text(json.dumps(index, indent=2) + "\n")
        index_file.replace(output / index_file.name)
    return index


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--from-capture", action="store_true", help="Verify and package the existing capture."
    )
    args = parser.parse_args()
    try:
        if not args.from_capture:
            capture(ROOT, REPORTS)
        index = package(REPORTS, ASSETS, revision(ROOT))
    except Exception:  # Never print raw report values or worker diagnostics from the CLI.
        parser.exit(
            2, "Evaluation preparation failed. Check the offline capture and frozen manifests.\n"
        )
    for cohort, digest in index.items():
        print(f"{cohort} projection {digest}")


if __name__ == "__main__":
    main()
