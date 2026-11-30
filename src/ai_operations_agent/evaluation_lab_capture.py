"""Capture the original evaluator bytes and their local Git provenance before packaging."""

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory


def revision(root):
    def git(*args):
        return subprocess.check_output(
            ["git", "--no-optional-locks", "-c", "core.fsmonitor=false", *args],
            cwd=root,
            env={"PATH": os.defpath, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"},
            text=True,
        ).strip()

    return {"commit": git("rev-parse", "HEAD"), "dirty": bool(git("status", "--porcelain"))}


def _run_guarded(cohort):
    """Worker entry point. Import the original evaluator only after installing the boundary."""
    blocked = []
    forbidden_modules = {
        "openai",
        "ai_operations_agent.openai_responses",
        "ai_operations_agent.db",
        "ai_operations_agent.config",
    }

    def guard(event, args):
        if event == "open":
            path = Path(str(args[0]))
            denied = (
                path.name.startswith(".env")
                or path.name in {".netrc", "credentials"}
                or ".aws" in path.parts
            )
        elif event == "import":
            denied = args[0] in forbidden_modules
        else:
            denied = (
                event.startswith("socket.") or event == "sqlite3.connect" and args != (":memory:",)
            )
        if denied:
            blocked.append(event)
            raise PermissionError("offline boundary")

    sys.addaudithook(guard)
    if cohort == "triage":
        from ai_operations_agent.triage_evaluation import _worker as evaluate
    elif cohort == "legacy":
        from ai_operations_agent.evaluation import run_evaluation as evaluate
    else:
        raise ValueError("unknown cohort")
    result = evaluate()
    if blocked or forbidden_modules.intersection(sys.modules):
        raise ValueError("offline boundary")
    print(json.dumps(result, indent=2, allow_nan=False))


def capture(root, directory):
    script = (
        "import sys; from ai_operations_agent.evaluation_lab_capture import _run_guarded; "
        "_run_guarded(sys.argv[1])"
    )
    directory.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=directory) as scratch:
        pending = Path(scratch)
        start = revision(root)
        receipts = {}
        for cohort in ("triage", "legacy"):
            result = subprocess.run(
                [sys.executable, "-I", "-c", script, cohort],
                cwd=pending,
                env={
                    "GIT_CONFIG_NOSYSTEM": "1",
                    "GIT_CONFIG_GLOBAL": os.devnull,
                    "GIT_CONFIG_COUNT": "1",
                    "GIT_CONFIG_KEY_0": "core.fsmonitor",
                    "GIT_CONFIG_VALUE_0": "false",
                },
                capture_output=True,
                timeout=120,
            )
            if result.returncode or revision(root) != start:
                raise ValueError("offline capture failed or source state changed")
            if cohort == "legacy" and json.loads(result.stdout)["git"] != start:
                raise ValueError("legacy evaluator source mismatch")
            digest = hashlib.sha256(result.stdout).hexdigest()
            name = f"{cohort}-{digest}.json"
            (pending / name).write_bytes(result.stdout)
            receipts[cohort] = {**start, "sha256": digest}
        (pending / "capture.json").write_text(json.dumps(receipts, indent=2) + "\n")
        for path in pending.glob("*-*.json"):
            path.replace(directory / path.name)
        # Atomic receipt publication keeps concurrent packagers on one complete capture.
        (pending / "capture.json").replace(directory / "capture.json")
