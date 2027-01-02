"""Small, open-source LangGraph HTTP runtime used by the production image.

The graph owns checkpoint state through ``DEEP_AGENT_CHECKPOINT_DB``.  This module
only persists control-plane facts (threads, runs and replayable SSE events), so a
process restart never turns an unknown run into a reported success.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from contextlib import AsyncExitStack, suppress
from dataclasses import asdict, dataclass, is_dataclass
from functools import lru_cache
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Protocol
from uuid import uuid4

import threading

import psycopg
from psycopg.rows import dict_row
from langchain.agents.middleware.internal_call_transformer import internal_call_metadata
from deep_agent_service.error_diagnostics import log_private_run_failure


TERMINAL = frozenset({"success", "error", "cancelled", "interrupted"})
GRAPH_IDS = ("Deep Agent", "Guided Research")
STREAM_MODES = frozenset({"values", "updates", "custom", "messages"})


def graph_config(thread_id: str, config: Any = None) -> dict[str, Any]:
    if config is not None and not isinstance(config, dict):
        raise ValueError("INVALID_EXECUTION_CONFIG")
    result = dict(config or {})
    configurable = result.get("configurable")
    if configurable is not None and not isinstance(configurable, dict):
        raise ValueError("INVALID_EXECUTION_CONFIG")
    result["configurable"] = {**(configurable or {}), "thread_id": thread_id}
    return result


def graph_stream_modes(request: dict[str, Any]) -> list[str]:
    """Translate Agent Server's public mode names to CompiledStateGraph modes."""
    requested = request.get("stream_mode", ["values"])
    if isinstance(requested, str):
        requested = [requested]
    if not isinstance(requested, list) or not requested:
        raise ValueError("INVALID_STREAM_MODE")
    modes = ["messages" if mode == "messages-tuple" else mode for mode in requested]
    if any(not isinstance(mode, str) or mode not in STREAM_MODES for mode in modes):
        raise ValueError("INVALID_STREAM_MODE")
    return list(dict.fromkeys(modes))


def credit_failure_projection(error: Exception) -> dict[str, str] | None:
    # Exact local type and stable codes only; never serialize exception text, balances, or provider details.
    from deep_agent_service.model_request_accounting import CreditRuntimeUsageError
    if not isinstance(error, CreditRuntimeUsageError):
        return None
    code = error.payload.get("code")
    if code not in ("credit_required", "credit_accounting_unavailable"):
        return None
    result = {"error": "CreditRuntimeUsageError", "message": code}
    if code == "credit_required" and error.payload.get("ownerType") in ("user", "team") and isinstance(error.payload.get("ownerId"), str) and error.payload["ownerId"]:
        result.update(ownerType=error.payload["ownerType"], ownerId=error.payload["ownerId"])
    if code == "credit_required" and error.payload.get("reason") == "member_monthly_limit":
        result["reason"] = "member_monthly_limit"
    return result


def public_run_error(value: Any) -> Any:
    """The existing durable error column stores only an allowlisted JSON projection.

    Legacy class-only failures remain legacy failures; they do not prove insufficient credit.
    """
    if not isinstance(value, str):
        return value
    try:
        body = json.loads(value)
    except (ValueError, TypeError):
        return value
    if not isinstance(body, dict) or body.get("error") != "CreditRuntimeUsageError" or body.get("message") not in ("credit_required", "credit_accounting_unavailable"):
        return value
    result = {"error": body["error"], "message": body["message"]}
    if body["message"] == "credit_required" and body.get("ownerType") in ("user", "team") and isinstance(body.get("ownerId"), str) and body["ownerId"]:
        result.update(ownerType=body["ownerType"], ownerId=body["ownerId"])
    if body["message"] == "credit_required" and body.get("reason") == "member_monthly_limit":
        result["reason"] = "member_monthly_limit"
    return result


