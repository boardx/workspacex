import importlib.util
import json
import unittest
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("runtime", HERE / "devapp-runtime-check.py")
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)
ROW = dict(provider="bailian", model="qwen-image-3.0", imageSchedule="empty",
           application="ok", pricingBasis="ok", catalog="not-configured", writer="not-configured")


class Probe(unittest.TestCase):
    def test_fixed_target_and_read_only_queries(self):
        cid = "a"*64
        with patch.object(runtime, "call", side_effect=[cid, json.dumps(ROW), cid]) as call:
            self.assertEqual(runtime.check(), ROW)
            self.assertIn("label=com.docker.compose.project=workspacex-image", call.call_args_list[0].args[0])
            self.assertIn("label=com.docker.compose.service=api", call.call_args_list[0].args[0])
            command, script = call.call_args_list[1].args
            self.assertEqual(command[:4], ["docker", "exec", "-i", cid])
            self.assertIn("REPEATABLE READ READ ONLY", script)
            self.assertNotIn("migrationConfig(", script)
            self.assertNotIn("generateImage(", script)

    def test_unexpected_output_is_not_reported(self):
        for row in [{}, dict(ROW, model="arbitrary data"), dict(ROW, message="private"),
                    dict(ROW, catalog="private"), dict(ROW, ownerFunction=1)]:
            with self.assertRaises(ValueError):
                runtime.sanitize(row)

    def test_rejects_ambiguous_or_changed_containers(self):
        for ids in [[], ["a"*64, "b"*64]]:
            with patch.object(runtime, "call", return_value="\n".join(ids)), self.assertRaises(ValueError):
                runtime.check()
        with patch.object(runtime, "call", side_effect=["a"*64, json.dumps(ROW), "b"*64]), self.assertRaises(ValueError):
            runtime.check()


maintenance_spec = importlib.util.spec_from_file_location("maintenance", HERE / "devapp-runtime-maintenance.py")
maintenance = importlib.util.module_from_spec(maintenance_spec)
maintenance_spec.loader.exec_module(maintenance)


class Maintenance(unittest.TestCase):
    def setUp(self):
        self.env = dict(RUNNER_NAME="devapp-x64", GITHUB_REPOSITORY="boardx/workspacex", GITHUB_EVENT_NAME="workflow_dispatch",
                        GITHUB_SHA="a"*40, GITHUB_ACTOR="operator", GITHUB_TRIGGERING_ACTOR="operator",
                        GITHUB_RUN_ID="1234", RUNTIME_ACTION="catalog-dry-run")

    def test_no_implicit_or_unreviewed_write(self):
        for target in ("catalog", "prices"):
            env = dict(self.env, RUNTIME_ACTION=target+"-apply")
            for change in [{}, {"RUNTIME_EXPECTED": "bad"}, {"RUNTIME_ACTION": "arbitrary"},
                           {"GITHUB_TRIGGERING_ACTOR": "someone", "RUNTIME_EXPECTED": "a"*64},
                           {"GITHUB_EVENT_NAME": "pull_request", "RUNTIME_EXPECTED": "a"*64},
                           {"RUNNER_NAME": "another-host", "RUNTIME_EXPECTED": "a"*64},
                           {"GITHUB_REPOSITORY": "a/fork", "RUNTIME_EXPECTED": "a"*64}]:
                with self.assertRaises(ValueError):
                    maintenance.inputs(dict(env, **change))
            self.assertEqual(maintenance.inputs(dict(env, RUNTIME_EXPECTED="a"*64))["expected"], "a"*64)
            self.assertEqual(maintenance.inputs(dict(self.env, RUNTIME_ACTION=target+"-dry-run"))["expected"], "")

    def test_rejects_private_data(self):
        row = dict(status="ok", committed=False, snapshot="f"*64)
        self.assertEqual(maintenance.receipt(row), row)
        for data in (dict(row, error="server text"), dict(row, committed="true"),
                     dict(row, snapshot="private"), dict(row, catalogError="arbitrary")):
            with self.assertRaises(ValueError):
                maintenance.receipt(data)

    def test_runtime_script_is_fixed_and_syntax_valid(self):
        import subprocess
        script = (maintenance.API / "scripts/provision-platform-org-catalog.mjs").read_text() + "\n"
        script += (HERE / "devapp-runtime-maintenance.mjs").read_text()
        self.assertIn("SET LOCAL ROLE app_billing_tariff_writer", script)
        self.assertIn("repository.activate(actorId, { expectedRevision: null", script)
        for token in ("SET ROLE app_rw", "ALTER ROLE", "CREATE ROLE", "INSERT INTO credit_", "generateImage("):
            self.assertNotIn(token, script)
        subprocess.run(["node", "--input-type=module", "--check"], input=script, text=True, check=True)

    def test_wrong_deployment_never_calls_maintenance(self):
        from unittest.mock import MagicMock
        site = MagicMock()
        site.__enter__.return_value.geturl.return_value = "https://devapp.boardx.us/.well-known/workspacex-deployment"
        site.__enter__.return_value.read.return_value = '{"deploymentMarker":"' + 'c'*40 + '"}'
        with patch.dict(maintenance.os.environ, self.env), patch.object(maintenance.probe, "api_id", return_value="d"*64), \
                patch.object(maintenance.probe, "call", return_value="b"*40), \
                patch.object(maintenance.urllib.request, "urlopen", return_value=site), \
                patch.object(maintenance.probe.subprocess, "run") as execute, self.assertRaises(ValueError):
            maintenance.run()
        execute.assert_not_called()


if __name__ == "__main__":
    unittest.main()
