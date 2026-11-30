"""Exercise the public projection with actual offline evaluations and targeted report corruption."""

import json
import subprocess
import sys
from copy import deepcopy
from hashlib import sha256

import pytest

from ai_operations_agent import evaluation_lab as lab
from ai_operations_agent.evaluation_lab_contract import Fraction, OpsPilotEvaluation, manifest


@pytest.fixture(scope="module")
def captured(tmp_path_factory):
    root = tmp_path_factory.mktemp("lab")
    # Both the packaging process and isolated evaluation workers must ignore ambient targets.
    with pytest.MonkeyPatch.context() as patch:
        patch.chdir(root)
        (root / ".env").write_text("DATABASE_URL=sentinel-invalid-target\n")
        for key in ("DATABASE_URL", "TEST_DATABASE_URL", "OPENAI_API_KEY", "HTTPS_PROXY"):
            patch.setenv(key, "sentinel-invalid-target")
        lab.capture(lab.ROOT, root)
    return root


def inputs(captured, cohort):
    receipts = json.loads((captured / "capture.json").read_bytes())
    receipt = receipts[cohort]
    return (captured / f"{cohort}-{receipt['sha256']}.json").read_bytes(), receipt


def changed(report, receipt):
    raw = json.dumps(report).encode()
    return raw, {**receipt, "sha256": sha256(raw).hexdigest()}


PACKAGING = {"commit": "c" * 40, "dirty": True}


@pytest.mark.parametrize("cohort", lab.COHORTS)
def test_actual_projection_and_provenance(captured, cohort):
    raw, receipt = inputs(captured, cohort)
    result = lab.project(cohort, raw, receipt, PACKAGING)
    data = json.loads(raw)
    dataset, fixture, digest, expected = manifest(cohort)
    assert (result.dataset_version, result.fixture_version, result.dataset_sha256) == (
        dataset,
        fixture,
        digest,
    )
    assert result.report_sha256 == sha256(raw).hexdigest()
    assert (result.source_revision, result.source_dirty) == (receipt["commit"], receipt["dirty"])
    assert result.packaging_revision == PACKAGING["commit"] and result.packaging_dirty
    assert {
        c.case_id: (c.category, c.expected_status, c.expected_error) for c in result.cases
    } == expected
    assert all(c.gate_passed for c in result.cases)
    measures = {m.key: (m.numerator, m.denominator) for m in result.metrics}
    if cohort == "triage":
        assert len(expected) == 32 and measures["expected_failure_handling"] == (19, 19)
        assert sum(c.observed_status == "answered" for c in result.cases) == 13
        assert measures["proposed_arguments"] == (36, 40)
        assert measures["final_model_selection_quality"] == (None, 0)
        ops = {(o.key, o.population): o for o in result.operations}
        for pop, value in (("all_cases", 48), ("answered_paths", 25)):
            op = ops["driver_selects", pop]
            assert op.count == value and "SQLite driver" in op.measurement_source
            assert (
                ops["post_snapshot_sql", pop].count
                == ops["post_snapshot_checkouts", pop].count
                == 0
            )
    else:
        assert len(expected) == 26 and measures["evidence_grounding_pass_rate"] == (16, 16)
        assert measures["tool_selection_accuracy"] == (18, 20)
        assert measures["argument_correctness"] == (15, 20)
        assert measures["recommendation_completeness_order"] == (13, 13)
        assert len({c.observed_status for c in result.cases}) == 5
        # Rows may arrive in a different order. The source manifest owns expectations.
        data["results"].reverse()
        reordered = lab.project(cohort, *changed(data, receipt), PACKAGING)
        assert reordered.cases == result.cases
    public = result.model_dump_json()
    for private in (
        "sentinel-invalid-target",
        "argument_digest",
        "snapshot_digest",
        "injection_hits",
        "authorized_queue_scope",
        "queue_id",
        "elapsed_seconds",
    ):
        assert private not in public


def test_deterministic_atomic_packaging(captured, tmp_path):
    index = lab.package(captured, tmp_path, PACKAGING)
    first = {p.name: p.read_bytes() for p in tmp_path.iterdir()}
    assert lab.package(captured, tmp_path, PACKAGING) == index
    assert first == {p.name: p.read_bytes() for p in tmp_path.iterdir()}
    for cohort, digest in index.items():
        payload = first[f"{cohort}-{digest}.json"]
        assert sha256(payload).hexdigest() == digest
        assert OpsPilotEvaluation.model_validate_json(payload).cohort_id == cohort
    broken = tmp_path / "broken"
    broken.mkdir()
    for path in captured.glob("*.json"):
        (broken / path.name).write_bytes(path.read_bytes())
    next(broken.glob("legacy-*.json")).write_text("{}")
    with pytest.raises(ValueError):
        lab.package(broken, tmp_path, PACKAGING)
    assert (tmp_path / "index.json").read_bytes() == first["index.json"]


