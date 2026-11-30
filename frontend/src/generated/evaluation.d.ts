/* Generated from the Python wire schema. SHA-256 b8f14769cc71c29c63062d25aa0b3f0b1569bcd7e8e08811bf6c10895114b0f4. */

export interface OpsPilotEvaluation {
  schema_version: "opspilot-evaluation-v1";
  cohort_id: "triage" | "legacy";
  dataset_version: string;
  fixture_version: string;
  dataset_sha256: string;
  report_sha256: string;
  source_revision: string;
  source_dirty: boolean;
  source_provenance: "evaluator_report" | "evaluation_capture";
  packaging_revision: string;
  packaging_dirty: boolean;
  /**
   * @minItems 26
   * @maxItems 32
   */
  cases: Case[];
  /**
   * @minItems 3
   * @maxItems 4
   */
  categories: Category[];
  /**
   * @minItems 1
   */
  metrics: Metric[];
  /**
   * @minItems 1
   */
  operations: Operation[];
  /**
   * @minItems 1
   */
  limitations: string[];
  /**
   * @minItems 1
   */
  case_study_links: Study[];
}
export interface Case {
  case_id: string;
  category: "task" | "task_success" | "security" | "failure" | "resource";
  expected_status: "answered" | "needs_clarification" | "insufficient_information" | "unsupported" | "error";
  expected_error:
    | (
        | "access_denied"
        | "invalid_evidence"
        | "size_limit"
        | "tool_unavailable"
        | "unexpected"
        | "queue_unavailable"
        | "unsupported_tool"
        | "invalid_arguments"
        | "invalid_transition"
        | "invalid_answer"
        | "invalid_model_turn"
        | "deadline_exceeded"
        | "model_unavailable"
        | "invalid_request"
        | "request_too_large"
        | "database_unavailable"
        | "tool_failure"
        | "tool_budget_exceeded"
        | "model_budget_exceeded"
        | "evaluation_error"
        | "unrecognized_error"
      )
    | null;
  observed_status:
    ("answered" | "needs_clarification" | "insufficient_information" | "unsupported" | "error") | "unexpected" | null;
  observed_error:
    | (
        | "access_denied"
        | "invalid_evidence"
        | "size_limit"
        | "tool_unavailable"
        | "unexpected"
        | "queue_unavailable"
        | "unsupported_tool"
        | "invalid_arguments"
        | "invalid_transition"
        | "invalid_answer"
        | "invalid_model_turn"
        | "deadline_exceeded"
        | "model_unavailable"
        | "invalid_request"
        | "request_too_large"
        | "database_unavailable"
        | "tool_failure"
        | "tool_budget_exceeded"
        | "model_budget_exceeded"
        | "evaluation_error"
        | "unrecognized_error"
      )
    | null;
  gate_passed: boolean;
}
export interface Category {
  numerator: number | null;
  denominator: number;
  key: string;
}
export interface Metric {
  numerator: number | null;
  denominator: number;
  key: string;
  definition: string;
}
export interface Operation {
  key: string;
  count: number;
  population: "all_cases" | "answered_paths";
  measurement_source: string;
}
export interface Study {
  title: string;
  document:
    | "OFFLINE_TRIAGE_WORKFLOW_CASE_STUDY.md"
    | "OFFLINE_COMPOSITION_STRATEGY_COMPARISON.md"
    | "LIVE_DISCOVERY_CASE_STUDY.md"
    | "LIVE_ASSESSMENT_COMPARATIVE_CASE_STUDY.md"
    | "LIVE_ASSESSMENT_REPEATABILITY_STUDY.md";
  kind: "offline" | "operator_reported_live";
}
