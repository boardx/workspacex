import asyncio
import subprocess
import sys
from dataclasses import dataclass
from textwrap import dedent

import httpx
import pytest

from deep_agent_service.http_app import create_app
from deep_agent_service.self_hosted_runtime import PostgresLedger, Runtime


@pytest.fixture
def anyio_backend(): return "asyncio"


class MemoryLedger:
    def __init__(self): self.threads, self.runs, self.recorded = {}, {}, {}
    async def prepare(self): pass
    async def mark_orphaned(self):
        for run in self.runs.values():
            if run["status"] in ("pending", "running"): run.update(status="error", error="runtime_restarted")
    async def create_thread(self, thread_id, if_exists):
        if thread_id in self.threads:
            if if_exists != "do_nothing": raise ValueError()
            return False
        self.threads[thread_id] = {"thread_id": thread_id, "status": "idle", "interrupts": {}}
        return True
    async def get_thread(self, thread_id): return self.threads.get(thread_id)
    async def create_run(self, thread_id, run_id, request): self.runs[run_id] = {"run_id": run_id, "thread_id": thread_id, "status": "pending", "error": None, "assistant_id": request.get("assistant_id", "Deep Agent"), "config": request.get("config")}
    async def update_run(self, run_id, status, error=None): self.runs[run_id].update(status=status, error=error)
    async def get_run(self, thread_id, run_id):
        row = self.runs.get(run_id)
        return row if row and row["thread_id"] == thread_id else None
    async def latest_run(self, thread_id):
        rows = [row for row in self.runs.values() if row["thread_id"] == thread_id]
        return rows[-1] if rows else None
    async def append_events(self, run_id, items):
        for event, data in items: await self.append_event(run_id, event, data)
    async def append_event(self, run_id, event, data):
        rows = self.recorded.setdefault(run_id, [])
        rows.append({"sequence": len(rows) + 1, "event": event, "data": data})
    async def events(self, run_id, after=0): return [e for e in self.recorded.get(run_id, []) if e.get("sequence", 0) > after]


@dataclass
class Snapshot:
    values: dict
    next: tuple = ()


class FakeGraph:
    def __init__(self): self.values = {"messages": [{"type": "ai", "content": "done"}]}
    async def ainvoke(self, payload, config):
        assert config["configurable"]["thread_id"]
        return self.values
    async def astream(self, payload, config, stream_mode):
        await self.ainvoke(payload, config)
        for event in ():
            yield event
    async def aget_state(self, config): return Snapshot(self.values)


class CustomStreamGraph(FakeGraph):
    async def astream(self, payload, config, stream_mode):
        assert stream_mode == ["messages", "updates", "custom"]
        yield "custom", {"type": "skill_activity", "version": 1, "fact": {
            "contractVersion": 1, "factId": "fact-1", "skillId": "skill-1",
            "skillStableName": "pdf-create", "skillVersion": "v1",
            "packageDigest": "a" * 64, "stage": "body_read",
            "readPath": "/skills/pdf-create/SKILL.md",
        }}
        self.values = {"messages": [{"type": "ai", "content": "streamed"}]}


@pytest.mark.anyio
async def test_runtime_replays_requested_custom_stream_events_before_terminal_values():
    graph, ledger = CustomStreamGraph(), MemoryLedger()
    runtime = Runtime(ledger, lambda _assistant, _config: graph)
    app = create_app(runtime)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://runtime") as client:
            await client.post("/threads", json={"thread_id": "skill-stream"})
            created = await client.post("/threads/skill-stream/runs", json={
                "assistant_id": "Deep Agent", "input": {"messages": []},
                "stream_mode": ["messages-tuple", "updates", "custom"],
            })
            run_id = created.json()["run_id"]
            await asyncio.gather(*list(runtime.tasks.values()))
            stream = await client.get(f"/threads/skill-stream/runs/{run_id}/stream")
            assert "event: custom" in stream.text
            assert '"type": "skill_activity"' in stream.text
            assert stream.text.index("event: custom") < stream.text.index("event: values")


