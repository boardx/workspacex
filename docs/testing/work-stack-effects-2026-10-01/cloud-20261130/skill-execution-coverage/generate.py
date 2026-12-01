"""Build the execution/save/readback snapshot linked by the canonical Backlog."""

import hashlib
import json
import re
from pathlib import Path


EVIDENCE = Path(__file__).resolve().parents[2]
DESTINATION = Path(__file__).with_name("index.json")
FROZEN_CATALOG = "cloud-20261130/inventory-1593ac17e/report.json"
# Columns: original ID, semantic version, receipt, run status evidence, readback.
# Relative paths use the November 30 evidence folder unless a day is specified.
AUDITED = """
S005 1.0.1 parallel-s005-ledger/runtime-valid.json parallel-s005-ledger/runtime.exit HTTP
S006 2.0.0 round95/runtime-receipt.json round95/runtime.exit HTTP
S007 1.0.1 round65/s007-board-runtime.json round65/runtime.log HTTP
S010 1.0.1 cloud-20261129/round14/s010-runtime-evidence/s010-dual-runtime.json cloud-20261129/round14/components-summary.json HTTP
S011 1.0.1 round87/runtime-deviation.json round87/runtime.exit HTTP
S012 3.0.0 round91/runtime-receipt.json round91/runtime.exit HTTP
S013 1.0.1 s013-scenario-http/receipt.json s013-scenario-http/runtime.exit RUNTIME
S014 2.0.0 round100/runtime-receipt.json round100/runtime.exit HTTP
S016 1.0.1 s016-s069-http/s016-receipt.json s016-s069-http/runtime.exit RUNTIME
S017 3.0.0 round96/runtime-receipt.json round96/runtime.exit HTTP
S018 3.0.0 round88/runtime-receipt.json round88/runtime.exit HTTP
S019 0.1.0 round50/s019-exact-runtime.json round50/runtime.log HTTP
S020 1.0.3 s020-brief-http/receipt.json s020-brief-http/runtime.exit RUNTIME
S027 0.1.0 s027-s028-http/s027-receipt.json s027-s028-http/runtime.exit RUNTIME
S028 1.0.1 s027-s028-http/s028-receipt.json s027-s028-http/runtime.exit RUNTIME
S029 1.0.1 s029-s030-http/s029-receipt.json s029-s030-http/runtime.exit RUNTIME
S030 1.0.1 s029-s030-http/s030-receipt.json s029-s030-http/runtime.exit RUNTIME
S033 1.1.0 s033-s036-sales-http/s033-receipt.json s033-s036-sales-http/runtime.exit RUNTIME
S035 1.0.1 s035-s071-http/s035-receipt.json s035-s071-http/runtime.exit RUNTIME
S036 1.0.1 s033-s036-sales-http/s036-receipt.json s033-s036-sales-http/runtime.exit RUNTIME
S045 0.1.0 round103/inventory-s045/receipt-aligned.json round103/inventory-s045/runtime.exit HTTP
S063 1.0.1 round81/runtime-receipt.json round81/runtime.exit HTTP
S064 1.2.0 parallel-s064-framing/runtime-draft.json parallel-s064-framing/runtime.exit HTTP
S068 1.0.1 round86/runtime-receipt.json round86/runtime.exit HTTP
S069 1.0.1 s016-s069-http/s069-receipt.json s016-s069-http/runtime.exit HTTP
S070 1.0.1 parallel-s070-capacity/runtime-base.json parallel-s070-capacity/runtime.exit HTTP
S071 1.0.1 s035-s071-http/s071-receipt.json s035-s071-http/runtime.exit RUNTIME
S076 1.1.0 s076-handoff-http/receipt.json s076-handoff-http/runtime.exit RUNTIME
S079 0.2.0 round121/inventory-s079/receipt.json round121/inventory-s079/runtime.exit HTTP
S080 0.2.0 round118/inventory-s080/receipt.json round118/inventory-s080/runtime.exit HTTP
S081 0.2.0 round112/inventory-s081/receipt.json round112/inventory-s081/runtime.exit HTTP
S082 0.2.0 round115/inventory-s082/receipt.json round115/inventory-s082/runtime.exit HTTP
S083 0.2.0 round102/runtime-reconciliation.json round102/runtime.exit HTTP
S084 0.2.0 round109/inventory-s084/receipt.json round109/inventory-s084/runtime.exit HTTP
S085 0.1.0 round105/inventory-s085/receipt-complete.json round105/inventory-s085/runtime.exit HTTP
S086 0.2.0 round104/w038-runtime-receipt.json round104/w038-runtime.exit HTTP
S090 0.2.0 round102/runtime-model-audit.json round102/runtime.exit HTTP
S091 0.2.0 round127/inventory-s091/receipt.json round127/inventory-s091/runtime.exit HTTP
S092 0.2.0 round124/inventory-s092/receipt.json round124/inventory-s092/runtime.exit HTTP
S104 0.1.0 s104-s108-http/s104-receipt.json s104-s108-http/runtime.exit HTTP
S108 0.1.0 s104-s108-http/s108-receipt.json s104-s108-http/runtime.exit HTTP
S156 1.0.2 s156-priority-http/receipt.json s156-priority-http/runtime.exit HTTP
S142 1.1.0 s142-deadline-http/receipt.json s142-deadline-http/runtime.exit HTTP
S157 1.0.1 s157-profile-http/receipt.json s157-profile-http/runtime.exit HTTP
S158 2.0.0 round59/handoff.json round59/runtime.log worker-store
S159 0.2.0 s159-http/s159-receipt.json s159-http/runtime.exit HTTP
S162 1.0.1 round59/handoff.json round59/runtime.log worker-store
S164 1.1.0 s164-chart-http/receipt.json s164-chart-http/runtime.exit HTTP
S166 0.2.0 s166-http/s166-receipt.json s166-http/runtime.exit HTTP
S171 1.0.1 round79/runtime-receipt.json round79/runtime.exit HTTP
S173 0.2.0 s173-http/s173-receipt.json s173-http/runtime.exit HTTP
S174 0.2.0 s174-http/s174-receipt.json s174-http/runtime.exit HTTP
S175 0.2.0 s175-http/s175-receipt.json s175-http/runtime.exit HTTP
S176 0.2.0 s176-http/s176-receipt.json s176-http/runtime.exit HTTP
S178 0.2.0 s178-http/s178-receipt.json s178-http/runtime.exit HTTP
S181 0.2.0 s181-http/s181-receipt.json s181-http/runtime.exit HTTP
S184 0.2.0 s184-s185-http/s184-receipt.json s184-s185-http/runtime.exit HTTP
S185 0.2.0 s184-s185-http/s185-receipt.json s184-s185-http/runtime.exit HTTP
S188 1.0.1 round83/runtime-receipt.json round83/runtime.exit HTTP
S195 1.0.1 s195-http/s195-receipt.json s195-http/runtime.exit HTTP
S197 1.0.1 s197-http/s197-receipt.json s197-http/runtime.exit HTTP
S198 1.0.1 s198-http/s198-receipt.json s198-http/runtime.exit HTTP
"""
HEX = re.compile(r"[0-9a-f]{64}")