class Ledger(Protocol):
    async def prepare(self) -> None: ...
    async def create_thread(self, thread_id: str, if_exists: str) -> bool: ...
    async def get_thread(self, thread_id: str) -> dict[str, Any] | None: ...
    async def create_run(self, thread_id: str, run_id: str, request: dict[str, Any]) -> None: ...
    async def update_run(self, run_id: str, status: str, error: str | None = None) -> None: ...
    async def get_run(self, thread_id: str, run_id: str) -> dict[str, Any] | None: ...
    async def latest_run(self, thread_id: str) -> dict[str, Any] | None: ...
    async def append_event(self, run_id: str, event: str, data: Any) -> None: ...
    async def append_events(self, run_id: str, items: list[tuple[str, Any]]) -> None: ...
    async def events(self, run_id: str, after: int = 0) -> list[dict[str, Any]]: ...
    async def mark_orphaned(self) -> None: ...
    async def prune_events(self) -> int: ...


class PostgresLedger:
    def __init__(self, dsn: str):
        if not dsn.strip():
            raise RuntimeError("DEEP_AGENT_CHECKPOINT_DB_REQUIRED")
        self._dsn = dsn
        # Hot path (events / run status, hit once per streamed token and every 50 ms by the
        # SSE reader) reuses ONE connection under a lock. A fresh connect per call cost
        # ~300 ms on the single-session PGlite backend, so an 1 800-token canvas answer
        # took 9 minutes to persist after the model had finished in 72 s (Mac实测
        # 2026-09-17, #3716). Rare control-plane calls keep opening their own connection.
        self._hot_lock = threading.Lock()
        self._hot: Any = None

    def _hot_call(self, fn: Callable[[Any], Any]) -> Any:
        with self._hot_lock:
            for attempt in (0, 1):
                if self._hot is None or getattr(self._hot, "closed", False):
                    self._hot = self._connect()
                try:
                    return fn(self._hot)
                except psycopg.OperationalError:
                    # server went away (restart, idle kill): drop and retry exactly once
                    try: self._hot.close()
                    except Exception: pass
                    self._hot = None
                    if attempt: raise

    def _connect(self):
        # Every ledger call opens a fresh connection. On a single-session backend (WorkspaceX
        # Local / PGlite) the connect handshake queues behind whoever is busy, and 5 s was hit
        # in the middle of long canvas runs -> the run ended with "ConnectionTimeout" although
        # nothing was wrong (Mac实测 2026-09-17). Timeout and a bounded retry are configurable;
        # the cloud default stays 5 s / no retry.
        timeout = int(os.environ.get("DEEP_AGENT_PG_CONNECT_TIMEOUT_SECONDS", "5"))
        retries = int(os.environ.get("DEEP_AGENT_PG_CONNECT_RETRIES", "0"))
        attempt = 0
        while True:
            try:
                return psycopg.connect(self._dsn, autocommit=True, row_factory=dict_row, connect_timeout=timeout)
            except psycopg.errors.ConnectionTimeout:
                if attempt >= retries:
                    raise
                attempt += 1

    async def _call(self, operation: Callable[[], Any]) -> Any:
        return await asyncio.to_thread(operation)

    async def prepare(self) -> None:
        def operation():
            with self._connect() as connection:
                connection.execute("""CREATE TABLE IF NOT EXISTS wsx_agent_threads (
                    thread_id text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now())""")
                connection.execute("""CREATE TABLE IF NOT EXISTS wsx_agent_runs (
                    run_id text PRIMARY KEY, thread_id text NOT NULL REFERENCES wsx_agent_threads(thread_id),
                    status text NOT NULL, request jsonb NOT NULL, error text,
                    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())""")
                connection.execute("""CREATE TABLE IF NOT EXISTS wsx_agent_events (
                    run_id text NOT NULL REFERENCES wsx_agent_runs(run_id), sequence bigint GENERATED ALWAYS AS IDENTITY,
                    event text NOT NULL, data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
                    PRIMARY KEY (run_id, sequence))""")
        await self._call(operation)

    async def create_thread(self, thread_id: str, if_exists: str) -> bool:
        def operation():
            with self._connect() as connection:
                row = connection.execute("INSERT INTO wsx_agent_threads(thread_id) VALUES (%s) ON CONFLICT DO NOTHING RETURNING thread_id", (thread_id,)).fetchone()
                if row is None and if_exists != "do_nothing":
                    raise ValueError("THREAD_ALREADY_EXISTS")
                return row is not None
        return await self._call(operation)

    async def get_thread(self, thread_id: str) -> dict[str, Any] | None:
        def operation():
            with self._connect() as connection:
                thread = connection.execute("SELECT thread_id,created_at FROM wsx_agent_threads WHERE thread_id=%s", (thread_id,)).fetchone()
                if thread is None: return None
                run = connection.execute("SELECT status FROM wsx_agent_runs WHERE thread_id=%s ORDER BY created_at DESC LIMIT 1", (thread_id,)).fetchone()
                return {**thread, "status": "interrupted" if run and run["status"] == "interrupted" else "idle", "interrupts": {}}
        return await self._call(operation)

    async def create_run(self, thread_id: str, run_id: str, request: dict[str, Any]) -> None:
        def operation():
            with self._connect() as connection:
                connection.execute("INSERT INTO wsx_agent_runs(run_id,thread_id,status,request) VALUES (%s,%s,'pending',%s::jsonb)", (run_id, thread_id, json.dumps(request)))
        await self._call(operation)

    async def update_run(self, run_id: str, status: str, error: str | None = None) -> None:
        await self._call(lambda: self._hot_call(lambda connection:
            connection.execute("UPDATE wsx_agent_runs SET status=%s,error=%s,updated_at=now() WHERE run_id=%s", (status, error, run_id))))

    async def get_run(self, thread_id: str, run_id: str) -> dict[str, Any] | None:
        return await self._call(lambda: self._hot_call(lambda connection:
            connection.execute("SELECT run_id,thread_id,status,error,created_at,updated_at FROM wsx_agent_runs WHERE thread_id=%s AND run_id=%s", (thread_id, run_id)).fetchone()))

    async def latest_run(self, thread_id: str) -> dict[str, Any] | None:
        def operation():
            with self._connect() as connection:
                return connection.execute("SELECT run_id,thread_id,status,error,created_at,updated_at,COALESCE(request->>'assistant_id','Deep Agent') AS assistant_id,request->'config' AS config FROM wsx_agent_runs WHERE thread_id=%s ORDER BY created_at DESC LIMIT 1", (thread_id,)).fetchone()
        return await self._call(operation)

    async def append_event(self, run_id: str, event: str, data: Any) -> None:
        await self.append_events(run_id, [(event, data)])

    async def append_events(self, run_id: str, items: list[tuple[str, Any]]) -> None:
        """One INSERT for a whole batch (streamed token chunks are batched by the runtime);
        the identity column keeps the order of the VALUES list."""
        if not items:
            return
        params: list[Any] = []
        for event, data in items:
            params.extend((run_id, event, json.dumps(_jsonable(data))))
        sql = "INSERT INTO wsx_agent_events(run_id,event,data) VALUES " + ",".join(["(%s,%s,%s::jsonb)"] * len(items))
        await self._call(lambda: self._hot_call(lambda connection: connection.execute(sql, params)))

    async def events(self, run_id: str, after: int = 0) -> list[dict[str, Any]]:
        """Events with sequence > `after` -- the SSE reader passes the last sequence it sent,
        so a long run is not re-read from row 1 on every 50 ms poll."""
        return await self._call(lambda: self._hot_call(lambda connection: list(connection.execute(
            "SELECT sequence,event,data FROM wsx_agent_events WHERE run_id=%s AND sequence>%s ORDER BY sequence", (run_id, after)).fetchall())))

    async def prune_events(self) -> int:
        """Drop the streamed token chunks of runs that finished long ago.

        Every chunk is a row carrying a ~900-byte `AIMessageChunk` JSON to persist one token;
        one night of local testing left 38 557 rows / 47 MB in `wsx_agent_events`
        (2026-09-22). They exist to replay an SSE stream to a client that reconnects — once a
        run is terminal and older than the retention window, nobody can still be attached, and
        the run's final state lives in the API's own tables and in the LangGraph checkpoint.

        `values` / `updates` / `metadata` events are KEPT: they are the run's audit trail and
        are few. Only `messages` (the per-token chunks) are pruned. Retention comes from
        `DEEP_AGENT_EVENT_RETENTION_HOURS` (default 24; `0` disables pruning entirely).
        """
        hours = float(os.environ.get("DEEP_AGENT_EVENT_RETENTION_HOURS", "24"))
        if hours <= 0:
            return 0

        def operation():
            with self._connect() as connection:
                row = connection.execute(
                    """DELETE FROM wsx_agent_events e
                        USING wsx_agent_runs r
                        WHERE e.run_id = r.run_id
                          AND e.event = 'messages'
                          AND r.status IN ('success','error','cancelled')
                          AND r.updated_at < now() - make_interval(hours => %s)
                        RETURNING 1""",
                    (int(hours),),
                ).fetchall()
                return len(row)
        return await self._call(operation)

    async def mark_orphaned(self) -> None:
        def operation():
            with self._connect() as connection:
                connection.execute("UPDATE wsx_agent_runs SET status='error',error='runtime_restarted',updated_at=now() WHERE status IN ('pending','running')")
        await self._call(operation)