@pytest.mark.anyio
async def test_open_runtime_contract_health_assistant_thread_run_state_and_stream():
    graph, ledger = FakeGraph(), MemoryLedger()
    runtime = Runtime(ledger, lambda _assistant, _config: graph)
    app = create_app(runtime)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://runtime") as client:
            assert (await client.get("/healthz")).json()["ok"] is True
            assistants = (await client.post("/assistants/search", json={"graph_id": "Deep Agent"})).json()
            assert assistants == [{"assistant_id": "Deep Agent", "graph_id": "Deep Agent"}]
            assert (await client.post("/threads", json={"thread_id": "t-1"})).json() == {"thread_id": "t-1"}
            duplicate = await client.post("/threads", json={"thread_id": "t-1"})
            assert duplicate.status_code == 409
            run_id = (await client.post("/threads/t-1/runs", json={"assistant_id": "Deep Agent", "input": {"messages": []}})).json()["run_id"]
            for _ in range(50):
                run = (await client.get(f"/threads/t-1/runs/{run_id}")).json()
                if run["status"] == "success": break
                await asyncio.sleep(0.01)
            assert run["status"] == "success"
            assert (await client.get("/threads/t-1/state")).json()["values"] == graph.values
            assert (await client.get("/threads/t-1/state")).json()["metadata"]["run_id"] == run_id
            stream = await client.get(f"/threads/t-1/runs/{run_id}/stream")
            assert "event: values" in stream.text and '"status": "success"' in stream.text


@pytest.mark.anyio
async def test_known_empty_thread_has_canonical_state_without_loading_a_graph():
    ledger = MemoryLedger()
    loads = []

    def reject_graph_load(*args):
        loads.append(args)
        raise AssertionError("an empty thread has no run graph to restore")

    app = create_app(Runtime(ledger, reject_graph_load))
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://runtime") as client:
            assert (await client.post("/threads", json={"thread_id": "empty"})).status_code == 200
            state = await client.get("/threads/empty/state")
            assert state.status_code == 200
            assert state.json() == {"values": {"messages": []}, "next": [], "tasks": [], "metadata": {}}
            thread = await client.get("/threads/empty")
            assert thread.status_code == 200
            assert thread.json()["status"] == "idle"
            assert (await client.get("/threads/unknown/state")).status_code == 404
            assert (await client.get("/threads/unknown")).status_code == 404
            assert loads == []


def test_graph_canvas_contract_loads_with_a_windows_ansi_default():
    program = dedent("""
        from pathlib import Path

        original_read_text = Path.read_text

        def read_using_windows_default(path, encoding=None, *args, **kwargs):
            if path.name == "standard_canvas_schema.json" and encoding is None:
                encoding = "cp1252"
            return original_read_text(path, encoding, *args, **kwargs)

        Path.read_text = read_using_windows_default

        from deep_agent_service.native_factory import standard_canvas_tools
        assert standard_canvas_tools(), "the bundled canvas contract must load"
    """)
    completed = subprocess.run([sys.executable, "-c", program], capture_output=True, timeout=30)
    assert completed.returncode == 0, completed.stderr.decode("utf-8", errors="replace")


@pytest.mark.anyio
async def test_graph_decoding_error_returns_an_internal_server_error():
    ledger = MemoryLedger()

    def graph_load_error(*_args):
        raise UnicodeDecodeError("cp1252", b"\x8f", 0, 1, "invalid canvas schema encoding")

    app = create_app(Runtime(ledger, graph_load_error))
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transport, base_url="http://runtime") as client:
            await client.post("/threads", json={"thread_id": "graph-read"})
            assert (await client.post("/threads/graph-read/runs", json={"assistant_id": "missing"})).status_code == 404
            assert (await client.post("/threads/graph-read/runs", json={"assistant_id": "Deep Agent"})).status_code == 500
            assert ledger.runs == {}


