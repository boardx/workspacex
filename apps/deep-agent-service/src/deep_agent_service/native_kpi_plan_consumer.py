"""Private current-session KPI planner and exact saved-handoff consumer."""
from __future__ import annotations

import asyncio
import json
from typing import Protocol
from urllib.parse import urlsplit
from uuid import UUID

import httpx

from .native_skill_method_execution import NativeMethodOutput, NativeSkillMethodExecution
from .native_tool_authority import ToolAuthorityError


class NativeKpiPlanSources(Protocol):
    async def plan(self, intent: str) -> dict: ...
    async def saved_handoff(self, handoff: dict) -> dict: ...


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


class NativeKpiPlanConsumer:
    def __init__(self, sources: NativeKpiPlanSources | None, execution: NativeSkillMethodExecution | None):
        self._sources = sources
        self._execution = execution

    async def run(self, intent: str, handoff: dict, *, tool_call_id: str) -> NativeMethodOutput:
        # A newly designed native result does not yet have an authorized
        # persisted design-run record. Never partially execute a dual plan.
        if self._sources is None or self._execution is None or intent != "verify-existing":
            raise ToolAuthorityError("KPI native plan cannot execute in this session")
        plan = await self._sources.plan(intent)
        steps = plan.get("steps")
        if (plan.get("status") != "planned" or plan.get("designSource") != "saved-run"
                or plan.get("handoff") != "exact-saved-design-and-current-chat-attachment"
                or not isinstance(steps, list) or len(steps) != 1 or not isinstance(steps[0], dict)
                or steps[0].get("skill") != "S158"):
            raise ToolAuthorityError("KPI native verification plan unavailable")
        chosen_version = steps[0].get("versionId")
        design_version = plan.get("expectedDesignVersionId")
        if (not isinstance(chosen_version, str) or not chosen_version
                or not isinstance(design_version, str) or not design_version or chosen_version == design_version):
            raise ToolAuthorityError("KPI native verification versions unavailable")
        handoff_result = await self._sources.saved_handoff(handoff)
        prepared = handoff_result.get("prepared")
        if (handoff_result.get("status") != "ready" or handoff_result.get("versionId") != chosen_version
                or not isinstance(prepared, dict) or not isinstance(prepared.get("input"), dict)
                or not isinstance(prepared.get("sources"), dict) or prepared["sources"].get("designVersionId") != design_version
                or prepared.get("checkId") != handoff.get("checkId")
                or any(key not in handoff or prepared["sources"].get(key) != handoff[key] for key in (
                    "designRunId", "designSha256", "designAttachment", "definition", "observations",
                ))):
            raise ToolAuthorityError("KPI native saved handoff no longer matches the plan")
        data = json.dumps(prepared["input"], ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")
        return await self._execution.run("data-validation", chosen_version, "recompute-kpi",
                                         tool_call_id=tool_call_id, input_bytes=data)
