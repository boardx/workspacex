"""Controlled OpenAI transport, real Python call_skill and exact repository packages."""
import base64
import json
from shutil import which
import subprocess
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from langchain_core.messages import HumanMessage
from langchain_openai import ChatOpenAI

from deep_agent_service.tools import build_tools


def _script(method_path, implementation):
    return f"""```run_script
const fs = require('node:fs');
const path = require('node:path');
const input = process.env.SKILL_SANDBOX_INPUT_DIR;
const output = process.env.SKILL_SANDBOX_OUT_DIR;
const method = require(path.join(input, {json.dumps(method_path)}));
{implementation}
```"""


def test_exact_kpi_packages_emit_current_turn_scripts_for_causal_recompute(tmp_path):
    packs = Path(__file__).resolve().parents[3] / "skills" / "starter-packs"
    candidates = (
        ("work-kpi-design/0.1.0.json", "1.0.1", "scripts/design.cjs"),
        ("work-data-validation/0.2.0.json", "2.0.0", "scripts/recompute.cjs"),
    )
    mounted = []
    design_input = {
        "syntheticOnly": True, "mode": "design-new", "objective": "Reach",
        "reviewCadence": "weekly", "tolerance": 0,
        "parent": {"kpiId": "reach", "name": "Reach", "unit": "people", "grain": "week", "intent": "reach"},
        "children": [{"kpiId": k, "name": k, "unit": "people", "grain": "week", "intent": k}
                     for k in ("north", "south")],
    }
    implementations = [
        f"fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify(method.design({json.dumps(design_input)})));",
        """const design = JSON.parse(fs.readFileSync(path.join(input, 'source.json'), 'utf8'));
const [check] = design.decompositionChecks;
if (check.relation !== 'sum') throw Error('expected a sum definition');
const window = ['2026-11-01', '2026-11-08'];
const rows = [['north', 7], ['south', 11]];
const ref = 'synthetic-observations';
const unit = design.nodes.find(node => node.kpiId === check.parent).unit;
const snapshot = {ref, unit, window, rows, sha256: require('node:crypto').createHash('sha256')
  .update(JSON.stringify([ref, unit, window, rows])).digest('hex')};
const definition = {status: 'synthetic-fixture', ref: check.checkId, unit, window, groups: check.children};
const reports = [18, 19].map(value => method.recompute({
  syntheticOnly: true, definition, snapshot, claim: {definitionRef: check.checkId, value, unit, window},
}));
fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify(reports));""",
    ]
    scripts = []
    for index, (coordinate, expected_version, script_path) in enumerate(candidates):
        [skill] = json.loads((packs / coordinate).read_text())["skills"]
        assert skill["semanticVersion"] == expected_version
        files = skill["files"]
        assert script_path in {file["path"] for file in files}
        markdown = next(file for file in files if file["path"] == "SKILL.md")
        version_id = f"fixture-{skill['stableName']}-{expected_version}"
        mounted.append({"stable_name": skill["stableName"], "name": skill["name"], "version_id": version_id,
                        "content": base64.b64decode(markdown["contentBase64"]).decode(),
                        "package": {"versionId": version_id, "skillId": skill["stableName"], "files": files}})
        directory = Path("skill-packages") / sha256(version_id.encode()).hexdigest()
        scripts.append(_script((directory / script_path).as_posix(), implementations[index]))
        for file in files:
            data = base64.b64decode(file["contentBase64"])
            assert sha256(data).hexdigest() == file["digest"]
            target = tmp_path / str(index) / directory / file["path"]
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)

    requests = []

    class ModelTransport(BaseHTTPRequestHandler):
        def do_POST(self):
            request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            requests.append((self.path, request))
            index = next((i for i, skill in enumerate(mounted)
                          if request["messages"][0]["content"] == skill["content"]), None)
            if self.path != "/v1/chat/completions" or request.get("stream") is not True or index is None:
                self.send_error(400)
                return
            chunk = {"id": "kpi-fixture", "object": "chat.completion.chunk", "created": 1,
                     "model": "kpi-fixture", "choices": [{"index": 0, "finish_reason": "stop",
                         "delta": {"role": "assistant", "content": scripts[index]}}]}
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            self.wfile.write(f"data: {json.dumps(chunk)}\n\ndata: [DONE]\n\n".encode())

    with ThreadingHTTPServer(("127.0.0.1", 0), ModelTransport) as server:
        process = Thread(target=server.serve_forever, daemon=True)
        process.start()
        try:
            model = ChatOpenAI(model="kpi-fixture", api_key="synthetic-only",
                               base_url=f"http://127.0.0.1:{server.server_port}/v1", max_retries=0, timeout=5)
            tool = build_tools(model)[1]
            results = []
            for index, skill in enumerate(mounted):
                deterministic_turn_id = f"wsx-turn:kpi-{index}:user"
                call_id = f"kpi-exact-{index}"
                history = [HumanMessage(content="Run the selected synthetic method.", id=deterministic_turn_id)]
                result = tool.invoke({"name": "call_skill", "type": "tool_call", "id": call_id, "args": {
                    "skill_stable_name": skill["stable_name"], "task": "Fixture with synthetic data only.",
                    "turn_messages": history,
                }}, config={"configurable": {"org_skills": [skill]}})
                assert result.content == scripts[index]
                receipt = result.artifact["wsx_skill_output"]
                assert receipt["turn_id"] == deterministic_turn_id
                assert receipt["tool_call_id"] == call_id
                assert receipt["version_id"] == skill["version_id"]
                assert receipt["output_sha256"] == sha256(result.content.encode()).hexdigest()
                assert receipt["package_sha256"]
                inputs = tmp_path / str(index)
                outputs = tmp_path / f"outputs-{index}"
                outputs.mkdir()
                if index == 1:
                    (inputs / "source.json").write_bytes(results[0])
                subprocess.run([which("node"), "-e", scripts[index].split("\n", 1)[1].removesuffix("\n```")],
                               env={"SKILL_SANDBOX_INPUT_DIR": str(inputs),
                                    "SKILL_SANDBOX_OUT_DIR": str(outputs)}, check=True, timeout=5)
                results.append((outputs / "result.json").read_bytes())
            design = json.loads(results[0])
            reports = json.loads(results[1])
            assert [report["definitionRef"] for report in reports] == [design["decompositionChecks"][0]["checkId"]] * 2
            assert [(r["status"], r["recomputedValue"], r["difference"]) for r in reports] == [
                ("match", 18, 0), ("mismatch", 18, 1),
            ]
        finally:
            server.shutdown()
            process.join(timeout=5)
    assert len(requests) == 2