@pytest.mark.anyio
async def test_cancel_is_idempotent_and_restart_fails_unknown_inflight_run():
    ledger = MemoryLedger()
    await ledger.create_thread("t", "reject")
    await ledger.create_run("t", "orphan", {})
    await Runtime(ledger, lambda *_: FakeGraph()).start()
    assert (await ledger.get_run("t", "orphan"))["error"] == "runtime_restarted"

    class WaitingGraph(FakeGraph):
        async def ainvoke(self, payload, config): await asyncio.Event().wait()
    runtime = Runtime(ledger, lambda *_: WaitingGraph())
    run_id = await runtime.create_run("t", {"assistant_id": "Deep Agent", "input": {}})
    await asyncio.sleep(0)
    assert await runtime.cancel("t", run_id) is True
    assert await runtime.cancel("t", run_id) is True
    assert (await ledger.get_run("t", run_id))["status"] == "cancelled"
    assert runtime.active_graph(run_id) is None


@pytest.mark.anyio
async def test_postgres_ledger_prepares_durable_tables_and_fails_orphaned_runs(monkeypatch):
    statements = []

    class Connection:
        def __enter__(self): return self
        def __exit__(self, *_args): pass
        def execute(self, statement, _parameters=()):
            statements.append(" ".join(statement.split()))
            return self

    ledger = PostgresLedger("postgresql://runtime@example.invalid/agent")
    monkeypatch.setattr(ledger, "_connect", lambda: Connection())
    await ledger.prepare()
    await ledger.mark_orphaned()
    assert any("CREATE TABLE IF NOT EXISTS wsx_agent_threads" in sql for sql in statements)
    assert any("CREATE TABLE IF NOT EXISTS wsx_agent_runs" in sql for sql in statements)
    assert any("CREATE TABLE IF NOT EXISTS wsx_agent_events" in sql for sql in statements)
    assert any("runtime_restarted" in sql and "pending" in sql and "running" in sql for sql in statements)


def test_postgres_ledger_and_image_do_not_accept_missing_runtime_database():
    with pytest.raises(RuntimeError, match="DEEP_AGENT_CHECKPOINT_DB_REQUIRED"):
        PostgresLedger("")


@pytest.mark.anyio
@pytest.mark.parametrize("interrupted", [False, True])
async def test_research_http_state_and_interrupts_follow_persisted_assistant_after_restart(interrupted):
    from types import SimpleNamespace

    deep, research, ledger = FakeGraph(), FakeGraph(), MemoryLedger()
    research.values = {"topic": "synthetic research"}
    async def research_state(_config):
        return SimpleNamespace(values=research.values, next=("confirm",) if interrupted else (),
            tasks=(SimpleNamespace(id="research-confirm", interrupts=({"value": "confirm research"},)),) if interrupted else ())
    research.aget_state = research_state
    loaded = []
    def load(assistant, _config):
        loaded.append(assistant)
        return {"Deep Agent": deep, "Guided Research": research}[assistant]
    runtime = Runtime(ledger, load)
    app = create_app(runtime)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://runtime") as client:
            await client.post("/threads", json={"thread_id": "shared"})
            for assistant in ("Deep Agent", "Guided Research"):
                response = await client.post("/threads/shared/runs", json={"assistant_id": assistant, "input": {}})
                run_id = response.json()["run_id"]
                await asyncio.gather(*list(runtime.tasks.values()))
            assert (await ledger.get_run("shared", run_id))["status"] == ("interrupted" if interrupted else "success")
    # New runtime instance must use the durable run identity, not an in-memory map.
    restarted = create_app(Runtime(ledger, load))
    async with restarted.router.lifespan_context(restarted):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=restarted), base_url="http://runtime") as client:
            loaded.clear()
            state = (await client.get("/threads/shared/state")).json()
            assert state["values"] == research.values
            assert state["metadata"]["run_id"] == run_id
            thread = (await client.get("/threads/shared")).json()
            assert bool(thread["interrupts"]) is interrupted
            assert loaded == ["Guided Research", "Guided Research"]


