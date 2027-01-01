"""Opt-in smoke test for a disposable Linux runner with an empty local Docker daemon."""
import http.client
import http.server
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import time
import unittest


spec = importlib.util.spec_from_file_location(
    'host', Path(__file__).parents[1] / 'scripts/unified-release-host.py')
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)
lk = host.livekit


def docker(*args):
    return subprocess.check_output(
        ['/usr/bin/docker', *args], env={'PATH': '/usr/bin:/bin'}, timeout=45, text=True).strip()


def ids():
    return docker('container', 'ls', '--all', '--no-trunc', '--quiet').splitlines()


def inspect(identifier):
    return json.loads(docker('container', 'inspect', identifier))[0]


class OtherService(http.server.BaseHTTPRequestHandler):
    """Intentionally answers OK on /, but has no LiveKit API."""
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'OK')

    def log_message(self, *_):
        pass


@unittest.skipUnless(os.environ.get('WSX_RUN_LIVEKIT_TEST') == '1', 'disposable runner only')
class LiveKitDocker(unittest.TestCase):
    def setUp(self):
        self.assertEqual(os.geteuid(), 0)
        self.assertFalse(ids(), 'Refusing to use a shared Docker host')
        self.assertTrue(lk.port_available(), 'Local LiveKit port already in use')
        directory = tempfile.TemporaryDirectory(dir='/root')
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        (self.root / 'config').mkdir(mode=0o700)
        self.config = self.root / 'config/livekit/livekit.yaml'
        self.addCleanup(self.remove_owned)

    def owned_mount(self, row):
        return next((m for m in row['Mounts'] if m['Type'] == 'bind'
                     and m['Source'] == str(self.config) and m['Destination'] == lk.TARGET), None)

    def remove_owned(self):
        # Never remove by name, including when a failed "docker run" left a container.
        for identifier in ids():
            if self.owned_mount(inspect(identifier)):
                docker('rm', '--force', identifier)

    def ensure(self, action):
        worker = host.Host({}, self.root, self.root)
        self.assertEqual(worker.ensure_livekit(), action)
        worker.check_livekit()
        [identifier] = ids()
        row = inspect(identifier)
        self.assertTrue(row['State']['Running'])
        mount = self.owned_mount(row)
        self.assertIsNotNone(mount)
        self.assertFalse(mount['RW'])
        self.assertEqual(row['HostConfig']['PortBindings'],
                         {'7880/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '7880'}]})
        return identifier, row['State']['StartedAt']

    def assert_api(self):
        [(key, secret)] = json.loads(self.config.read_bytes())['keys'].items()
        for token, status in [(None, 401), (lk.room_list_token(key, secret), 200)]:
            connection = http.client.HTTPConnection('127.0.0.1', 7880, timeout=3)
            try:
                headers = {'Content-Type': 'application/json'}
                if token:
                    headers['Authorization'] = 'Bearer ' + token
                connection.request('POST', '/twirp/livekit.RoomService/ListRooms', b'{}', headers)
                response = connection.getresponse()
                self.assertEqual(response.status, status)
                data = json.load(response)
                if token:
                    self.assertEqual(data.get('rooms', []), [])
                else:
                    self.assertEqual(data.get('code'), 'unauthenticated')
            finally:
                connection.close()

    def test_release_lifecycle(self):
        first = self.ensure('created')
        self.assertEqual(inspect(first[0])['Name'], '/' + lk.NAME)
        self.assertEqual(self.config.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.config.parent.stat().st_mode & 0o777, 0o700)
        original = self.config.read_bytes()
        self.assert_api()
        self.assertEqual(self.ensure('reused'), first)
        docker('stop', '--time', '5', first[0])
        self.assertEqual(self.ensure('started')[0], first[0])
        self.remove_owned()
        self.assertNotEqual(self.ensure('created')[0], first[0])
        self.assertTrue(self.config.read_bytes() == original, 'Credentials changed on reinstall')
        self.assert_api()
        self.remove_owned()

        # An operator-provided instance must survive without being taken over.
        external = docker('run', '--detach', '--pull=never', '--publish', '127.0.0.1:7880:7880/tcp',
                          '--mount', f'type=bind,source={self.config},target={lk.TARGET},readonly',
                          lk.IMAGE, '--config', lk.TARGET)
        deadline = time.monotonic() + 30
        while not lk.ready():
            self.assertLess(time.monotonic(), deadline, 'External LiveKit did not become ready')
            time.sleep(0.5)
        self.assert_api()
        started = inspect(external)['State']['StartedAt']
        self.assertEqual(self.ensure('reused'), (external, started))
        self.assertTrue(self.config.read_bytes() == original, 'External configuration changed')
        self.remove_owned()

        with http.server.ThreadingHTTPServer(('127.0.0.1', 7880), OtherService) as other:
            thread = threading.Thread(target=other.serve_forever, daemon=True)
            thread.start()
            try:
                with self.assertRaisesRegex(ValueError, 'LIVEKIT_PORT_OCCUPIED'):
                    host.Host({}, self.root, self.root).ensure_livekit()
                self.assertFalse(ids())
            finally:
                other.shutdown()
                thread.join(timeout=3)
