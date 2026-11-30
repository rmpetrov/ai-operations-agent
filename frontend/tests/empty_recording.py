"""Produce a real no-available-queues release for component QA only."""

from unittest.mock import patch

from ai_operations_agent import demo_replay as replay
from ai_operations_agent import triage_agent_runtime as runtime

data, digest = replay.load_dataset()
original = runtime.run_triage_agent


def missing_row(request, access, **options):
    return original(
        request,
        access.model_copy(
            update={
                "allowed_queue_ids": frozenset({max(access.allowed_queue_ids) + 1}),
            }
        ),
        **options,
    )


with patch.object(runtime, "run_triage_agent", missing_row):
    print(
        replay.record_workflow(
            "triage_only", data, replay.recording_context(data, digest)
        ).model_dump_json()
    )
