"""Private current-session KPI planner and exact saved-handoff consumer."""
from __future__ import annotations

import asyncio
import json
import re
from typing import Protocol
from urllib.parse import urlsplit
from uuid import UUID

import httpx

from .native_skill_method_execution import NativeMethodOutput, NativeSkillMethodExecution
from .native_tool_authority import ToolAuthorityError


class NativeKpiPlanSources(Protocol):
    async def plan(self, intent: str) -> dict: ...
    async def saved_handoff(self, handoff: dict) -> dict: ...
    async def native_handoff(self, handoff: dict) -> dict: ...
    async def persist_design(self, receipt: dict) -> dict: ...


class HttpNativeKpiPlanSources:
    """Reads only the authenticated native binding's planner and saved handoff APIs."""

    def __init__(self, binding_id: str, callback: dict, client: httpx.AsyncClient):
        self._binding_id = str(UUID(binding_id))
        self._callback = dict(callback)
        self._client = client

    async def plan(self, intent: str) -> dict:
        return await self._read("kpi-plan", {"intent": intent})

    async def saved_handoff(self, handoff: dict) -> dict:
        return await self._read("kpi-saved-handoff", {"handoff": handoff})

    async def native_handoff(self, handoff: dict) -> dict:
        return await self._read("kpi-native-handoff", {"handoff": handoff})

    async def persist_design(self, receipt: dict) -> dict:
        return await self._read("kpi-design-receipt", {"receipt": receipt})

    async def _read(self, endpoint: str, input_data: dict) -> dict:
        try:
            callback = self._callback
            base = callback["base_url"].rstrip("/")
            parsed = urlsplit(base)
            key = callback["key"]
            if (parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password
                    or parsed.query or parsed.fragment or not isinstance(key, str) or not key):
                raise ValueError()
            body = {"orgId": callback["org_id"], "runId": callback["run_id"], "attemptId": callback["attempt_id"],
                    "leaseEpoch": callback["lease_epoch"], **input_data}
            async with asyncio.timeout(5):
                async with self._client.stream(
                    "POST", f"{base}/internal/native-sessions/{self._binding_id}/{endpoint}",
                    headers={"x-deep-agent-internal-key": key, "accept-encoding": "identity"}, json=body,
                    follow_redirects=False,
                ) as response:
                    if response.status_code != 200 or response.headers.get("content-encoding", "identity") != "identity":
                        raise ValueError()
                    data = bytearray()
                    async for chunk in response.aiter_raw():
                        if len(data) + len(chunk) > 64 * 1024:
                            raise ValueError()
                        data.extend(chunk)
            result = json.loads(data)
            if not isinstance(result, dict):
                raise ValueError()
            return result
        except (KeyError, TypeError, ValueError, TimeoutError, httpx.HTTPError):
            raise ToolAuthorityError("KPI native plan or saved handoff unavailable") from None


def _encoded(data: dict) -> bytes:
    try:
        return json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")
    except (ValueError, TypeError):
        raise ToolAuthorityError("KPI native plan input unavailable") from None


def _native_source_ref(value: object) -> bool:
    return (isinstance(value, dict) and set(value) == {"attachmentId", "sha256"}
            and isinstance(value["attachmentId"], str) and 0 < len(value["attachmentId"]) <= 160
            and isinstance(value["sha256"], str) and re.fullmatch(r"[a-f0-9]{64}", value["sha256"]) is not None)


