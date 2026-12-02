"""A JSON-encoded todo list must reach the real upstream planning tool once."""
import asyncio
import json

import pytest
from deepagents import create_deep_agent
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage, HumanMessage, ToolMessage

from deep_agent_service.harness import build_middleware


class PlannerModel(GenericFakeChatModel):
    def bind_tools(self, tools, **kwargs):
        names = [getattr(tool, "name", None) or (tool.get("function", {}).get("name") if isinstance(tool, dict) else None) for tool in tools]
        if "GraderResponse" in names:
            return PlannerModel(messages=iter([AIMessage(content="", tool_calls=[{
                "id": "grade", "name": "GraderResponse", "args": {
                    "result": "satisfied", "explanation": "Test grader", "criteria": []},
            }])]))
        return self


@pytest.mark.parametrize("asynchronous", [False, True])
def test_serialized_todos_update_real_graph_state_without_repair_loop(asynchronous):
    todos = [{"content": "Publish the final PDF artifact", "status": "completed"}]
    call = AIMessage(content="", tool_calls=[{
        "id": "finish-plan", "name": "write_todos", "args": {"todos": json.dumps(todos)},
    }])
    model = PlannerModel(messages=iter([call, AIMessage(content="Done")]))
    graph = create_deep_agent(model=model, middleware=build_middleware(model))
    initial = {"messages": [HumanMessage(content="hello")]}
    config = {"configurable": {"task_auto_classify": False}}
    result = asyncio.run(graph.ainvoke(initial, config)) if asynchronous else graph.invoke(initial, config)
    outcome = next(message for message in result["messages"] if isinstance(message, ToolMessage) and message.tool_call_id == "finish-plan")
    assert outcome.status == "success", outcome.content
    assert result["todos"] == todos
    saved = next(message for message in result["messages"] if isinstance(message, AIMessage) and message.tool_calls)
    assert saved.tool_calls[0]["args"]["todos"] == todos
    assert isinstance(call.tool_calls[0]["args"]["todos"], str), "Do not mutate provider-owned messages"


@pytest.mark.parametrize("value", ["not json", '{"content":"x"}', '"text"', "null", "[" * 1500, " " * 65537])
def test_invalid_or_oversized_encoded_values_are_not_repaired(value):
    from deep_agent_service.todo_argument_normalization import normalize_todo_message
    message = AIMessage(content="", tool_calls=[{"id": "invalid", "name": "write_todos", "args": {"todos": value}}])
    assert normalize_todo_message(message) is message


def test_only_known_argument_changes_and_response_metadata_is_preserved():
    from langchain.agents.middleware.types import ModelResponse
    from deep_agent_service.todo_argument_normalization import normalize_todo_response
    todos = [{"content": "Finish", "status": "completed"}]
    other = {"id": "other", "name": "other_tool", "args": {"todos": json.dumps(todos)}}
    message = AIMessage(content="Finalizing", id="message-id", response_metadata={"model": "test"}, tool_calls=[
        other, {"id": "plan", "name": "write_todos", "args": {"todos": json.dumps(todos)}},
    ])
    response = ModelResponse(result=[message], structured_response={"result": "keep"})
    normalized = normalize_todo_response(response)
    assert normalized.structured_response == response.structured_response
    saved = normalized.result[0]
    assert saved.id == message.id and saved.content == message.content
    assert saved.response_metadata == message.response_metadata
    assert saved.tool_calls[0] == message.tool_calls[0]
    assert saved.tool_calls[1] == {**message.tool_calls[1], "args": {"todos": todos}}
    assert normalize_todo_response(normalized) is normalized


def test_decoded_invalid_status_still_fails_upstream_validation():
    call = AIMessage(content="", tool_calls=[{"id": "invalid-status", "name": "write_todos", "args": {
        "todos": json.dumps([{"content": "Finish", "status": "invented-status"}]),
    }}])
    model = PlannerModel(messages=iter([call, AIMessage(content="Done")]))
    graph = create_deep_agent(model=model, middleware=build_middleware(model))
    result = graph.invoke({"messages": [HumanMessage(content="hello")]}, {"configurable": {"task_auto_classify": False}})
    outcome = next(message for message in result["messages"] if isinstance(message, ToolMessage))
    assert outcome.status == "error" and "invented-status" in outcome.content
    assert not result.get("todos")


@pytest.mark.parametrize("asynchronous", [False, True])
def test_native_publish_then_serialized_plan_finishes_without_republishing(asynchronous):
    import httpx
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    from threading import Thread
    from uuid import uuid4
    from deep_agent_service.native_artifact_publish import artifact_publish_tool
    from deep_agent_service.native_graph import create_native_graph
    from deep_agent_service.sandbox_backend import HttpSessionSandbox

    published, authorized = [], []
    receipt = {"publishId": str(uuid4()), "status": "staged", "sha256": "a" * 64, "sizeBytes": 3}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["content-length"])))
            if self.path.endswith("/interjections/poll"):
                result = {"interjections": [], "cancelRequested": False, "pauseRequested": False}
            else:
                assert self.path.endswith("/native-artifacts/stage")
                published.append(body)
                result = receipt
            self.send_response(200)
            self.end_headers()
            self.wfile.write(json.dumps(result).encode())

        def log_message(self, *_):
            pass

    class Authority:
        def check(self, call):
            authorized.append(call)

        async def acheck(self, call):
            self.check(call)

    def no_sandbox_call(request):
        raise AssertionError("Finalizing a published artifact must not execute sandbox commands")

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    client = httpx.Client(transport=httpx.MockTransport(no_sandbox_call), base_url="http://sandbox")
    adapter = HttpSessionSandbox(str(uuid4()), "a" * 64, client)
    todos = [{"content": "Publish the final PDF artifact", "status": "completed"}]
    args = {"workspacePath": "/workspace/report.pdf", "title": "report.pdf", "mediaType": "application/pdf", "idempotencyKey": "final"}
    model = PlannerModel(messages=iter([
        AIMessage(content="", tool_calls=[{"id": "publish", "name": "wx_artifact_publish", "args": args}]),
        AIMessage(content="", tool_calls=[{"id": "finish-plan", "name": "write_todos", "args": {"todos": json.dumps(todos)}}]),
        AIMessage(content="The report is ready."),
    ]))
    config = {"configurable": {"task_auto_classify": False, "native_runtime": {"bindingId": str(uuid4())},
        "run_control_callback": {"base_url": f"http://127.0.0.1:{server.server_port}", "key": "test-only",
            "org_id": "org", "run_id": "run", "attempt_id": "attempt", "lease_epoch": 1}}}
    try:
        graph = create_native_graph(model, sandbox=adapter, pinned_skills=[], tool_authority=Authority(), interrupt_on={}, tools=[artifact_publish_tool()])
        value = {"messages": [HumanMessage(content="hello")]}
        result = asyncio.run(graph.ainvoke(value, config)) if asynchronous else graph.invoke(value, config)
        outcomes = [message for message in result["messages"] if isinstance(message, ToolMessage)]
        assert [(message.tool_call_id, message.status) for message in outcomes] == [("publish", "success"), ("finish-plan", "success")]
        assert len(published) == 1 and published[0]["toolArgs"] == args
        assert next(call for call in authorized if call["name"] == "write_todos")["args"]["todos"] == todos
        assert result["todos"] == todos
        assert result["messages"][-1].content == "The report is ready."
    finally:
        client.close()
        server.shutdown()
        server.server_close()
        thread.join()