@pytest.mark.anyio
@pytest.mark.parametrize("invalid", ["unknown", "", None, 42, [], {}])
async def test_invalid_assistant_cannot_replace_a_valid_threads_latest_run(invalid):
    ledger, graph = MemoryLedger(), FakeGraph()
    runtime = Runtime(ledger, lambda *_: graph)
    app = create_app(runtime)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://runtime") as client:
            await client.post("/threads", json={"thread_id": "valid"})
            valid = await client.post("/threads/valid/runs", json={"assistant_id": "Guided Research", "input": {}})
            await asyncio.gather(*list(runtime.tasks.values()))
            response = await client.post("/threads/valid/runs", json={"assistant_id": invalid, "input": {}})
            assert response.status_code == 404
            assert len(ledger.runs) == 1
            state = (await client.get("/threads/valid/state")).json()
            assert state["metadata"]["run_id"] == valid.json()["run_id"]
            assert state["values"] == graph.values


@pytest.mark.anyio
async def test_execution_route_is_validated_before_persist_and_restored_for_state_reads():
    ledger, graph = MemoryLedger(), FakeGraph()
    seen = []
    def load(assistant, config):
        mode = config["configurable"].get("execution-mode")
        if mode != "text-only": raise ValueError("invalid execution route")
        seen.append((assistant, mode))
        return graph
    runtime = Runtime(ledger, load)
    app = create_app(runtime)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://runtime") as client:
            await client.post("/threads", json={"thread_id": "restricted"})
            config = {"configurable": {"execution-mode": "text-only"}}
            response = await client.post("/threads/restricted/runs", json={"assistant_id": "Deep Agent", "config": config, "input": {}})
            await asyncio.gather(*list(runtime.tasks.values()))
            run_id = response.json()["run_id"]
            assert seen == [("Deep Agent", "text-only")]
            assert (await client.get("/threads/restricted/state")).json()["values"] == graph.values
            invalid = await client.post("/threads/restricted/runs", json={"assistant_id": "Deep Agent", "config": {"configurable": {"execution-mode": "unknown"}}})
            assert invalid.status_code == 404
            assert len(ledger.runs) == 1
            assert (await client.get("/threads/restricted/state")).json()["metadata"]["run_id"] == run_id

@pytest.mark.anyio
async def test_state_poll_reuses_active_native_graph_without_remounting_session():
    from contextlib import asynccontextmanager
    from deep_agent_service.native_factory import native_config_key
    started, finish = asyncio.Event(), asyncio.Event()
    loads, closed = [], []
    class ActiveGraph(FakeGraph):
        async def astream(self, payload, config, stream_mode):
            self.values = {"messages": [{"type": "ai", "content": "fresh progress"}]}
            started.set()
            await finish.wait()
            for event in ():
                yield event
    graph = ActiveGraph()
    @asynccontextmanager
    async def loader(*_):
        loads.append(True)
        # A second native graph would verify mounted packages via another adapter
        # competing for the very same session's exclusive execution slot.
        if len(loads) > 1:
            raise RuntimeError("duplicate native session mount")
        try:
            yield graph
        finally:
            closed.append(True)
    runtime = Runtime(MemoryLedger(), loader)
    app = create_app(runtime)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://runtime") as client:
            await client.post('/threads', json={'thread_id': 'active-native'})
            created = await client.post('/threads/active-native/runs', json={'input': {}, 'config': {'configurable': {
                native_config_key(): {'bindingId': '12345678-1234-4234-8234-123456789012', 'profile': 'native-v1', 'policy': 'native-v1'}
            }}})
            run_id = created.json()['run_id']
            await started.wait()
            try:
                responses = await asyncio.gather(*[client.get('/threads/active-native/state') for _ in range(4)])
                assert all(r.status_code == 200 and r.json()['values'] == graph.values for r in responses)
                assert len(loads) == 1 and not closed
            finally:
                finish.set()
                await asyncio.gather(*list(runtime.tasks.values()))
            assert closed == [True]
            assert runtime.active_graph(run_id) is None
            # Terminal projection remains readable after releasing the client.
            assert (await client.get('/threads/active-native/state')).json()['values'] == graph.values
            assert len(loads) == 1

