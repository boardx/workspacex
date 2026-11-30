"""Private exact method admission. A successful check does not dispatch or publish."""
from __future__ import annotations

from hashlib import sha256

from .native_skill_method_index import MountedSkillMethod, NativeSkillMethodIndex
from .native_tool_authority import ToolAuthorityError

_CHECK = "wx_check_skill_method"


class NativeSkillMethodAdmission:
    def __init__(self, index: NativeSkillMethodIndex, binding_guard, authority):
        self._index = index
        self._binding_guard = binding_guard
        self._authority = authority

    async def check(self, stable_name: str, version_id: str, method_id: str, *,
                    tool_call_id: str, input_bytes: bytes) -> MountedSkillMethod:
        method = self._index.resolve(stable_name, version_id, method_id)
        if (method is None or self._binding_guard is None
                or not tool_call_id or len(tool_call_id) > 160
                or not isinstance(input_bytes, bytes) or len(input_bytes) > 1024 * 1024):
            raise ToolAuthorityError("Native skill method is unavailable for this invocation")
        await self._binding_guard.acheck()
        arguments = {
            "stableName": stable_name, "versionId": version_id, "methodId": method_id,
            "packageSha256": method.package_sha256, "scriptSha256": method.script_sha256,
            "inputSha256": sha256(input_bytes).hexdigest(),
        }
        result = await self._authority.acheck({"name": _CHECK, "id": tool_call_id, "args": arguments})
        # A generic success or a differently scoped echo cannot admit a method.
        if not isinstance(result, dict) or result.get("allowed") is not True or result.get("nativeMethod") != {**arguments, "toolCallId": tool_call_id}:
            raise ToolAuthorityError("Native skill method entitlement not confirmed")
        await self._binding_guard.acheck()
        return method
