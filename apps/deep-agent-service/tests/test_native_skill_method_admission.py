import asyncio
from hashlib import sha256

import pytest

from deep_agent_service.native_skill_method_admission import NativeSkillMethodAdmission
from deep_agent_service.native_skill_method_index import NativeSkillMethodIndex
from deep_agent_service.native_tool_authority import ToolAuthorityError

from test_native_skill_method_index import pin


class CurrentBinding:
    def __init__(self):
        self.calls = 0

    async def acheck(self):
        self.calls += 1


class Host:
    def __init__(self, response):
        self.response = response
        self.calls = []

    async def acheck(self, call):
        self.calls.append(call)
        return self.response(call["args"])


def check(admission, version_id="exact-v1"):
    return asyncio.run(admission.check("report", version_id, "make-report", tool_call_id="call-2", input_bytes=b"{}"))


def test_host_checks_exact_invocation_between_current_binding_checks():
    binding = CurrentBinding()
    host = Host(lambda args: {"allowed": True, "nativeMethod": {**args, "toolCallId": "call-2"}})
    method = check(NativeSkillMethodAdmission(NativeSkillMethodIndex([pin()]), binding, host))
    assert host.calls == [{
        "name": "wx_check_skill_method", "id": "call-2", "args": {
            "stableName": "report", "versionId": "exact-v1", "methodId": "make-report",
            "packageSha256": method.package_sha256, "scriptSha256": method.script_sha256,
            "inputSha256": sha256(b"{}").hexdigest(),
        },
    }]
    assert binding.calls == 2


def test_missing_pin_or_binding_and_generic_or_mismatched_host_approval_fail_closed():
    index = NativeSkillMethodIndex([pin()])
    for reply in [
        lambda args: {"allowed": True},
        lambda args: {"allowed": False},
        lambda args: {"allowed": True, "nativeMethod": {**args, "toolCallId": "call-2", "methodId": "another"}},
        lambda args: {"allowed": True, "nativeMethod": {**args, "toolCallId": "other-call"}},
    ]:
        host = Host(reply)
        binding = CurrentBinding()
        with pytest.raises(ToolAuthorityError, match="entitlement not confirmed"):
            check(NativeSkillMethodAdmission(index, binding, host))
        assert binding.calls == 1
        assert len(host.calls) == 1
    host = Host(lambda args: {"allowed": True, "nativeMethod": {**args, "toolCallId": "call-2"}})
    with pytest.raises(ToolAuthorityError, match="unavailable"):
        check(NativeSkillMethodAdmission(index, CurrentBinding(), host), "old-version")
    with pytest.raises(ToolAuthorityError, match="unavailable"):
        check(NativeSkillMethodAdmission(index, None, host))
    assert host.calls == []
