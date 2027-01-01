"""Local LiveKit dependency of the installed release worker, under the release lock.

No release inputs, runner checkout paths or shell commands. Existing third-party
servers are probed read-only. Only our own stopped container may be started.
"""
import base64
import hashlib
import hmac
import http.client
import json
import os
import re
import secrets
import socket
import subprocess
import tempfile
import time
from pathlib import Path

# Upstream livekit/livekit-server v1.14.1 multi-architecture manifest.
IMAGE = 'livekit/livekit-server@sha256:d5156d09b1053fd51a11d4cb568031185813044ea6a93a19363705fa270b1b3c'
NAME = 'workspacex-livekit'
LABEL = 'us.boardx.workspacex.livekit'
TARGET = '/etc/livekit.yaml'
ADDRESS = '127.0.0.1'
PORT = 7880
LIST_ROOMS = '/twirp/livekit.RoomService/ListRooms'


def require(condition, error):
    if not condition:
        raise ValueError('LIVEKIT_' + error)


def encode(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=')


def room_list_token(key, secret):
    # Read-only capability valid only for this probe. Never pass it to a subprocess.
    claims = {'iss': key, 'exp': int(time.time()) + 30, 'video': {'roomList': True}}
    message = encode(b'{"alg":"HS256","typ":"JWT"}') + b'.' + encode(json.dumps(claims).encode())
    signature = hmac.new(secret.encode(), message, hashlib.sha256).digest()
    return (message + b'.' + encode(signature)).decode()


def request(path, token=None):
    # No proxies, redirects or tokens in URLs. Never retrieve the full room list.
    connection = http.client.HTTPConnection(ADDRESS, PORT, timeout=2)
    try:
        if path == '/':
            connection.request('GET', path)
        else:
            headers = {'Content-Type': 'application/json'}
            if token:
                headers['Authorization'] = 'Bearer ' + token
            connection.request('POST', path, b'{"names":["wsx-readiness-probe"]}', headers)
        response = connection.getresponse()
        return response.status, response.read(4096)
    finally:
        connection.close()


def ready(credentials=None):
    try:
        if request('/') != (200, b'OK'):
            return False
        token = room_list_token(*credentials) if credentials else None
        status, body = request(LIST_ROOMS, token)
        data = json.loads(body)
        if not isinstance(data, dict):
            return False
        if token:
            return status == 200 and isinstance(data.get('rooms', []), list)
        # An already deployed server owns its own keys. Verify its actual Twirp
        # endpoint and denial of unauthenticated access, not just a 200 on /.
        return status == 401 and data.get('code') == 'unauthenticated' and data.get('msg') == 'permissions denied'
    except (OSError, http.client.HTTPException, ValueError):
        return False


def port_available():
    with socket.socket() as sock:
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind((ADDRESS, PORT))
            sock.listen(1)
            return True
        except OSError:
            return False


class Service:
    def __init__(self, root, docker, run, trusted, mirror=None, auth=None):
        self.config = Path(root) / 'config/livekit/livekit.yaml'
        # The operator may replicate the same multi-platform digest in the
        # application registry. Keep its credentials away from public pulls.
        self.image = mirror + '@' + IMAGE.split('@')[1] if mirror else IMAGE
        self.docker = [docker, '--config', str(auth)] if mirror else [docker]
        self.run = run
        self.trusted = trusted
        self.credentials = None
        self.container = None

    def command(self, *args, timeout=15, error='DOCKER_FAILED'):
        try:
            result = self.run([*self.docker, *args], timeout=timeout, env={'PATH': '/usr/bin:/bin'})
        except subprocess.TimeoutExpired:
            raise ValueError('LIVEKIT_DOCKER_TIMEOUT') from None
        require(result.returncode == 0, error)
        return result.stdout.decode().strip()

    def load_config(self, create):
        directory = self.config.parent
        if create:
            directory.mkdir(mode=0o700, exist_ok=True)
        try:
            self.trusted(directory, directory=True, private=True)
            if create and not os.path.lexists(self.config):
                # JSON is a YAML subset. Publish once without overwriting credentials,
                # including after loss of the container or a failed first start.
                value = {'port': PORT, 'rtc': {'tcp_port': 7881, 'udp_port': 7882, 'use_external_ip': False},
                         'keys': {'API' + secrets.token_hex(12): secrets.token_hex(32)}}
                fd, name = tempfile.mkstemp(dir=directory)
                try:
                    with os.fdopen(fd, 'w') as output:
                        json.dump(value, output)
                        output.flush()
                        os.fsync(output.fileno())
                    os.link(name, self.config)
                finally:
                    os.unlink(name)
            self.trusted(self.config, private=True)
            value = json.loads(self.config.read_bytes())
            [(key, secret)] = value['keys'].items()
            require(value['port'] == PORT and isinstance(key, str) and key and
                    isinstance(secret, str) and len(secret) >= 32, 'CONFIG_INVALID')
            self.credentials = (key, secret)
        except (OSError, KeyError, AttributeError, TypeError, ValueError):
            raise ValueError('LIVEKIT_CONFIG_INVALID') from None

    def inspect(self):
        # Inspect by immutable ID, never start an unrelated container by name.
        template = '\n'.join('{{json ' + field + '}}' for field in (
            '.Config.Image', '.Config.Labels', '.State.Status', '.Mounts', '.HostConfig.PortBindings'))
        lines = self.command('container', 'inspect', '--format', template, self.container).splitlines()
        image, labels, status, mounts, ports = map(json.loads, lines)
        require((labels or {}).get(LABEL) == 'v1' and image in (IMAGE, self.image), 'CONTAINER_CONFLICT')
        require(any(m.get('Type') == 'bind' and m.get('Source') == str(self.config) and
                    m.get('Destination') == TARGET and m.get('RW') is False for m in mounts), 'MOUNT_MISMATCH')
        require(ports == {f'{PORT}/tcp': [{'HostIp': ADDRESS, 'HostPort': str(PORT)}]}, 'PORT_MISMATCH')
        return status

    def check(self):
        if self.container:
            require(self.inspect() == 'running', 'NOT_RUNNING')
        require(ready(self.credentials), 'NOT_READY')

    def wait_ready(self):
        deadline = time.monotonic() + 30
        while not ready(self.credentials):
            require(time.monotonic() < deadline, 'NOT_READY')
            time.sleep(0.5)
        require(self.inspect() == 'running', 'NOT_RUNNING')

    def ensure(self):
        rows = self.command('container', 'ls', '--all', '--no-trunc', '--format', '{{json .}}')
        containers = [json.loads(line) for line in rows.splitlines()]
        ours = next((c for c in containers if c['Names'] == NAME), None)
        if ours and LABEL + '=v1' in ours['Labels'].split(','):
            self.container = ours['ID']
            status = self.inspect()
            self.load_config(create=False)
            if status in ('running', 'restarting'):
                # Docker can report running before the API is listening.
                self.wait_ready()
                return 'reused'
            require(status in ('exited', 'created'), 'NOT_RUNNING')
            require(port_available(), 'PORT_OCCUPIED')
            self.command('start', self.container, timeout=30, error='START_FAILED')
            action = 'started'
        else:
            if ready():
                return 'reused'
            require(not ours and not any(c['Image'] == self.image or
                                         re.search(r'(^|/)livekit-server([:@]|$)', c['Image'])
                                         for c in containers), 'EXISTING_UNAVAILABLE')
            require(port_available(), 'PORT_OCCUPIED')
            self.load_config(create=True)
            # No host network, public listener, new ingress or application secrets.
            # Docker reuses the cached digest, pulling only on an initial cache miss.
            self.container = self.command(
                'run', '--detach', '--pull=missing', '--name', NAME, '--label', LABEL + '=v1',
                '--restart', 'unless-stopped', '--log-driver', 'local', '--read-only',
                '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
                '--tmpfs', '/tmp:rw,noexec,nosuid,size=32m',
                '--publish', f'{ADDRESS}:{PORT}:{PORT}/tcp',
                '--mount', f'type=bind,source={self.config},target={TARGET},readonly',
                self.image, '--config', TARGET, timeout=180, error='INSTALL_FAILED')
            require(re.fullmatch('[0-9a-f]{64}', self.container), 'INVALID_CONTAINER_ID')
            action = 'created'
        self.wait_ready()
        return action
