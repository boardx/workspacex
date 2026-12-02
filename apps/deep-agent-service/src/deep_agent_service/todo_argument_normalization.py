"""Decode only the known double-encoded planning list before tool validation.

Some model responses encode ``write_todos.todos`` as JSON text. Persist a real
list in the AIMessage so tool dispatch, authority, HITL and observers all see
the same arguments. The upstream tool still validates every todo/status.
"""
import json
from dataclasses import replace

from langchain.agents.middleware import AgentMiddleware
from langchain_core.messages import AIMessage

MAX_ENCODED_TODOS = 64 * 1024


def normalize_todo_message(message):
    if not isinstance(message, AIMessage):
        return message
    calls = []
    changed = False
    for call in message.tool_calls:
        args = call.get("args")
        value = args.get("todos") if isinstance(args, dict) else None
        if call.get("name") == "write_todos" and isinstance(value, str) and len(value) <= MAX_ENCODED_TODOS:
            try:
                decoded = json.loads(value)
            except (ValueError, RecursionError):
                decoded = None
            if isinstance(decoded, list):
                call = {**call, "args": {**args, "todos": decoded}}
                changed = True
        calls.append(call)
    return message.model_copy(update={"tool_calls": calls}) if changed else message


def normalize_todo_response(response):
    if isinstance(response, AIMessage):
        return normalize_todo_message(response)
    result = [normalize_todo_message(message) for message in response.result]
    return replace(response, result=result) if any(a is not b for a, b in zip(result, response.result)) else response


class TodoArgumentNormalizationMiddleware(AgentMiddleware):
    def wrap_model_call(self, request, handler):
        return normalize_todo_response(handler(request))

    async def awrap_model_call(self, request, handler):
        return normalize_todo_response(await handler(request))
