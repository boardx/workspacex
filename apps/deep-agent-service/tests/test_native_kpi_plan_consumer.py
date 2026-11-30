import asyncio
from copy import deepcopy
import json

import httpx
import pytest

from deep_agent_service.native_kpi_plan_consumer import HttpNativeKpiPlanSources, NativeKpiPlanConsumer
from deep_agent_service.native_tool_authority import ToolAuthorityError

BINDING = "11111111-1111-4111-8111-111111111111"
CALLBACK = {"base_url": "http://gateway", "key": "controlled-key", "org_id": "org",
            "run_id": "run", "attempt_id": "run:1", "lease_epoch": 1}
SOURCE = {"attachmentId": "same-chat", "sha256": "a" * 64}
HANDOFF = {"designRunId": "design", "designSha256": "a" * 64, "designAttachment": SOURCE,
           "checkId": "check", "definition": SOURCE, "observations": SOURCE, "claimedValue": 19}
PLAN = {"status": "planned", "steps": [{"skill": "S158", "versionId": "exact-recompute"}],
        "expectedDesignVersionId": "exact-design", "designSource": "saved-run",
        "handoff": "exact-saved-design-and-current-chat-attachment"}
PREPARED = {"status": "ready", "versionId": "exact-recompute",
            "prepared": {"input": {"claim": {"value": 19}}, "checkId": "check",
                         "sources": {**{key: HANDOFF[key] for key in ("designRunId", "designSha256",
                                      "designAttachment", "definition", "observations")},
                                     "designVersionId": "exact-design"}}}


class ControlledExecution:
    def __init__(self):
        self.calls = []

    async def run(self, *args, **kwargs):
        self.calls.append((args, kwargs))
        return "controlled-output"


async def invoke(intent, plan, prepared, execution, seen):
    def request(req):
        assert req.headers["x-deep-agent-internal-key"] == CALLBACK["key"]
        endpoint = req.url.path.rsplit("/", 1)[-1]
        seen.append((endpoint, json.loads(req.content)))
        response = plan if endpoint == "kpi-plan" else prepared
        return httpx.Response(200, stream=httpx.ByteStream(json.dumps(response).encode()))

    async with httpx.AsyncClient(transport=httpx.MockTransport(request)) as client:
        consumer = NativeKpiPlanConsumer(HttpNativeKpiPlanSources(BINDING, CALLBACK, client), execution)
        return await consumer.run(intent, HANDOFF, tool_call_id="current-tool-call")


def test_private_consumer_accepts_only_server_prepared_current_saved_design():
    seen = []
    execution = ControlledExecution()
    assert asyncio.run(invoke("verify-existing", PLAN, PREPARED, execution, seen)) == "controlled-output"
    context = {"orgId": "org", "runId": "run", "attemptId": "run:1", "leaseEpoch": 1}
    assert seen == [("kpi-plan", {**context, "intent": "verify-existing"}),
                    ("kpi-saved-handoff", {**context, "handoff": HANDOFF})]
    assert execution.calls == [(("data-validation", "exact-recompute", "recompute-kpi"),
                                {"tool_call_id": "current-tool-call", "input_bytes": b'{"claim":{"value":19}}'})]


@pytest.mark.parametrize("change", ["no-configuration", "dual", "no-plan", "no-handoff", "changed-version", "foreign-attachment"])
def test_refuses_unavailable_or_changed_scope_without_partial_dispatch(change):
    seen = []
    execution = ControlledExecution()
    plan, prepared = deepcopy(PLAN), deepcopy(PREPARED)
    intent = "verify-existing"
    if change == "dual":
        intent = "design-and-verify"
    elif change == "no-plan":
        plan = {"status": "unavailable"}
    elif change == "no-handoff":
        prepared = {"status": "unavailable"}
    elif change == "changed-version":
        prepared["versionId"] = "new-version"
    elif change == "foreign-attachment":
        prepared["prepared"]["sources"]["designAttachment"] = {"attachmentId": "another-chat", "sha256": "a" * 64}
    configured = None if change == "no-configuration" else execution
    with pytest.raises(ToolAuthorityError):
        asyncio.run(invoke(intent, plan, prepared, configured, seen))
    assert execution.calls == []
    if change in ("no-configuration", "dual"):
        assert seen == []
    elif change == "no-plan":
        assert len(seen) == 1
    else:
        assert len(seen) == 2