@pytest.mark.parametrize("cohort", lab.COHORTS)
def test_preserves_dirty_and_genuine_failed_gates(captured, cohort):
    raw, receipt = inputs(captured, cohort)
    report = json.loads(raw)
    receipt.update(dirty=True, commit="a" * 40)
    if cohort == "legacy":
        report["git"] = {"dirty": True, "commit": receipt["commit"]}
        row = report["results"][0]
        row["checks"]["evidence_grounding"] = row["passed"] = False
        report["metrics"] = lab.legacy.aggregate(report["results"])
        report.update(passed=25, failed=1, required_gates_passed=False)
    else:
        rows = report["scenarios"]
        rows[0]["checks"]["facts"] = rows[0]["passed"] = False
        report = lab.triage._aggregate(lab.triage.load_dataset(), rows)
        report["blocked_external_access_attempts"] = 0
    result = lab.project(cohort, *changed(report, receipt), PACKAGING)
    assert result.cases[0].observed_status == "answered" and not result.cases[0].gate_passed
    assert result.source_dirty and result.source_revision == "a" * 40
    assert sum(c.gate_passed for c in result.cases) == len(result.cases) - 1


@pytest.mark.parametrize("cohort", lab.COHORTS)
@pytest.mark.parametrize(
    "defect",
    [
        "population",
        "duplicate",
        "replacement",
        "status",
        "boolean",
        "version",
        "category",
        "inapplicable",
        "denominator",
        "operations",
        "extra",
        "checks",
    ],
)
def test_rejects_inconsistent_report(captured, cohort, defect):
    raw, receipt = inputs(captured, cohort)
    r = json.loads(raw)
    triage = cohort == "triage"
    rows = r["scenarios" if triage else "results"]
    row = rows[0]
    if defect == "population":
        rows.pop()
    elif defect == "duplicate":
        rows[-1] = deepcopy(row)
    elif defect == "replacement":
        row["id" if triage else "scenario_id"] = "unknown"
    elif defect == "status":
        row["actual_status" if triage else "status"] = "error"
    elif defect == "boolean":
        row["passed"] = 1
    elif defect == "version":
        r["fixture" if triage else "fixture_version"] = "unknown"
    elif defect == "category":
        row["category"] = "failure"
    elif defect == "inapplicable":
        if triage:
            r["metrics"]["final_model_selection_quality"]["numerator"] = 0
        else:
            row["checks"]["tool_selection"] = None
    elif defect == "denominator":
        pair = r["metrics"]["proposed_arguments" if triage else "argument_correctness"]
        pair["denominator" if triage else "eligible"] += 1
    elif defect == "operations":
        if triage:
            r["answered_operations"]["driver_selects"] += 1
        else:
            r["metrics"]["operational_writes"] += 1
    elif defect == "checks":
        del row["checks"]["tool_selection"]
    else:
        row["private_diagnostic"] = "never public"
    with pytest.raises((ValueError, KeyError)):
        lab.project(cohort, *changed(r, receipt), PACKAGING)


@pytest.mark.parametrize(
    ("numerator", "denominator"), [(0, 0), (None, 1), (2, 1), (-1, 2), (True, 1)]
)
def test_strict_fraction(numerator, denominator):
    with pytest.raises(ValueError):
        Fraction(numerator=numerator, denominator=denominator)


def test_legacy_provenance_cannot_be_replaced(captured):
    raw, receipt = inputs(captured, "legacy")
    with pytest.raises(ValueError):
        lab.project("legacy", raw, {**receipt, "dirty": not receipt["dirty"]}, PACKAGING)


def test_consistently_aggregated_counter_cannot_contradict_database_gate(captured):
    raw, receipt = inputs(captured, "triage")
    rows = json.loads(raw)["scenarios"]
    rows[0]["operations"]["driver_selects"] += 1
    report = lab.triage._aggregate(lab.triage.load_dataset(), rows)
    report["blocked_external_access_attempts"] = 0
    with pytest.raises(ValueError):
        lab.project("triage", *changed(report, receipt), PACKAGING)


def test_packager_import_and_execution_ignore_ambient_credentials(captured, tmp_path):
    (tmp_path / ".env").write_text("forbidden sentinel")
    script = """
import os, sys
from pathlib import Path
attempts = []
def guard(event, args):
    if (event.startswith('socket.') or event == 'sqlite3.connect' or
            event == 'open' and Path(str(args[0])).name in {'.env', 'credentials', '.netrc'}):
        attempts.append(event)
        raise PermissionError('ambient resource')
sys.addaudithook(guard)
getenv = os._Environ.__getitem__
def guarded(self, key):
    if key.startswith('OPENAI_') or key in {'DATABASE_URL', 'TEST_DATABASE_URL'}:
        attempts.append(key)
        raise PermissionError('ambient configuration')
    return getenv(self, key)
os._Environ.__getitem__ = guarded
from ai_operations_agent.evaluation_lab import package
index = package(Path(sys.argv[1]), Path('assets'), {'commit': 'a' * 40, 'dirty': True})
assert set(index) == {'triage', 'legacy'} and not attempts
assert not {'openai', 'ai_operations_agent.openai_responses', 'ai_operations_agent.config',
            'ai_operations_agent.db'} & sys.modules.keys()
"""
    result = subprocess.run(
        [sys.executable, "-I", "-c", script, str(captured)],
        cwd=tmp_path,
        capture_output=True,
        env={
            k: "forbidden sentinel"
            for k in ("OPENAI_API_KEY", "DATABASE_URL", "TEST_DATABASE_URL", "HTTPS_PROXY")
        },
    )
    assert result.returncode == 0, "isolated packaging boundary failed"
