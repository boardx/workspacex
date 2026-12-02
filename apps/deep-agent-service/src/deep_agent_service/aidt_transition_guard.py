"""Make the current AIDT graph transition authoritative for the native reply."""

import json

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware.types import ModelResponse
from langchain_core.messages import AIMessage, ToolMessage
from langgraph.config import get_config

_TOOL_NAME = "wx_aidt_transition"


def _current_receipt(messages, runtime):
    config = getattr(runtime, "config", None) or get_config()
    run_id = config.get("configurable", {}).get("run_control_callback", {}).get("run_id")
    if not run_id:
        return None
    calls = {
        call.get("id"): call.get("name")
        for message in messages
        for call in (getattr(message, "tool_calls", None) or [])
    }
    for message in reversed(messages):
        if not isinstance(message, ToolMessage) or message.name != _TOOL_NAME:
            continue
        if message.status != "success" or calls.get(message.tool_call_id) != _TOOL_NAME:
            continue
        try:
            result = json.loads(message.content) if isinstance(message.content, str) else message.content
        except (ValueError, TypeError):
            continue
        if isinstance(result, dict) and result.get("applied") is True and result.get("runId") == run_id:
            return result
    return None


def _pending_round_reply(request):
    receipt = _current_receipt(request.messages, request.runtime)
    state = receipt.get("state") if receipt else None
    round_state = state.get("round") if isinstance(state, dict) else None
    if not isinstance(round_state, dict):
        return None

    phase = round_state.get("phase")
    if phase == "choosing":
        text = "你想让 AI 推理补充缺少的信息，还是用现有信息直接结束？请在下方选择。"
    elif phase == "review" and round_state.get("mode") == "infer":
        text = "请核对下方摘要和 AI 推测。确认后才会结束本轮，也可以继续补充。"
    elif phase == "review":
        text = "请核对下方摘要。确认后才会结束本轮，也可以继续补充。"
    else:
        return None

    return ModelResponse(result=[AIMessage(content=text)])


class AidtTransitionRequired(AgentMiddleware):
    # Stop before invoking the model again. Replacing the final message in
    # after_model would leave any misleading text already streamed to Chat.
    def wrap_model_call(self, request, handler):
        return _pending_round_reply(request) or handler(request)

    async def awrap_model_call(self, request, handler):
        return _pending_round_reply(request) or await handler(request)

    def after_model(self, state, runtime):
        messages = state.get("messages", [])
        if messages and getattr(messages[-1], "tool_calls", None):
            return None
        if _current_receipt(messages, runtime) is None:
            raise RuntimeError("AIDT transition required before final response")
        return None