class NativeKpiPlanConsumer:
    def __init__(self, sources: NativeKpiPlanSources | None, execution: NativeSkillMethodExecution | None):
        self._sources = sources
        self._execution = execution

    async def run(self, intent: str, handoff: dict, *, tool_call_id: str) -> NativeMethodOutput:
        if self._sources is None or self._execution is None or intent not in ("verify-existing", "design-and-verify"):
            raise ToolAuthorityError("KPI native plan cannot execute in this session")
        new_design = intent == "design-and-verify"
        if new_design:
            expected = {"designInput", "definition", "observations", "claimedValue"}
            if (set(handoff) != expected or not isinstance(handoff.get("designInput"), dict)
                    or handoff["designInput"].get("syntheticOnly") is not True or not 0 < len(tool_call_id) <= 155
                    or not _native_source_ref(handoff["definition"]) or not _native_source_ref(handoff["observations"])
                    or type(handoff["claimedValue"]) is not int or abs(handoff["claimedValue"]) > (1 << 53) - 1):
                raise ToolAuthorityError("KPI native design input unavailable")

        plan = await self._sources.plan(intent)
        steps = plan.get("steps")
        names = ["S162", "S158"] if new_design else ["S158"]
        expected_source = "new-run" if new_design else "saved-run"
        expected_handoff = "persisted-current-invocation-design" if new_design else "exact-saved-design-and-current-chat-attachment"
        if (plan.get("status") != "planned" or plan.get("designSource") != expected_source
                or plan.get("handoff") != expected_handoff or not isinstance(steps, list)
                or any(not isinstance(step, dict) for step in steps)
                or [step.get("skill") for step in steps] != names):
            raise ToolAuthorityError("KPI native verification plan unavailable")
        chosen_version = steps[-1].get("versionId")
        design_version = plan.get("expectedDesignVersionId")
        if (not isinstance(chosen_version, str) or not chosen_version
                or not isinstance(design_version, str) or not design_version or chosen_version == design_version
                or (new_design and steps[0].get("versionId") != design_version)):
            raise ToolAuthorityError("KPI native verification versions unavailable")

        if new_design:
            handoff_result, expected_sources = await self._run_and_load_design(handoff, design_version, tool_call_id)
        else:
            handoff_result = await self._sources.saved_handoff(handoff)
            source_keys = ("designRunId", "designSha256", "designAttachment", "definition", "observations")
            if any(key not in handoff for key in source_keys):
                raise ToolAuthorityError("KPI native saved handoff no longer matches the plan")
            expected_sources = {**{key: handoff[key] for key in source_keys}, "designVersionId": design_version}
        prepared = handoff_result.get("prepared")
        if (handoff_result.get("status") != "ready" or handoff_result.get("versionId") != chosen_version
                or not isinstance(prepared, dict) or not isinstance(prepared.get("input"), dict)
                or not isinstance(prepared.get("sources"), dict) or not isinstance(prepared.get("checkId"), str)
                or (not new_design and prepared["checkId"] != handoff.get("checkId"))
                or any(prepared["sources"].get(key) != value for key, value in expected_sources.items())):
            raise ToolAuthorityError("KPI native handoff no longer matches the plan")

        return await self._execution.run("data-validation", chosen_version, "recompute-kpi",
                                         tool_call_id=tool_call_id + ":s158" if new_design else tool_call_id,
                                         input_bytes=_encoded(prepared["input"]))

    async def _run_and_load_design(self, handoff: dict, design_version: str, tool_call_id: str):
        source = self._sources
        execution = self._execution
        assert source is not None and execution is not None
        result = await execution.run("kpi-design", design_version, "design-kpi",
                                     tool_call_id=tool_call_id + ":s162", input_bytes=_encoded(handoff["designInput"]))
        receipt = result.receipt
        method = receipt.method
        if (not result.admission_proof or method.version_id != design_version or method.stable_name != "kpi-design"
                or method.method_id != "design-kpi" or receipt.tool_call_id != tool_call_id + ":s162"):
            raise ToolAuthorityError("KPI native design execution proof unavailable")
        expected_receipt = {"executionId": receipt.sandbox_execution_id, "versionId": design_version,
                            "sha256": receipt.output_sha256}
        persisted = await source.persist_design({
            "executionId": receipt.sandbox_execution_id, "proof": result.admission_proof,
            "method": {"stableName": method.stable_name, "versionId": method.version_id, "methodId": method.method_id,
                       "packageSha256": method.package_sha256, "scriptSha256": method.script_sha256,
                       "inputSha256": receipt.input_sha256},
        })
        if persisted.get("status") != "saved" or persisted.get("receipt") != expected_receipt:
            raise ToolAuthorityError("KPI native design receipt did not persist")
        native_source = {key: handoff[key] for key in ("definition", "observations", "claimedValue")}
        prepared = await source.native_handoff({**native_source, "receipt": expected_receipt})
        return prepared, {"receipt": expected_receipt, "definition": native_source["definition"],
                          "observations": native_source["observations"]}
