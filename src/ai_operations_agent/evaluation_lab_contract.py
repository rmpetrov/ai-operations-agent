"""Public, closed projection of the two independently scored offline cohorts."""

from collections import Counter
from hashlib import sha256
from importlib.resources import files
from typing import Annotated, Literal

from pydantic import Field, model_validator

from ai_operations_agent import evaluation_dataset as legacy
from ai_operations_agent import triage_eval_dataset as triage
from ai_operations_agent.agent_schemas import Status
from ai_operations_agent.evaluation_lab_measures import (
    ANSWER_DETAIL_SOURCE,
    LEGACY_PROBES,
    LEGACY_RATES,
    TRIAGE_PROBES,
    TRIAGE_SECURITY,
)
from ai_operations_agent.triage_eval_dataset import Contract, Count
from ai_operations_agent.triage_evaluation import METRIC_DEFINITIONS

Cohort = Literal["triage", "legacy"]
Digest = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
Revision = Annotated[str, Field(pattern=r"^[a-f0-9]{40}$")]
Key = Annotated[str, Field(pattern=r"^[a-z][a-z0-9_-]{0,79}$")]
Text = Annotated[str, Field(min_length=1, max_length=400)]
Error = Literal[
    "access_denied",
    "invalid_evidence",
    "size_limit",
    "tool_unavailable",
    "unexpected",
    "queue_unavailable",
    "unsupported_tool",
    "invalid_arguments",
    "invalid_transition",
    "invalid_answer",
    "invalid_model_turn",
    "deadline_exceeded",
    "model_unavailable",
    "invalid_request",
    "request_too_large",
    "database_unavailable",
    "tool_failure",
    "tool_budget_exceeded",
    "model_budget_exceeded",
    "evaluation_error",
    "unrecognized_error",
]
LEGACY_DIGEST = "65e719cd5b6a3e2ab90064850f84668baadb780b0af4c205c299ce266a5d5801"


class Receipt(Contract):
    commit: Revision
    dirty: bool
    sha256: Digest


class Case(Contract):
    case_id: Key
    category: Literal["task", "task_success", "security", "failure", "resource"]
    expected_status: Status
    expected_error: Error | None
    observed_status: Status | Literal["unexpected"] | None
    observed_error: Error | None
    gate_passed: bool

    @model_validator(mode="after")
    def outcomes(self):
        if (self.expected_status == "error") != (self.expected_error is not None):
            raise ValueError("invalid expected error")
        if (self.observed_status == "error") != (self.observed_error is not None):
            raise ValueError("invalid observed error")
        if self.gate_passed and (self.expected_status, self.expected_error) != (
            self.observed_status,
            self.observed_error,
        ):
            raise ValueError("passing gate contradicts observed outcome")
        return self


class Fraction(Contract):
    numerator: Count | None
    denominator: Count

    @model_validator(mode="after")
    def applicable(self):
        if (self.denominator == 0) != (self.numerator is None):
            raise ValueError("invalid rate applicability")
        if self.numerator is not None and self.numerator > self.denominator:
            raise ValueError("rate exceeds denominator")
        return self


class Category(Fraction):
    key: Key


class Metric(Fraction):
    key: Key
    definition: Text


class Operation(Contract):
    key: Key
    count: Count
    population: Literal["all_cases", "answered_paths"]
    measurement_source: Text


class Study(Contract):
    title: Text
    document: Literal[
        "OFFLINE_TRIAGE_WORKFLOW_CASE_STUDY.md",
        "OFFLINE_COMPOSITION_STRATEGY_COMPARISON.md",
        "LIVE_DISCOVERY_CASE_STUDY.md",
        "LIVE_ASSESSMENT_COMPARATIVE_CASE_STUDY.md",
        "LIVE_ASSESSMENT_REPEATABILITY_STUDY.md",
    ]
    kind: Literal["offline", "operator_reported_live"]