@pytest.mark.anyio
async def test_native_resume_state_uses_new_run_and_releases_both_instances():
    from contextlib import asynccontextmanager
    from langgraph.types import Command
    from deep_agent_service.native_factory import native_config_key
    started, finish = asyncio.Event(), asyncio.Event()
    loads, closed = [], []
    class ResumeGraph(FakeGraph):
        def __init__(self, index): self.index = index; self.values = {'messages': [{'type': 'ai', 'content': str(index)}]}
        async def astream(self, payload, config, stream_mode):
            if self.index == 1:
                assert isinstance(payload, Command)
                started.set()
                await finish.wait()
            for event in ():
                yield event
        async def aget_state(self, config):
            return Snapshot(self.values, ('tools',) if self.index == 0 else ())
    @asynccontextmanager
    async def loader(*_):
        index = len(loads); loads.append(index)
        try: yield ResumeGraph(index)
        finally: closed.append(index)
    runtime = Runtime(MemoryLedger(), loader)
    app = create_app(runtime)
    config = {'configurable': {native_config_key(): {'bindingId': '12345678-1234-4234-8234-123456789012', 'profile': 'native-v1', 'policy': 'native-v1'}}}
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://runtime') as client:
            await client.post('/threads', json={'thread_id': 'resume-native'})
            first = (await client.post('/threads/resume-native/runs', json={'input': {}, 'config': config})).json()['run_id']
            await asyncio.gather(*list(runtime.tasks.values()))
            assert runtime.active_graph(first) is None and closed == [0]
            assert (await client.get('/threads/resume-native/state')).json()['next'] == ['tools']
            second = (await client.post('/threads/resume-native/runs', json={'command': {'resume': {'decisions': []}}, 'config': config})).json()['run_id']
            await started.wait()
            try:
                state = (await client.get('/threads/resume-native/state')).json()
                assert state['metadata']['run_id'] == second
                assert state['values']['messages'][0]['content'] == '1'
                assert loads == [0, 1]
            finally:
                finish.set()
                await asyncio.gather(*list(runtime.tasks.values()))
            assert closed == [0, 1] and runtime.active_graph(second) is None

@pytest.mark.anyio
async def test_graph_registration_precedes_publication_and_rolls_back_on_failure():
    from contextlib import asynccontextmanager
    closed = []
    graph = FakeGraph()
    class FailingLedger(MemoryLedger):
        async def create_run(self, thread_id, run_id, request):
            assert runtime.active_graph(run_id) is graph
            raise RuntimeError('ledger rejected publication')
    @asynccontextmanager
    async def loader(*_):
        try: yield graph
        finally: closed.append(True)
    runtime = Runtime(FailingLedger(), loader)
    with pytest.raises(RuntimeError, match='ledger rejected publication'):
        await runtime.create_run('thread', {'input': {}})
    assert runtime._graphs == {} and closed == [True]

@pytest.mark.anyio
@pytest.mark.parametrize('code,reason', [('credit_required', None), ('credit_required', 'member_monthly_limit'), ('credit_accounting_unavailable', None)])
async def test_credit_refusal_survives_stream_poll_and_runtime_restart_without_private_details(code, reason):
    from deep_agent_service.model_request_accounting import CreditRuntimeUsageError
    payload = {'code': code, 'ownerType': 'user', 'ownerId': 'owned-user', 'secret': 'never-export'}
    if reason: payload['reason'] = reason
    class RefusedGraph(FakeGraph):
        async def ainvoke(self, payload, config):
            raise CreditRuntimeUsageError(globals_payload)
    globals_payload = payload
    ledger = MemoryLedger()
    runtime = Runtime(ledger, lambda *_: RefusedGraph())
    app = create_app(runtime)
    expected = {'error': 'CreditRuntimeUsageError', 'message': code}
    if code == 'credit_required': expected.update(ownerType='user', ownerId='owned-user')
    if reason: expected['reason'] = reason
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://runtime') as client:
            await client.post('/threads', json={'thread_id': 'credit-refusal'})
            created = await client.post('/threads/credit-refusal/runs', json={'input': {}})
            run_id = created.json()['run_id']
            await asyncio.gather(*list(runtime.tasks.values()))
            path = f'/threads/credit-refusal/runs/{run_id}'
            polled = await client.get(path)
            assert polled.json()['error'] == expected
            stream = await client.get(path + '/stream')
            assert 'event: error' in stream.text
            assert 'never-export' not in stream.text + polled.text
    restarted = create_app(Runtime(ledger, lambda *_: RefusedGraph()))
    async with restarted.router.lifespan_context(restarted):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=restarted), base_url='http://runtime') as client:
            assert (await client.get(path)).json()['error'] == expected

