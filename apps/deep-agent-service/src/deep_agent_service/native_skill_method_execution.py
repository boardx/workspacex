"""Private native Skill method dispatch and successful-output receipt boundary."""
from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from hashlib import sha256
from typing import Protocol
from uuid import UUID

from .native_skill_method_admission import NativeSkillMethodAdmission
from .native_skill_method_index import MountedSkillMethod
from .native_tool_authority import ToolAuthorityError
from .sandbox_backend import HttpSessionSandbox

_MAX_OUTPUT_BYTES = 1024 * 1024


@dataclass(frozen=True)
class NativeMethodInvocation:
    session_id: str
    tool_call_id: str
    method: MountedSkillMethod
    input_bytes: bytes


@dataclass(frozen=True)
class NativeMethodDispatchResult:
    execution_id: str
    invocation: NativeMethodInvocation
    output_bytes: bytes
    exit_code: int | None
    complete: bool
    admission_proof: str | None = field(default=None, repr=False, compare=False)


class NativeMethodDispatcher(Protocol):
    """Trusted session transport must bind the invocation before submission and return its exact result."""

    async def dispatch(self, invocation: NativeMethodInvocation) -> NativeMethodDispatchResult: ...


@dataclass(frozen=True)
class NativeMethodExecutionReceipt:
    sandbox_session_id: str
    sandbox_execution_id: str
    tool_call_id: str
    method: MountedSkillMethod
    input_sha256: str
    output_sha256: str
    output_size: int


@dataclass(frozen=True)
class NativeMethodOutput:
    receipt: NativeMethodExecutionReceipt
    output_bytes: bytes
    # Transient, private authority for the existing protected persistence call.
    admission_proof: str | None = field(default=None, repr=False, compare=False)


class NativeSkillMethodExecution:
    def __init__(self, sandbox: HttpSessionSandbox, admission: NativeSkillMethodAdmission,
                 dispatcher: NativeMethodDispatcher | None = None):
        self._sandbox = sandbox
        self._admission = admission
        self._dispatcher = dispatcher

    async def run(self, stable_name: str, version_id: str, method_id: str, *,
                  tool_call_id: str, input_bytes: bytes) -> NativeMethodOutput:
        if self._dispatcher is None:
            raise ToolAuthorityError("Trusted native skill method dispatch unavailable")

        async def admitted():
            return await self._admission.check(stable_name, version_id, method_id,
                                               tool_call_id=tool_call_id, input_bytes=input_bytes)

        method = await admitted()
        files = await asyncio.to_thread(self._sandbox.download_files, [method.script_path])
        if len(files) != 1:
            raise ToolAuthorityError("Exact mounted native skill script unavailable")
        script = files[0]
        if (script.path != method.script_path or script.error or not isinstance(script.content, bytes)
                or sha256(script.content).hexdigest() != method.script_sha256):
            raise ToolAuthorityError("Exact mounted native skill script unavailable")

        if await admitted() != method:
            raise ToolAuthorityError("Native skill method admission changed before dispatch")
        invocation = NativeMethodInvocation(self._sandbox.id, tool_call_id, method, input_bytes)
        # Never retry: a lost response may follow execution.
        result = await self._dispatcher.dispatch(invocation)
        if (not isinstance(result, NativeMethodDispatchResult) or result.invocation != invocation
                or result.complete is not True or type(result.exit_code) is not int or result.exit_code != 0
                or not isinstance(result.output_bytes, bytes) or not 0 < len(result.output_bytes) <= _MAX_OUTPUT_BYTES):
            raise ToolAuthorityError("Native skill method did not produce a verified complete result")
        try:
            execution_id = str(UUID(result.execution_id))
        except (TypeError, ValueError, AttributeError):
            raise ToolAuthorityError("Native skill method execution identity unavailable") from None
        if result.execution_id != execution_id:
            raise ToolAuthorityError("Native skill method execution identity unavailable")
        if await admitted() != method:
            raise ToolAuthorityError("Native skill method admission changed before output delivery")
        return NativeMethodOutput(
            NativeMethodExecutionReceipt(self._sandbox.id, execution_id, tool_call_id, method, sha256(input_bytes).hexdigest(),
                                         sha256(result.output_bytes).hexdigest(), len(result.output_bytes)),
            result.output_bytes, result.admission_proof,
        )
