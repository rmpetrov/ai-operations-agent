"""Prepare OpsPilot's synthetic scenario recordings, or export their wire schemas, offline."""

import argparse
import json
import os
import subprocess
from dataclasses import dataclass
from datetime import datetime
from hashlib import sha256
from importlib.resources import files
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal
from uuid import NAMESPACE_URL, uuid5

from pydantic.json_schema import GenerateJsonSchema

from ai_operations_agent import triage_agent_runtime
from ai_operations_agent.agent_schemas import RuntimeLimits
from ai_operations_agent.demo_contract import (
    SCENARIOS,
    DashboardTotals,
    RecordedRun,
    RecordingContext,
    ReplayCatalog,
    ReplayEntry,
    ReplayTrace,
    ScenarioId,
    Workflow,
    workflows_for,
)
from ai_operations_agent.risk import RiskPolicy
from ai_operations_agent.tool_schemas import AccessContext, ExecutionLimits
from ai_operations_agent.tools import EvaluationContext
from ai_operations_agent.triage_agent_schemas import TriageAgentRequest
from ai_operations_agent.triage_agent_telemetry import TriageRuntimeTrace
from ai_operations_agent.triage_eval_dataset import DETAIL, TRIAGE, Contract, Profile
from ai_operations_agent.triage_eval_fixtures import private_fixture
from ai_operations_agent.triage_evidence import validate_triage_response

REPOSITORY = Path(__file__).resolve().parents[2]


class ScenarioFixture(Contract):
    title: str
    description: str
    queues: dict[str, str]
    scope: tuple[str, ...]
    allow_detail: bool


class ReplayDataset(Contract):
    fixture: Literal["queue-triage-fixture-v1"]
    evaluated_at: datetime
    profiles: dict[str, Profile]
    scenarios: dict[ScenarioId, ScenarioFixture]


def load_dataset() -> tuple[ReplayDataset, str]:
    raw = files("ai_operations_agent").joinpath("evaluation_data/opspilot_v1.json").read_bytes()
    data = ReplayDataset.model_validate_json(raw)
    if tuple(data.scenarios) != SCENARIOS:
        raise ValueError("incorrect scenario roster")
    for scenario in data.scenarios.values():
        if (not scenario.scope or len(scenario.scope) != len(set(scenario.scope))
                or set(scenario.scope) - scenario.queues.keys()
                or set(scenario.queues.values()) - data.profiles.keys()):
            raise ValueError("invalid scenario fixture")
    return data, sha256(raw).hexdigest()


@dataclass(frozen=True)
class _FixtureInputs:
    """Only the seed fields consumed by private_fixture, restricted to this scenario."""

    evaluated_at: datetime
    profiles: dict[str, Profile]
    queues: dict[str, str]