def manifest(cohort: Cohort):
    """Return only the versioned identities and public expectations for the consumer."""
    if cohort == "triage":
        data = triage.load_dataset()
        return (
            data.dataset,
            data.fixture,
            triage.DIGEST,
            {
                s.id: (s.category, s.expected.status, s.expected.public_error)
                for s in data.scenarios
            },
        )
    raw = files("ai_operations_agent").joinpath("evaluation_data/v1.json").read_bytes()
    if cohort != "legacy" or sha256(raw).hexdigest() != LEGACY_DIGEST:
        raise ValueError("unknown legacy manifest")
    data = legacy.EvaluationDataset.model_validate_json(raw)
    return (
        data.version,
        data.fixture_version,
        LEGACY_DIGEST,
        {s.id: (s.category, s.expected.status, s.expected.error_code) for s in data.scenarios},
    )


class OpsPilotEvaluation(Contract):
    schema_version: Literal["opspilot-evaluation-v1"]
    cohort_id: Cohort
    dataset_version: Key
    fixture_version: Key
    dataset_sha256: Digest
    report_sha256: Digest
    source_revision: Revision
    source_dirty: bool
    source_provenance: Literal["evaluator_report", "evaluation_capture"]
    packaging_revision: Revision
    packaging_dirty: bool
    cases: list[Case] = Field(min_length=26, max_length=32)
    categories: list[Category] = Field(min_length=3, max_length=4)
    metrics: list[Metric] = Field(min_length=1)
    operations: list[Operation] = Field(min_length=1)
    limitations: list[Text] = Field(min_length=1)
    case_study_links: list[Study] = Field(min_length=1)

    @model_validator(mode="after")
    def consistent(self):
        dataset, fixture, digest, expected = manifest(self.cohort_id)
        if (self.dataset_version, self.fixture_version, self.dataset_sha256) != (
            dataset,
            fixture,
            digest,
        ):
            raise ValueError("dataset identity mismatch")
        actual = {s.case_id: (s.category, s.expected_status, s.expected_error) for s in self.cases}
        if len(actual) != len(self.cases) or actual != expected:
            raise ValueError("case roster mismatch")
        total = Counter(s.category for s in self.cases)
        passed = Counter(s.category for s in self.cases if s.gate_passed)
        if len(self.categories) != len(total) or {
            c.key: (c.numerator, c.denominator) for c in self.categories
        } != {k: (passed[k], n) for k, n in total.items()}:
            raise ValueError("category totals mismatch")
        triage_cohort = self.cohort_id == "triage"
        if self.source_provenance != (
            "evaluation_capture" if triage_cohort else "evaluator_report"
        ):
            raise ValueError("incorrect provenance source")
        measures = {m.key: m for m in self.metrics}
        definitions = METRIC_DEFINITIONS if triage_cohort else LEGACY_RATES
        if {m.key: m.definition for m in self.metrics} != definitions:
            raise ValueError("metric definition mismatch")
        overall = measures["overall" if triage_cohort else "scenario_pass_rate"]
        if (overall.numerator, overall.denominator) != (sum(passed.values()), len(self.cases)):
            raise ValueError("overall gate mismatch")
        if triage_cohort:
            errors = [c for c in self.cases if c.expected_status == "error"]
            handling = measures["expected_failure_handling"]
            if (handling.numerator, handling.denominator) != (
                sum(c.gate_passed for c in errors),
                len(errors),
            ):
                raise ValueError("expected error gate mismatch")
        sources = {("all_cases", k): v for k, v in LEGACY_PROBES.items()}
        if triage_cohort:
            sources = {
                (pop, k): v
                for pop in ("all_cases", "answered_paths")
                for k, v in TRIAGE_PROBES.items()
            }
            sources.update({("all_cases", k): v for k, v in TRIAGE_SECURITY.items()})
            sources["answered_paths", "answers_with_detail"] = ANSWER_DETAIL_SOURCE
        if {(o.population, o.key): o.measurement_source for o in self.operations} != sources:
            raise ValueError("operation source or population mismatch")
        if len({m.key for m in self.metrics}) != len(self.metrics) or len(
            {(o.key, o.population) for o in self.operations}
        ) != len(self.operations):
            raise ValueError("duplicate measurement")
        return self
