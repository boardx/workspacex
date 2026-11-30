import asyncio
from dataclasses import replace
from hashlib import sha256

import pytest

from deep_agent_service.native_skill_method_admission import NativeSkillMethodAdmission
from deep_agent_service.native_skill_method_execution import NativeMethodDispatchResult, NativeSkillMethodExecution
from deep_agent_service.native_skill_method_index import NativeSkillMethodIndex
from deep_agent_service.native_tool_authority import ToolAuthorityError

from test_native_graph import sandbox
from test_native_skill_method_admission import CurrentBinding, Host
from test_native_skill_method_index import pin

EXECUTION_ID = "92c4ab64-cf7d-4a85-9750-348e8f1aa3f3"
CALL = "synthetic-call"
INPUT = b'{"groups":[7,11]}'
OUTPUT = b'{"total":18}'


class ControlledDispatcher:
    """Test double for the typed sandbox protocol, never claims actual execution."""

    def __init__(self, change=None):
        self.calls = []
        self.change = change or (lambda result: result)

    async def dispatch(self, invocation):
        self.calls.append(invocation)
        return self.change(NativeMethodDispatchResult(EXECUTION_ID, invocation, OUTPUT, 0, True))


def fixture(dispatcher, *, corrupt=False, response=None):
    pinned = pin()
    adapter = sandbox([pinned], corrupt=corrupt)
    binding = CurrentBinding()
    host = Host(response or (lambda args: {"allowed": True, "nativeMethod": {**args, "toolCallId": CALL}}))
    admission = NativeSkillMethodAdmission(NativeSkillMethodIndex([pinned]), binding, host)
    return adapter, host, NativeSkillMethodExecution(adapter, admission, dispatcher)


def run(executor):
    return asyncio.run(executor.run("report", "exact-v1", "make-report", tool_call_id=CALL, input_bytes=INPUT))


def test_exact_read_back_script_and_complete_bound_result_yield_receipt():
    dispatch = ControlledDispatcher()
    adapter, host, executor = fixture(dispatch)
    output = run(executor)
    [invocation] = dispatch.calls
    assert len(host.calls) == 3
    assert invocation.input_bytes == INPUT
    assert output.output_bytes == OUTPUT
    assert output.receipt.sandbox_session_id == adapter.id
    assert output.receipt.sandbox_execution_id == EXECUTION_ID
    assert output.receipt.tool_call_id == CALL
    assert output.receipt.method == invocation.method
    assert output.receipt.input_sha256 == sha256(INPUT).hexdigest()
    assert output.receipt.output_sha256 == sha256(OUTPUT).hexdigest()
    assert output.receipt.output_size == len(OUTPUT)


def test_fails_closed_without_dispatch_or_when_readback_bytes_do_not_match():
    _, host, executor = fixture(None)
    with pytest.raises(ToolAuthorityError, match="dispatch unavailable"):
        run(executor)
    assert host.calls == []

    dispatch = ControlledDispatcher()
    _, host, executor = fixture(dispatch, corrupt=True)
    with pytest.raises(ToolAuthorityError, match="mounted native skill script unavailable"):
        run(executor)
    assert dispatch.calls == []
    assert len(host.calls) == 1


@pytest.mark.parametrize("change", [
    lambda result: replace(result, complete=False),
    lambda result: replace(result, exit_code=None),
    lambda result: replace(result, exit_code=1),
    lambda result: replace(result, execution_id="not-an-execution"),
    lambda result: replace(result, invocation=replace(result.invocation, input_bytes=b"different")),
])
def test_invalid_result_is_neither_retried_nor_admitted(change):
    dispatch = ControlledDispatcher(change)
    _, host, executor = fixture(dispatch)
    with pytest.raises(ToolAuthorityError):
        run(executor)
    assert len(dispatch.calls) == 1
    assert len(host.calls) == 2


def test_authorization_revoked_after_dispatch_refuses_the_output():
    outcomes = iter([True, True, False])

    def reply(args):
        return {"allowed": next(outcomes), "nativeMethod": {**args, "toolCallId": CALL}}

    dispatch = ControlledDispatcher()
    _, host, executor = fixture(dispatch, response=reply)
    with pytest.raises(ToolAuthorityError, match="entitlement not confirmed"):
        run(executor)
    assert len(dispatch.calls) == 1
    assert len(host.calls) == 3
