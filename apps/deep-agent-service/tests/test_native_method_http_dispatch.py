import asyncio
import json

import httpx
import pytest

from deep_agent_service.native_method_http_dispatch import HttpNativeMethodDispatcher, HttpNativeMethodProofIssuer
from deep_agent_service.native_skill_method_execution import NativeMethodInvocation
from deep_agent_service.native_skill_method_index import NativeSkillMethodIndex
from deep_agent_service.native_tool_authority import ToolAuthorityError
from deep_agent_service.sandbox_backend import HttpSessionSandbox

from test_native_skill_method_index import pin

SESSION = "11111111-1111-4111-8111-111111111111"
BINDING = "22222222-2222-4222-8222-222222222222"
PROOF = "controlled." + "A" * 43


@pytest.mark.parametrize("change", [None, "different-session", "different-method"])
def test_private_typed_dispatch_transports_proof_and_refuses_unbound_responses(change):
    method = NativeSkillMethodIndex([pin()]).resolve("report", "exact-v1", "make-report")
    invocation = NativeMethodInvocation(SESSION, "same-turn-call", method, b'{"groups":[7,11]}')
    issued = []
    dispatched = []

    def issue(req):
        body = json.loads(req.content)
        issued.append(body)
        assert req.url.path == f"/internal/native-sessions/{BINDING}/method-proof"
        assert req.headers["x-deep-agent-internal-key"] == "controlled-key"
        assert body["toolCallId"] == invocation.tool_call_id
        response = {"proof": PROOF, "sessionId": BINDING if change == "different-session" else SESSION,
                    "executionId": body["executionId"]}
        return httpx.Response(200, stream=httpx.ByteStream(json.dumps(response).encode()))

    def execute(req):
        body = json.loads(req.content)
        dispatched.append(body)
        assert req.url.path == f"/sessions/{SESSION}/method-executions"
        assert req.headers["authorization"] == "Bearer " + "a" * 64
        assert "x-deep-agent-internal-key" not in req.headers and "command" not in body
        assert body["admissionProof"] == PROOF
        identity = {**issued[0]["method"], "executionId": body["executionId"]}
        if change == "different-method":
            identity["methodId"] = "foreign-method"
        return httpx.Response(200, json={"executionId": body["executionId"], "method": identity,
                             "output": '{"total":18}', "exitCode": 0, "truncated": False,
                             "timedOut": False, "cancelled": False})

    async def check():
        async with httpx.AsyncClient(transport=httpx.MockTransport(issue)) as issuer_http:
            with httpx.Client(transport=httpx.MockTransport(execute), base_url="http://sandbox") as sandbox_http:
                issuer = HttpNativeMethodProofIssuer(BINDING, {"base_url": "http://gateway", "key": "controlled-key",
                    "org_id": "org", "run_id": "run", "attempt_id": "run:1", "lease_epoch": 1}, issuer_http)
                sandbox = HttpSessionSandbox(SESSION, "a" * 64, sandbox_http)
                return await HttpNativeMethodDispatcher(sandbox, issuer).dispatch(invocation)

    if change is None:
        result = asyncio.run(check())
        assert result.invocation == invocation
        assert result.complete and result.exit_code == 0 and result.output_bytes == b'{"total":18}'
        assert len(dispatched) == 1
    else:
        with pytest.raises(ToolAuthorityError):
            asyncio.run(check())
        assert len(dispatched) == (0 if change == "different-session" else 1)
