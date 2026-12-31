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

    def test_probe_cannot_write_or_select_a_maintenance_action(self):
        workflow = (HERE.parents[2] / ".github/workflows/devapp-probe.yml").read_text()
        job = workflow.split("  runtime-check:", 1)[1].split("  asr-credit-repair:", 1)[0]
        self.assertIn("inputs.target_environment == 'devapp'", job)
        self.assertIn("inputs.asr_repair_action == 'none'", job)
        self.assertNotIn("runtime_action", workflow)
        self.assertNotIn("runtime-maintenance", workflow)
        self.assertNotIn("provision-platform-org-catalog", job)
        self.assertNotIn("app_platform_org_catalog_reader", (HERE / 'devapp-runtime-check.mjs').read_text())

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


if __name__ == "__main__":
    unittest.main()
