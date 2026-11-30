"""Verify that the compiled graph stops before model HTTP without a gateway run owner."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import sys
from threading import Thread


def test_compiled_graph_does_not_call_transport_without_run_owner(tmp_path):
    contacted = []

    class ControlledModel(BaseHTTPRequestHandler):
        def do_POST(self):
            contacted.append(self.path)
            self.send_error(500)

    with ThreadingHTTPServer(("127.0.0.1", 0), ControlledModel) as server:
        process = Thread(target=server.serve_forever, daemon=True)
        process.start()
        try:
            result = subprocess.run([sys.executable, "-c", """
import asyncio
from langchain_core.messages import HumanMessage
from deep_agent_service.graph_selector import select_graph

async def main():
    graph = select_graph({})
    await graph.ainvoke({"messages": [HumanMessage(content="Summarize synthetic KPI notes", id="wsx-turn:probe:user")]})

asyncio.run(main())
"""], env={
                "PYTHONPATH": str(Path(__file__).resolve().parents[1] / "src"),
                "KERNEL_MODEL_BASE_URL": f"http://127.0.0.1:{server.server_port}/v1",
                "KERNEL_MODEL_API_KEY": "synthetic-only",
                "KERNEL_MODEL_ID": "gpt-4.1",
                "KERNEL_MODEL_MAX_OUTPUT_TOKENS": "1024",
                "DEEP_AGENT_USAGE_SPOOL_DIR": str(tmp_path),
            }, capture_output=True, text=True, timeout=20)
        finally:
            server.shutdown()
            process.join(timeout=5)

    assert result.returncode != 0
    assert "usage_ownership_unconfigured" in result.stderr, result.stderr
    assert contacted == []