def _jsonable(value: Any) -> Any:
    if hasattr(value, "model_dump"):
        return value.model_dump(mode="json")
    if is_dataclass(value) and not isinstance(value, type):
        return _jsonable(asdict(value))
    if isinstance(value, dict): return {str(key): _jsonable(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)): return [_jsonable(item) for item in value]
    if isinstance(value, (str, int, float, bool)) or value is None: return value
    if isinstance(value, datetime): return value.astimezone(timezone.utc).isoformat()
    return repr(value)


NATIVE_SNAPSHOT_EVENT = "__native_checkpoint_snapshot_v1"


def is_native_config(config: dict[str, Any]) -> bool:
    from deep_agent_service.native_factory import native_config_key
    return native_config_key() in config.get("configurable", {})


def snapshot_projection(snapshot: Any) -> dict[str, Any]:
    """Persist the public state shape while the actual native graph is available."""
    return _jsonable({
        "values": getattr(snapshot, "values", {}),
        "next": list(getattr(snapshot, "next", ()) or ()),
        "tasks": [{"id": getattr(task, "id", None),
                   "interrupts": getattr(task, "interrupts", ())}
                  for task in (getattr(snapshot, "tasks", ()) or ())],
    })


async def enter_graph(stack: AsyncExitStack, candidate: Any) -> Any:
    """Enter per-run native sessions; ordinary compiled graphs need no teardown."""
    if hasattr(candidate, "__aenter__") and hasattr(candidate, "__aexit__"):
        return await stack.enter_async_context(candidate)
    return candidate