def recording_context(data: ReplayDataset, digest: str) -> RecordingContext:
    # Read only local revision/status. Never invoke configured fsmonitor or contact a remote.
    def git(*args):
        return subprocess.check_output(
            ["git", "--no-optional-locks", "-c", "core.fsmonitor=false", *args],
            cwd=REPOSITORY,
            env={"PATH": os.defpath, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"},
            text=True,
        ).strip()

    return RecordingContext(
        source_commit=git("rev-parse", "HEAD"),
        working_tree_dirty=bool(git("status", "--porcelain", "--untracked-files=normal")),
        dataset_sha256=digest,
        fixture_version=data.fixture,
        scenario_id="combined-incident",
        evaluated_at=data.evaluated_at,
    )


def record_workflow(workflow: Workflow, data: ReplayDataset, context: RecordingContext) -> RecordedRun:
    if workflow not in workflows_for(context.scenario_id):
        raise ValueError("unsupported replay workflow")
    detail = workflow == "triage_with_recommendations"
    scenario = data.scenarios[context.scenario_id]
    inputs = _FixtureInputs(data.evaluated_at, data.profiles, scenario.queues)
    namespace = uuid5(NAMESPACE_URL, f"opspilot-run-v1/{context.model_dump_json()}/{workflow}")
    trace = TriageRuntimeTrace()
    with (
        private_fixture(inputs, queue_name_prefix="") as (engine, ids),
        triage_agent_runtime._synthetic_recording_ids(namespace),
    ):
        response = triage_agent_runtime.run_triage_agent(
            TriageAgentRequest(
                schema_version="offline-agent-v2",
                workflow="cross_queue_triage",
                question="Review the authorized synthetic queues.",
                include_recommendations=detail,
            ),
            AccessContext(
                allowed_queue_ids=frozenset(ids[key] for key in scenario.scope),
                allowed_tool_names=frozenset((TRIAGE, DETAIL) if detail and scenario.allow_detail else (TRIAGE,)),
                limits=ExecutionLimits(),
            ),
            engine=engine,
            evaluation_context=EvaluationContext(data.evaluated_at, RiskPolicy()),
            limits=RuntimeLimits(max_model_turns=2, max_tool_requests=2),
            trace=trace,
        )
    validate_triage_response(response)
    return RecordedRun(
        **context.model_dump(),
        schema_version="opspilot-run-v1",
        mode="recorded_replay",
        workflow_id=workflow,
        response=response,
        dashboard=DashboardTotals.from_response(response),
        trace=ReplayTrace.from_trace(trace),
    )


def _export_scenario(pending: Path, data: ReplayDataset, context: RecordingContext) -> ReplayCatalog:
    scenario = data.scenarios[context.scenario_id]
    entries = []
    for workflow in workflows_for(context.scenario_id):
        run = record_workflow(workflow, data, context)
        if context.scenario_id != "required-detail-denied" and run.response.status != "answered":
            raise ValueError(f"{context.scenario_id} did not return a complete recording")
        payload = run.model_dump_json().encode("utf-8")
        if len(payload) > 256 * 1024:
            raise ValueError("recording exceeds asset limit")
        digest = sha256(payload).hexdigest()
        entry = ReplayEntry(
            workflow_id=workflow, asset_path=f"{workflow}-{digest}.json", sha256=digest
        )
        (pending / entry.asset_path).write_bytes(payload)
        entries.append(entry)
    return ReplayCatalog(
        **context.model_dump(),
        schema_version="opspilot-catalog-v1",
        title=scenario.title,
        description=scenario.description,
        scope_label=" and ".join(scenario.scope) if scenario.allow_detail else "Triage grant only",
        workflows=tuple(entries),
    )


def export_scenario_catalogs(directory: Path) -> tuple[ReplayCatalog, ...]:
    data, digest = load_dataset()
    baseline = recording_context(data, digest)
    directory.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=directory) as staging:
        pending = Path(staging)
        catalogs = tuple(
            _export_scenario(pending, data, baseline.model_copy(update={"scenario_id": scenario}))
            for scenario in SCENARIOS
        )
        index = json.dumps([c.model_dump(mode="json") for c in catalogs], indent=2) + "\n"
        if len(index.encode("utf-8")) > 16 * 1024:
            raise ValueError("scenario catalogs exceed asset limit")
        (pending / "scenarios.json").write_text(index, encoding="utf-8")
        combined = next(c for c in catalogs if c.scenario_id == "combined-incident")
        (pending / "catalog.json").write_text(combined.model_dump_json(indent=2) + "\n", encoding="utf-8")
        # Publish complete manifests last. Older content-addressed assets remain usable.
        for catalog in catalogs:
            for entry in catalog.workflows:
                (pending / entry.asset_path).replace(directory / entry.asset_path)
        for name in ("catalog.json", "scenarios.json"):
            (pending / name).replace(directory / name)
    return catalogs


def export_recordings(directory: Path) -> ReplayCatalog:
    """Write the expanded pack and retain the original Combined incident return contract."""
    return next(c for c in export_scenario_catalogs(directory) if c.scenario_id == "combined-incident")


class _WireSchema(GenerateJsonSchema):
    """model_dump_json always emits fields with defaults, including null fields."""

    def field_is_required(self, field, total):
        return True


def export_schemas(directory: Path):
    directory.mkdir(parents=True, exist_ok=True)
    from ai_operations_agent.evaluation_lab_contract import OpsPilotEvaluation, manifest

    # The browser needs only the public expectations, never the private fixture or plans.
    rosters = {}
    for cohort in ("triage", "legacy"):
        dataset, fixture, digest, cases = manifest(cohort)
        rosters[cohort] = dict(dataset=dataset, fixture=fixture, digest=digest, cases=cases)
    (directory / "evaluation-rosters.json").write_text(json.dumps(rosters) + "\n")
    for name, contract in (("catalog", ReplayCatalog), ("run", RecordedRun), ("evaluation", OpsPilotEvaluation)):
        schema = contract.model_json_schema(mode="serialization", schema_generator=_WireSchema)
        (directory / f"{name}.json").write_text(
            json.dumps(schema, indent=2) + "\n", encoding="utf-8"
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--output-dir", type=Path, default=REPOSITORY / "frontend/replay-input")
    mode.add_argument("--schema-dir", type=Path, help="Export JSON Schemas only.")
    args = parser.parse_args()
    if args.schema_dir:
        export_schemas(args.schema_dir)
    else:
        for catalog in export_scenario_catalogs(args.output_dir):
            for entry in catalog.workflows:
                print(entry.asset_path)


if __name__ == "__main__":
    main()
