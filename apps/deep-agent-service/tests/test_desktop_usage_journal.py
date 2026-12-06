"""The native desktop journal keeps requests recoverable across process exit."""
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from uuid import uuid4

import pytest

from deep_agent_service.model_request_accounting import Journal, RuntimeUsageError


def test_active_desktop_request_is_recovered_once_after_process_exit(tmp_path):
    directory = tmp_path / "usage-journal"
    ready = tmp_path / "worker-ready"
    request_id = str(uuid4())
    owner = {"base_url": "http://127.0.0.1:3200", "org_id": "test-org", "run_id": "test-run"}
    start = {"orgId": "test-org", "requestId": request_id, "startedAt": "2026-12-06T00:00:00Z"}
    journal = Journal(str(directory))
    program = """
import json, sys
from pathlib import Path
from deep_agent_service.model_request_accounting import Journal
lock = Journal(sys.argv[1]).begin(json.loads(sys.argv[3]), json.loads(sys.argv[4]))
Path(sys.argv[2]).touch()
sys.stdin.read()
"""
    source = Path(__file__).resolve().parents[1] / "src"
    worker = subprocess.Popen([sys.executable, "-c", program, str(directory), str(ready), json.dumps(owner), json.dumps(start)],
                              stdin=subprocess.PIPE, env={**os.environ, "PYTHONPATH": str(source)})
    try:
        deadline = time.monotonic() + 20
        while not ready.exists() and worker.poll() is None and time.monotonic() < deadline:
            time.sleep(0.05)
        assert ready.exists(), f"request process did not take the lock, exit {worker.poll()}"
        journal.recover_inflight(owner)
        assert journal.pending(owner) == []
        assert journal.collect_locks() == 0
    finally:
        if worker.poll() is None:
            worker.kill()
        worker.communicate(timeout=10)

    reopened = Journal(str(directory))
    reopened.recover_inflight(owner)
    recovered = reopened.pending(owner)
    assert len(recovered) == 1
    recovered_id, run_id, body, kind = recovered[0]
    assert recovered_id == request_id and run_id == "test-run" and kind == "agent-run"
    assert json.loads(body)["outcome"] == "failed"
    reopened.recover_inflight(owner)
    assert reopened.pending(owner) == recovered
    reopened.acknowledge(request_id, body)
    assert reopened.collect_locks() == 1
    assert Journal(str(directory)).pending(owner) == []


def test_fault_marker_reopens_closed_for_dispatch(tmp_path):
    directory = tmp_path / "usage-journal"
    journal = Journal(str(directory))
    journal.persist_fault()
    journal.persist_fault()
    reopened = Journal(str(directory))
    assert reopened.fault_path.read_bytes() == b"usage_receipt_durability_fault\n"
    with pytest.raises(RuntimeUsageError, match="usage_receipt_durability_fault"):
        reopened.assert_dispatch_allowed()


@pytest.mark.skipif(os.name != "nt", reason="Windows DACLs")
def test_existing_windows_journal_directory_with_inherited_access_is_refused(tmp_path):
    directory = tmp_path / "unprotected"
    directory.mkdir()
    with pytest.raises(RuntimeUsageError, match="usage_persistent_spool_permissions_invalid"):
        Journal(str(directory))
    assert list(directory.iterdir()) == []