@dataclass
class Runtime:
    ledger: Ledger
    graph_loader: Callable[[str, dict[str, Any]], Any]

    def __post_init__(self):
        self.tasks: dict[str, asyncio.Task[None]] = {}
        self._contexts: dict[str, AsyncExitStack] = {}
        self._graphs: dict[str, Any] = {}
        self._closing: dict[str, asyncio.Task[None]] = {}

    def active_graph(self, run_id: str) -> Any | None:
        return self._graphs.get(run_id)

    async def _release_graph(self, run_id: str) -> None:
        self._graphs.pop(run_id, None)
        stack = self._contexts.pop(run_id, None)
        if stack is not None:
            self._closing[run_id] = asyncio.create_task(stack.aclose())
        closing = self._closing.get(run_id)
        if closing is not None:
            # A second cancellation must not interrupt native session cleanup.
            try:
                await asyncio.shield(closing)
            finally:
                if closing.done():
                    self._closing.pop(run_id, None)

    async def start(self) -> None:
        await self.ledger.prepare()
        await self.ledger.mark_orphaned()
        # Bounded growth for a long-lived single-machine install: one night of testing put
        # 47 MB of per-token chunks in the ledger (#3749 R4). Never fatal — a database that
        # will not prune is still a database that serves.
        try:
            pruned = await self.ledger.prune_events()
            if pruned:
                logging.getLogger(__name__).info("pruned %d replayed stream chunks from the event ledger", pruned)
        except Exception:
            logging.getLogger(__name__).warning("event ledger prune skipped", exc_info=True)

    async def stop(self) -> None:
        tasks = list(self.tasks.values())
        for task in tasks: task.cancel()
        if tasks: await asyncio.gather(*tasks, return_exceptions=True)
        for run_id in set(self._contexts) | set(self._closing):
            await self._release_graph(run_id)

    async def create_run(self, thread_id: str, request: dict[str, Any]) -> str:
        if not isinstance(request, dict):
            raise ValueError("INVALID_RUN_REQUEST")
        assistant_id = request.get("assistant_id", "Deep Agent")
        if not isinstance(assistant_id, str) or assistant_id not in GRAPH_IDS:
            raise ValueError("ASSISTANT_NOT_FOUND")
        config = graph_config(thread_id, request.get("config"))
        # Resolve the graph before publishing a run as this thread's latest state.
        # Reuse that instance so validation does not create a second connection.
        stack = AsyncExitStack()
        run_id = str(uuid4())
        try:
            graph = await enter_graph(stack, self.graph_loader(assistant_id, config))
            # Publish the instance before the ledger makes this run visible to
            # state readers. Loading a second native graph remounts its session.
            self._graphs[run_id] = graph
            await self.ledger.create_run(thread_id, run_id, request)
        except BaseException:
            self._graphs.pop(run_id, None)
            await stack.aclose()
            raise
        self._contexts[run_id] = stack
        self.tasks[run_id] = asyncio.create_task(self._execute(run_id, request, graph, config))
        self.tasks[run_id].add_done_callback(lambda _task: self.tasks.pop(run_id, None))
        return run_id

    async def cancel(self, thread_id: str, run_id: str) -> bool:
        row = await self.ledger.get_run(thread_id, run_id)
        if row is None: return False
        task = self.tasks.get(run_id)
        if task:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        await self._release_graph(run_id)
        if row["status"] not in TERMINAL:
            await self.ledger.update_run(run_id, "cancelled")
            await self.ledger.append_event(run_id, "metadata", {"status": "cancelled"})
        return True

    async def _execute(self, run_id: str, request: dict[str, Any], graph: Any, config: dict[str, Any]) -> None:
        try:
            await self.ledger.update_run(run_id, "running")
            payload = request.get("command") if "command" in request else request.get("input", {})
            if "command" in request:
                from langgraph.types import Command
                payload = Command(**payload)
            modes = graph_stream_modes(request)
            emitted_values = False
            # `ainvoke` discards LangGraph's custom channel. Skill audit facts and
            # tool progress live only on that channel, so replay every requested
            # mode through the same durable SSE ledger as terminal state.
            # Token chunks ("messages") are written in batches (see EventBatcher): one row
            # per token was one round trip per token, slower than the model itself.
            batcher = EventBatcher(self.ledger, run_id)
            async for mode, data in graph.astream(payload, config=config, stream_mode=modes):
                if is_internal_model_chunk(mode, data):
                    continue
                await batcher.add(mode, _jsonable(data))
                emitted_values = emitted_values or mode == "values"
            await batcher.flush()
            snapshot = await graph.aget_state(config)
            next_nodes = list(getattr(snapshot, "next", ()) or ())
            status = "interrupted" if next_nodes else "success"
            if is_native_config(config):
                await self.ledger.append_event(run_id, NATIVE_SNAPSHOT_EVENT, snapshot_projection(snapshot))
            if not emitted_values:
                await self.ledger.append_event(run_id, "values", getattr(snapshot, "values", {}))
            await self.ledger.update_run(run_id, status)
            await self.ledger.append_event(run_id, "metadata", {"status": status})
        except asyncio.CancelledError:
            return
        except Exception as error:
            log_private_run_failure(logging.getLogger(__name__), error, run_id)
            if is_native_config(config):
                with suppress(Exception):
                    snapshot = await graph.aget_state(config)
                    await self.ledger.append_event(run_id, NATIVE_SNAPSHOT_EVENT, snapshot_projection(snapshot))
            failure = credit_failure_projection(error)
            # Durable polling and replaying SSE expose the same safe failure after restart.
            await self.ledger.update_run(run_id, "error", json.dumps(failure) if failure else type(error).__name__)
            if failure:
                await self.ledger.append_event(run_id, "error", failure)
            await self.ledger.append_event(run_id, "metadata", {"status": "error"})
        finally:
            await self._release_graph(run_id)


