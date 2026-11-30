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


@pytest.mark.parametrize("change", [None, "invalid-input", "persist-denied", "wrong-receipt", "denied-second-grant"])
def test_dual_plan_persists_and_reloads_l1_proof_before_authorized_second_method(change):
    from hashlib import sha256
    from uuid import UUID

    from deep_agent_service.native_skill_method_admission import NativeSkillMethodAdmission
    from deep_agent_service.native_skill_method_execution import NativeMethodDispatchResult, NativeSkillMethodExecution
    from deep_agent_service.native_skill_method_index import NativeSkillMethodIndex
    from test_native_graph import sandbox
    from test_native_skill_method_admission import CurrentBinding
    from test_native_skill_method_index import pin, replace_manifest

    def method_pin(stable_name, version_id, method_id):
        value = pin()
        value.update(stable_name=stable_name, version_id=version_id)
        value["package"]["versionId"] = version_id
        replace_manifest(value, lambda data: data["methods"][0].update(methodId=method_id))
        return value

    design_input = {"syntheticOnly": True, "mode": "design-new"}
    handoff = {"designInput": design_input, "definition": SOURCE, "observations": SOURCE, "claimedValue": 19}
    if change == "invalid-input":
        handoff["observations"] = {"attachmentId": "opaque", "sha256": "invalid"}
    plan = {"status": "planned", "steps": [{"skill": "S162", "versionId": "exact-design"}, PLAN["steps"][0]],
            "expectedDesignVersionId": "exact-design", "designSource": "new-run",
            "handoff": "persisted-current-invocation-design"}
    pins = [method_pin("kpi-design", "exact-design", "design-kpi"),
            method_pin("data-validation", "exact-recompute", "recompute-kpi")]
    sandbox_adapter = sandbox(pins)
    proof = "controlled-proof"
    design_output = b'{"design":"controlled-synthetic"}'
    design_execution_id = str(UUID(int=1))
    receipt = {"executionId": design_execution_id, "versionId": "exact-design",
               "sha256": sha256(design_output).hexdigest()}
    seen = []
    dispatches = []
    grants = []

    class Host:
        async def acheck(self, request):
            grants.append(request)
            return {"allowed": not (change == "denied-second-grant" and request["id"].endswith(":s158")),
                    "nativeMethod": {**request["args"], "toolCallId": request["id"]}}

    class Dispatcher:
        async def dispatch(self, invocation):
            dispatches.append((invocation.method.stable_name, invocation.tool_call_id, invocation.input_bytes))
            return NativeMethodDispatchResult(
                design_execution_id if len(dispatches) == 1 else str(UUID(int=2)),
                invocation, design_output if len(dispatches) == 1 else b'{"difference":1}', 0, True, proof,
            )

    def request(req):
        endpoint = req.url.path.rsplit("/", 1)[-1]
        args = json.loads(req.content)
        seen.append(endpoint)
        if endpoint == "kpi-plan":
            body = plan
        elif endpoint == "kpi-design-receipt":
            assert args["receipt"]["executionId"] == design_execution_id
            assert args["receipt"]["proof"] == proof
            assert "output" not in args["receipt"]
            assert args["receipt"]["method"]["inputSha256"] == sha256(dispatches[0][2]).hexdigest()
            body = {"status": "unavailable"} if change == "persist-denied" else {"status": "saved", "receipt": receipt}
        elif endpoint == "kpi-native-handoff":
            assert args["handoff"] == {"receipt": receipt, "definition": SOURCE, "observations": SOURCE, "claimedValue": 19}
            current = {**receipt, "sha256": "b" * 64} if change == "wrong-receipt" else receipt
            body = {"status": "ready", "versionId": "exact-recompute",
                    "prepared": {"checkId": "same-exact-check", "input": {"claim": {"value": 19}},
                                 "sources": {"receipt": current, "definition": SOURCE, "observations": SOURCE}}}
        else:
            raise AssertionError(endpoint)
        return httpx.Response(200, stream=httpx.ByteStream(json.dumps(body).encode()))

    async def run():
        admission = NativeSkillMethodAdmission(NativeSkillMethodIndex(pins), CurrentBinding(), Host())
        execution = NativeSkillMethodExecution(sandbox_adapter, admission, Dispatcher())
        async with httpx.AsyncClient(transport=httpx.MockTransport(request)) as client:
            sources = HttpNativeKpiPlanSources(BINDING, CALLBACK, client)
            return await NativeKpiPlanConsumer(sources, execution).run("design-and-verify", handoff, tool_call_id="dual")

    if change is None:
        result = asyncio.run(run())
        assert result.output_bytes == b'{"difference":1}'
        assert [item[0] for item in dispatches] == ["kpi-design", "data-validation"]
        assert [item[1] for item in dispatches] == ["dual:s162", "dual:s158"]
        assert [check["id"] for check in grants] == ["dual:s162"] * 3 + ["dual:s158"] * 3
        assert proof not in repr(result)
    else:
        with pytest.raises(ToolAuthorityError):
            asyncio.run(run())
        assert [item[0] for item in dispatches] == ([] if change == "invalid-input" else ["kpi-design"])
    if change == "invalid-input":
        assert seen == []
    elif change == "persist-denied":
        assert seen == ["kpi-plan", "kpi-design-receipt"]
    else:
        assert seen == ["kpi-plan", "kpi-design-receipt", "kpi-native-handoff"]