def evidence_path(relative):
    return relative if relative.startswith("cloud-") else f"cloud-20261130/{relative}"


def assert_success(path):
    text = (EVIDENCE / path).read_text()
    if path.endswith(".exit"):
        if text.strip() != "0":
            raise ValueError(f"Nonzero archived exit: {path}")
        return "exit-0"
    if path.endswith(".log") and re.search(r"Tests\s+[1-9]\d* passed", text) and not re.search(r"Tests\s+\d+ failed", text):
        return "passed-run-log"
    if path.endswith(".json"):
        result = json.loads(text)
        if result["success"] and not result["numFailedTests"] and result["numPassedTests"] > 0:
            return "passed-run-summary"
    raise ValueError(f"Missing successful run evidence: {path}")


def observed_method_digests(skill_id, receipt):
    # Only associate explicitly identified method digests. Never use artifact
    # digests or other Skills' methods from a shared workflow receipt.
    if skill_id == "S010":
        values = {row.get("mountedScriptDigest") for row in receipt["records"]
                  if row.get("line") in {"research", "sales"} and row.get("row", {}).get("status") == "succeeded"}
    elif skill_id in {"S007", "S019"}:
        values = {row.get("loadedScriptDigest") for row in receipt["records"] if "loadedScriptDigest" in row}
    elif skill_id == "S084":
        values = {receipt.get("closeMethodDigest")}
    elif skill_id in {"S063", "S158", "S162"}:
        values = set()
    else:
        values = {receipt.get("methodDigest"), receipt.get("scriptDigest")}
    return sorted(value for value in values if isinstance(value, str) and HEX.fullmatch(value))


def generate():
    inventory = json.loads((EVIDENCE / FROZEN_CATALOG).read_text())
    universe = [row["stableId"] for row in inventory["rows"]]
    if len(universe) != inventory["denominator"] or len(universe) != len(set(universe)):
        raise ValueError("Frozen original catalog has an invalid denominator or duplicate ID")

    covered = {}
    for line in AUDITED.strip().splitlines():
        skill_id, version, receipt_path, run_path, readback = line.split()
        if skill_id not in universe or skill_id in covered:
            raise ValueError(f"Unknown or duplicate audited ID: {skill_id}")
        receipt_path, run_path = map(evidence_path, (receipt_path, run_path))
        raw = (EVIDENCE / receipt_path).read_bytes()
        receipt = json.loads(raw)
        if not isinstance(receipt, dict) or not receipt:
            raise ValueError(f"Missing structured receipt: {receipt_path}")
        covered[skill_id] = {
            "id": skill_id,
            "semanticVersion": version,
            "readback": readback,
            "receipt": receipt_path,
            "receiptSha256": hashlib.sha256(raw).hexdigest(),
            "runEvidence": run_path,
            "runEvidenceKind": assert_success(run_path),
            "observedMethodSha256": observed_method_digests(skill_id, receipt) or None,
        }

    backlog = (EVIDENCE / "BACKLOG.md").read_text()
    count = re.search(r"实际执行、保存及读回[^\n]*至少 (\d+)/(\d+)", backlog)
    if not count or tuple(map(int, count.groups())) != (len(covered), len(universe)):
        raise ValueError("Index count differs from canonical Backlog")
    return {
        "schemaVersion": 1,
        "scope": "Isolated actual execution, persistent save and readback. Not formal qualification.",
        "pathBase": "docs/testing/work-stack-effects-2026-10-01",
        "catalog": FROZEN_CATALOG,
        "denominator": len(universe),
        "minimumVerifiedCount": len(covered),
        "notYetAuditedCount": len(universe) - len(covered),
        "methodDigestNote": "Null means the matching raw receipt does not identify this Skill's method digest.",
        "verified": [covered[skill_id] for skill_id in universe if skill_id in covered],
        "notYetAudited": [skill_id for skill_id in universe if skill_id not in covered],
    }


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    rendered = json.dumps(generate(), indent=2) + "\n"
    if args.check:
        if DESTINATION.read_text() != rendered:
            raise SystemExit("Execution coverage index differs from verified snapshot")
        print("Execution coverage index matches verified snapshot")
    else:
        DESTINATION.write_text(rendered)
