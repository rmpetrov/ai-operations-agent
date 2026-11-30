/* Generated from the Python wire schema. SHA-256 5ca8d976bd43c4d2b85e7ddefc5ecdf426fb0302501a702dec398e0cfe8c4aaf. */

export interface OpsPilotCatalog {
  source_commit: string;
  working_tree_dirty: boolean;
  dataset_sha256: string;
  fixture_version: "queue-triage-fixture-v1";
  scenario_id:
    | "normal-operations"
    | "sla-pressure"
    | "staffing-shortage"
    | "combined-incident"
    | "restricted-scope"
    | "required-detail-denied";
  evaluated_at: string;
  schema_version: "opspilot-catalog-v1";
  title: string;
  description: string;
  scope_label: string;
  /**
   * @minItems 1
   * @maxItems 2
   */
  workflows: ReplayEntry[];
}
export interface ReplayEntry {
  workflow_id: "triage_only" | "triage_with_recommendations";
  asset_path: string;
  sha256: string;
}