def test_credit_projection_requires_real_type_and_only_decodes_allowlisted_durable_codes():
    import json
    from deep_agent_service.self_hosted_runtime import credit_failure_projection, public_run_error
    from deep_agent_service.model_request_accounting import CreditRuntimeUsageError
    FakeCreditError = type('CreditRuntimeUsageError', (RuntimeError,), {})
    assert credit_failure_projection(FakeCreditError('credit_required')) is None
    assert credit_failure_projection(RuntimeError('credit_required')) is None
    assert credit_failure_projection(CreditRuntimeUsageError({'code': 'provider_secret'})) is None
    assert public_run_error('CreditRuntimeUsageError') == 'CreditRuntimeUsageError'
    encoded = json.dumps({'error': 'CreditRuntimeUsageError', 'message': 'credit_required', 'ownerId': 'owned-user', 'reason': 'provider_secret'})
    assert public_run_error(encoded) == {'error': 'CreditRuntimeUsageError', 'message': 'credit_required'}
    invalid = json.dumps({'error': 'ValueError', 'message': 'credit_required'})
    assert public_run_error(invalid) == invalid


@pytest.mark.anyio
async def test_errored_native_run_persists_snapshot_projection_without_reloading_closed_session():
    """#8935：原生图以异常终止并释放 active_graph 后，GET /threads/:id/state 应直接消费持久化的
    NATIVE_SNAPSHOT_EVENT，而不是二次调用 graph_loader 重挂载已关闭的沙箱会话。"""
    from contextlib import asynccontextmanager
    from deep_agent_service.native_factory import native_config_key

    loads, closed = [], []

    class ErroredNativeGraph(FakeGraph):
        def __init__(self):
            self.values = {'messages': [{'type': 'ai', 'content': '', 'tool_calls': [{'id': 'tc-1', 'name': 'execute', 'args': {}}]}]}

        async def astream(self, payload, config, stream_mode):
            if False:
                yield
            raise RuntimeError('invariant failure')

    @asynccontextmanager
    async def loader(*_):
        if loads:
            raise AssertionError('terminal state read after native error must not reload native session')
        loads.append(1)
        try:
            yield ErroredNativeGraph()
        finally:
            closed.append(True)

    runtime = Runtime(MemoryLedger(), loader)
    app = create_app(runtime)
    config = {'configurable': {native_config_key(): {'bindingId': '12345678-1234-4234-8234-123456789012', 'profile': 'native-v1', 'policy': 'native-v1'}}}
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://runtime') as client:
            await client.post('/threads', json={'thread_id': 'errored-native'})
            created = await client.post('/threads/errored-native/runs', json={'input': {}, 'config': config})
            run_id = created.json()['run_id']
            await asyncio.gather(*list(runtime.tasks.values()))
            assert closed == [True]
            assert runtime.active_graph(run_id) is None
            run = (await client.get(f'/threads/errored-native/runs/{run_id}')).json()
            assert run['status'] == 'error'
            state = await client.get('/threads/errored-native/state')
            assert state.status_code == 200
            assert len(state.json()['values']['messages']) == 1
            assert len(loads) == 1
