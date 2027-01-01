"""Fault injection for the release dependency. Real HTTP/Docker are tested on Linux."""
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import Mock, patch

spec = importlib.util.spec_from_file_location(
    'lk', Path(__file__).parents[1] / 'scripts/unified-release-livekit.py')
lk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lk)


def result(data='', code=0):
    return subprocess.CompletedProcess([], code, data.encode(), b'private Docker diagnostics')


class LiveKitFailures(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        (root / 'config').mkdir()
        self.run = Mock()
        self.worker = lk.Service(root, '/usr/bin/docker', self.run, Mock())
        self.config = self.worker.config
        self.managed = result(json.dumps({'Names': lk.NAME, 'Labels': lk.LABEL + '=v1',
                                         'ID': 'a' * 64, 'Image': lk.IMAGE}))
        for name, value in [('ready', False), ('port_available', True)]:
            mocked = patch.object(lk, name, return_value=value)
            setattr(self, name, mocked.start())
            self.addCleanup(mocked.stop)

    def test_docker_error_is_not_an_empty_inventory(self):
        self.run.return_value = result(code=1)
        with self.assertRaisesRegex(ValueError, '^LIVEKIT_DOCKER_FAILED$'):
            self.worker.ensure()
        self.run.assert_called_once()
        self.assertFalse(self.config.exists())

    def test_install_failure_or_timeout_preserves_credentials_for_retry(self):
        self.run.side_effect = [result(), result(code=1), result(), subprocess.TimeoutExpired('docker', 180)]
        with self.assertRaisesRegex(ValueError, '^LIVEKIT_INSTALL_FAILED$'):
            self.worker.ensure()
        original = self.config.read_bytes()
        with self.assertRaisesRegex(ValueError, '^LIVEKIT_DOCKER_TIMEOUT$'):
            self.worker.ensure()
        self.assertTrue(original == self.config.read_bytes())
        key, secret = self.worker.credentials
        for args, kwargs in self.run.call_args_list:
            self.assertFalse(key in str(args) or secret in str(args))
            self.assertLessEqual(kwargs['timeout'], 180)

    def test_existing_unhealthy_server_or_name_conflict_is_never_taken_over(self):
        for name, image in [(lk.NAME, 'some-app'), ('existing', 'livekit/livekit-server:old')]:
            self.run.return_value = result(json.dumps({'Names': name, 'Labels': '', 'Image': image}))
            with self.assertRaisesRegex(ValueError, 'EXISTING_UNAVAILABLE'):
                self.worker.ensure()
        self.assertEqual(self.run.call_count, 2)
        self.assertFalse(self.config.exists())

    def test_managed_container_with_wrong_image_is_not_started(self):
        self.run.side_effect = [self.managed, result('\n'.join(map(json.dumps, [
            'another-image', {lk.LABEL: 'v1'}, 'exited', [], {}])))]
        with self.assertRaisesRegex(ValueError, 'CONTAINER_CONFLICT'):
            self.worker.ensure()
        self.assertEqual(self.run.call_count, 2)

    def test_missing_or_invalid_config_is_never_regenerated_for_existing_container(self):
        self.run.return_value = self.managed
        with patch.object(self.worker, 'inspect', return_value='exited'):
            with self.assertRaisesRegex(ValueError, 'CONFIG_INVALID'):
                self.worker.ensure()
            self.assertFalse(self.config.exists())
            self.config.parent.mkdir()
            self.config.write_text('private invalid content')
            with self.assertRaisesRegex(ValueError, '^LIVEKIT_CONFIG_INVALID$'):
                self.worker.ensure()
            self.assertEqual(self.config.read_text(), 'private invalid content')
        self.assertEqual(self.run.call_count, 2)

    def test_unready_instance_times_out_then_recovers_without_restart(self):
        self.worker.load_config(create=True)
        self.run.return_value = self.managed
        with patch.object(self.worker, 'inspect', return_value='running'):
            with patch.object(lk.time, 'monotonic', side_effect=[0, 31]):
                with self.assertRaisesRegex(ValueError, 'NOT_READY'):
                    self.worker.ensure()
            self.ready.side_effect = [False, True]
            with patch.object(lk.time, 'sleep') as sleep:
                self.assertEqual(self.worker.ensure(), 'reused')
                sleep.assert_called_once()
        self.assertEqual(self.run.call_count, 2)