def is_internal_model_chunk(mode: str, data: Any) -> bool:
    """Middleware 内部的模型调用（上下文摘要等）产出的 token 不是给用户看的回答。

    2026-09-27 devapp 实测：长 PPT 任务触发上下文摘要，摘要调用的整段英文
    （"## SESSION INTENT / ARTIFACTS / NEXT STEPS"，含 /workspace 路径、工具名）被当成
    agent 的回答流进聊天正文。langchain 给这类调用打了标记（`internal_call_metadata()`、
    `lc_source="summarization"`），但只有它自己的 `InternalCallTransformer` 认这个标记——
    我们这条 `astream(stream_mode="messages")` 的桥不经过它，于是原样泄出。

    内部标记按**进程内随机 token 全等**比较（库的防伪设计：用户元数据伪造不了），
    不是"有这个键就藏"。
    """
    if mode != "messages" or not isinstance(data, (tuple, list)) or len(data) != 2:
        return False
    metadata = data[1] if isinstance(data[1], dict) else {}
    marker = internal_call_metadata()
    if any(metadata.get(key) == value for key, value in marker.items()):
        return True
    return metadata.get("lc_source") == "summarization"


class EventBatcher:
    """Coalesces streamed "messages" chunks into one ledger write.

    Flush points: any non-chunk event (order between modes must hold), `max_items` chunks,
    or `max_age_s` since the first buffered chunk -- so the SSE reader still sees tokens
    within ~0.15 s while the database sees ~1/30 of the rows.
    """

    def __init__(self, ledger: Ledger, run_id: str, max_items: int = 32, max_age_s: float = 0.15):
        self._ledger, self._run_id, self._max_items, self._max_age_s = ledger, run_id, max_items, max_age_s
        self._buffer: list[tuple[str, Any]] = []
        self._since: float | None = None

    async def add(self, mode: str, data: Any) -> None:
        if mode != "messages":
            await self.flush()
            await self._ledger.append_events(self._run_id, [(mode, data)])
            return
        now = time.monotonic()
        self._buffer.append((mode, data))
        self._since = self._since if self._since is not None else now
        if len(self._buffer) >= self._max_items or now - self._since >= self._max_age_s:
            await self.flush()

    async def flush(self) -> None:
        if not self._buffer:
            return
        pending, self._buffer, self._since = self._buffer, [], None
        await self._ledger.append_events(self._run_id, pending)


@lru_cache(maxsize=1)
def _self_hosted_research_graph():
    from deep_agent_service.guided_research_graph import create_guided_research_graph
    from deep_agent_service.harness import build_checkpointer
    from deep_agent_service.postgres_checkpointer import FixedNamespaceCheckpointSaver
    saver = build_checkpointer()
    if saver is None:
        raise RuntimeError("self-hosted research requires a checkpoint database")
    return create_guided_research_graph(
        checkpointer=FixedNamespaceCheckpointSaver(saver, "guided-research:v1")
    )


def production_graph_loader(graph_id: str, config: dict[str, Any]):
    if graph_id == "Deep Agent":
        from deep_agent_service.graph_selector import select_graph
        return select_graph(config)
    if graph_id == "Guided Research":
        return _self_hosted_research_graph()
    raise ValueError("ASSISTANT_NOT_FOUND")


def production_runtime() -> Runtime:
    dsn = os.environ.get("DEEP_AGENT_CHECKPOINT_DB") or os.environ.get("DATABASE_URI", "")
    return Runtime(PostgresLedger(dsn), production_graph_loader)
