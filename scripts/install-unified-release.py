#!/usr/bin/env python3
"""One-time administrator upgrade of an existing unified release host.

Stage the reviewed package under /root and run with /usr/bin/python3 -I -B.
Never run the installer from the Actions checkout or grant it to the runner.
"""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import runpy
import shlex
import stat
import subprocess
import sys
import tempfile

HOST = 'unified-release-host.py'
FILES = (
    HOST, 'unified-release.py', 'unified-release-config.py', 'unified-release-process.py',
    'unified-release-livekit.py', 'unified-release-backup.py', 'unified-migration-driver.mjs',
    'deploy-registry-images.py', 'registry-images.py', 'minimal-docker-release.py',
    'tag-schema-plan.py', 'schema-release-handoff.py', 'hosted-release.py', 'canonical_control.py',
)
CAPABILITY = 'wsx-unified-livekit-v1'


def need(value, code):
    if not value:
        raise ValueError(code)


def trusted(root, path, directory=False, private=False):
    """Check the staging and destination paths before importing any package code."""
    need('..' not in path.parts and path.is_relative_to(root), 'INVALID_PATH')
    for item in (path, *path.parents):
        info = item.lstat()
        need(info.st_uid == os.geteuid() and not info.st_mode & 0o022, 'UNTRUSTED_PATH')
        if item == path and not directory:
            need(stat.S_ISREG(info.st_mode) and info.st_nlink == 1, 'UNTRUSTED_FILE')
            need(not private or not info.st_mode & 0o077, 'PRIVATE_FILE_REQUIRED')
        else:
            need(stat.S_ISDIR(info.st_mode), 'UNTRUSTED_DIRECTORY')
        if item == root:
            break
    return path


def verify_previous(root, entry):
    lines = trusted(root, entry).read_text().splitlines()
    commands = [shlex.split(line) for line in lines if line.strip().startswith('exec ')]
    need(len(commands) == 1, 'UNIFIED_ENTRY_REQUIRED')
    hosts = [Path(word) for word in commands[0] if word.endswith('.py')]
    need(len(hosts) == 1 and hosts[0].name == HOST, 'UNIFIED_ENTRY_REQUIRED')
    trusted(root, hosts[0])


def wrapper(environment, target):
    # Do not forward arbitrary options to the worker's internal --execute mode.
    return f'''#!/bin/sh
set -eu
if [ "$#" -eq 1 ] && [ "$1" = --check-livekit-support ]; then
  test -r {shlex.quote(str(target / 'unified-release-livekit.py'))}
  printf '%s\\n' '{CAPABILITY}'
  exit 0
fi
[ "$#" -eq 2 ] && [ "$1" = '{environment}' ] || exit 2
case "$2" in ''|-*|*[!a-f0-9-]*) exit 2 ;; esac
exec /usr/bin/env -i PATH=/usr/bin:/bin /usr/bin/python3 -I -B {shlex.quote(str(target / HOST))} "$1" "$2"
'''


def publish(root, entry, environment, target):
    # The probe runs as the unprivileged runner. A root-only smoke test would
    # otherwise succeed even when an existing parent blocks traversal.
    for directory in (entry.parent, target):
        for item in (directory, *directory.parents):
            if item == root:
                break
            need(item.stat().st_mode & stat.S_IXOTH, 'CAPABILITY_PATH_PRIVATE')
    need((target / 'unified-release-livekit.py').stat().st_mode & stat.S_IROTH,
         'CAPABILITY_PATH_PRIVATE')
    with tempfile.NamedTemporaryFile(mode='w', dir=entry.parent, delete=False) as stream:
        name = Path(stream.name)
        stream.write(wrapper(environment, target))
        stream.flush()
        os.fchmod(stream.fileno(), 0o755)
        os.fsync(stream.fileno())
    try:
        result = subprocess.run([str(name), '--check-livekit-support'], env={'PATH': '/usr/bin:/bin'},
                                capture_output=True, timeout=10, check=True, text=True)
        need(result.stdout.strip() == CAPABILITY, 'CAPABILITY_CHECK_FAILED')
        verify_previous(root, entry)
        if entry.read_bytes() != name.read_bytes() or stat.S_IMODE(entry.stat().st_mode) != 0o755:
            os.replace(name, entry)
    finally:
        name.unlink(missing_ok=True)


def install(environment, root=Path('/'), source=Path(__file__).absolute().parent):
    trusted(root, source / Path(__file__).name)
    config = json.loads(trusted(root, root / 'srv/workspacex/config/release.json', private=True).read_bytes())
    need(config['environment'] == environment, 'WRONG_HOST_ENVIRONMENT')
    entry = root / 'usr/local/bin/workspacex-image-release'
    verify_previous(root, entry)
    library = root / 'usr/local/lib/workspacex-image-release'
    trusted(root, library.parent, directory=True)
    if not library.exists():
        library.mkdir(mode=0o755)
        library.chmod(0o755)
    trusted(root, library, directory=True)
    package = {name: trusted(root, source / name).read_bytes() for name in FILES}
    manifest = {name: hashlib.sha256(data).hexdigest() for name, data in package.items()}
    digest = hashlib.sha256(json.dumps(manifest, sort_keys=True).encode()).hexdigest()
    target = library / ('unified-' + digest)
    with tempfile.TemporaryDirectory(dir=library) as directory:
        stage = Path(directory)
        for name, data in package.items():
            need(data, 'EMPTY_RELEASE_FILE')
            path = stage / name
            path.write_bytes(data)
            path.chmod(0o644)
            if name.endswith('.py'):
                compile(data, name, 'exec')
        # Load only the reviewed, closed package. Importing the worker has no release side effects.
        host = runpy.run_path(str(stage / HOST))
        need(callable(getattr(host['Host'], 'ensure_livekit', None)) and
             callable(getattr(host['livekit'], 'Service', None)), 'LIVEKIT_SUPPORT_REQUIRED')
        lock_path = host['CANONICAL_LOCKS'][environment]
        need(config['lockFile'] == lock_path, 'CANONICAL_LOCK_REQUIRED')
        with trusted(root, root / lock_path.lstrip('/'), private=True).open() as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            need(not (root / 'srv/workspacex/log/active.json').exists(), 'PENDING_RELEASE')
            if not target.exists():
                stage.chmod(0o755)
                stage.rename(target)
            trusted(root, target, directory=True)
            need({p.name for p in target.iterdir()} == set(package), 'UNEXPECTED_PACKAGE_CONTENTS')
            for name, data in package.items():
                need(trusted(root, target / name).read_bytes() == data, 'PACKAGE_CHANGED')
            publish(root, entry, environment, target)
    return target


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--list-files', action='store_true', help='print the package manifest for tar')
    parser.add_argument('environment', nargs='?', choices=['devapp', 'cn', 'us'])
    args = parser.parse_args()
    if args.list_files and not args.environment:
        for name in (Path(__file__).name, *FILES):
            print('scripts/' + name)
        return
    if args.list_files or not args.environment:
        parser.error('specify an environment or --list-files')
    need(os.geteuid() == 0 and sys.flags.isolated and sys.dont_write_bytecode, 'ROOT_PYTHON_ISOLATED_REQUIRED')
    print('Installed', install(args.environment))


if __name__ == '__main__':
    main()
