"""Use a private, throwaway host layout. Nothing calls systemd, Docker or sudo."""
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/install-unified-release.py'
spec = importlib.util.spec_from_file_location('installer', SCRIPT)
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


class UpgradeTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.source = self.root / 'root/reviewed/scripts'
        self.source.mkdir(parents=True)
        package = subprocess.check_output([sys.executable, '-I', '-B', str(SCRIPT), '--list-files'], text=True)
        for rel in package.splitlines():
            path = SCRIPT.parents[1] / rel
            shutil.copyfile(path, self.source / path.name)
        self.entry = self.root / 'usr/local/bin/workspacex-image-release'
        self.entry.parent.mkdir(parents=True)
        self.old = self.root / 'usr/local/lib/existing' / installer.HOST
        self.old.parent.mkdir(parents=True)
        self.old.write_text('raise Exception("the installer must not run the old worker")')
        self.before = f'#!/bin/sh\nexec /usr/bin/python3 -I -B "{self.old}" "$@"\n'
        self.entry.write_text(self.before)
        self.entry.chmod(0o755)
        self.config = self.root / 'srv/workspacex/config/release.json'
        self.config.parent.mkdir(parents=True)
        self.lock = self.root / 'run/workspacex-devapp-deploy.lock'
        self.lock.parent.mkdir()
        self.lock.touch(mode=0o600)
        self.config.write_text(json.dumps({'environment': 'devapp', 'lockFile': '/' + str(self.lock.relative_to(self.root))}))
        self.config.chmod(0o600)
        for path in self.root.rglob('*'):
            path.chmod(path.stat().st_mode & ~0o022)
        for path in ('usr', 'usr/local', 'usr/local/bin', 'usr/local/lib'):
            (self.root / path).chmod(0o755)

    def install(self):
        return installer.install('devapp', self.root, self.source)

    def test_installs_and_reuses_closed_package_without_changing_runtime(self):
        config = self.config.read_bytes()
        target = self.install()
        self.assertIn(str(target / installer.HOST), self.entry.read_text())
        self.assertEqual({p.name for p in target.iterdir()}, set(installer.FILES))
        self.assertEqual(subprocess.check_output([self.entry, '--check-release-support'], text=True),
                         'wsx-unified-release-v2\n')
        before = self.entry.stat().st_ino
        self.assertEqual(target, self.install())
        self.assertEqual(self.entry.stat().st_ino, before)
        self.assertEqual(self.config.read_bytes(), config)
        self.assertTrue(self.old.is_file())
        self.assertFalse((self.root / 'etc/sudoers.d').exists())
        self.assertEqual(list(self.config.parent.iterdir()), [self.config])
        for args in ([], ['cn', '123-1'], ['devapp', '--execute'], ['devapp', '123-1', '--execute'],
                     ['devapp', '123-1 --execute'], ['--check-release-support', '123-1']):
            with self.subTest(args=args):
                self.assertEqual(subprocess.run([self.entry, *args]).returncode, 2)

    def test_upgrade_previous_probe_on_each_environment_with_its_release_lock(self):
        for environment, lock in (
            ('devapp', '/run/workspacex-devapp-deploy.lock'),
            ('cn', '/var/lib/workspacex-cn/runtime/release.lock'),
            ('us', '/run/workspacex-selfhost-deploy.lock'),
        ):
            with self.subTest(environment=environment):
                path = self.root / lock.lstrip('/')
                path.parent.mkdir(parents=True, exist_ok=True)
                path.touch(mode=0o600)
                self.config.write_text(json.dumps({'environment': environment, 'lockFile': lock}))
                previous = self.before.replace('exec ', 'if [ "$1" = --check-livekit-support ]; then exit 0; fi\nexec ')
                self.entry.write_text(previous)
                with path.open() as handle:
                    fcntl.flock(handle, fcntl.LOCK_EX)
                    with self.assertRaises(BlockingIOError):
                        installer.install(environment, self.root, self.source)
                self.assertEqual(self.entry.read_text(), previous)
                target = installer.install(environment, self.root, self.source)
                self.assertFalse(any('livekit' in p.name.lower() for p in target.iterdir()))
                self.assertEqual(subprocess.run([self.entry, '--check-livekit-support']).returncode, 2)
                self.assertEqual(subprocess.check_output([self.entry, '--check-release-support'], text=True),
                                 'wsx-unified-release-v2\n')
                other = 'cn' if environment == 'devapp' else 'devapp'
                self.assertEqual(subprocess.run([self.entry, other, '123-1']).returncode, 2)

    def test_probe_fails_without_installed_host_module(self):
        target = self.install()
        (target / installer.HOST).unlink()
        result = subprocess.run([self.entry, '--check-release-support'], capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, b'')

    def test_legacy_wrong_environment_and_busy_hosts_are_untouched(self):
        with self.assertRaisesRegex(ValueError, 'WRONG_HOST_ENVIRONMENT'):
            installer.install('us', self.root, self.source)
        with self.lock.open() as handle:
            fcntl.flock(handle, fcntl.LOCK_EX)
            with self.assertRaises(BlockingIOError):
                self.install()
        self.assertEqual(self.entry.read_text(), self.before)
        legacy = self.before.replace(installer.HOST, 'deploy-registry-images.py')
        self.entry.write_text(legacy)
        with self.assertRaisesRegex(ValueError, 'UNIFIED_ENTRY_REQUIRED'):
            self.install()
        self.assertEqual(self.entry.read_text(), legacy)

    def test_pending_release_or_failure_at_switch_leaves_old_entry_intact(self):
        active = self.root / 'srv/workspacex/log/active.json'
        active.parent.mkdir()
        active.write_text('{}')
        with self.assertRaisesRegex(ValueError, 'PENDING_RELEASE'):
            self.install()
        active.unlink()
        with patch.object(installer.os, 'replace', side_effect=OSError('read only')):
            with self.assertRaises(OSError):
                self.install()
        self.assertEqual(self.entry.read_text(), self.before)
        self.assertEqual(list(self.entry.parent.iterdir()), [self.entry])

    def test_failed_staging_does_not_change_entry(self):
        (self.source / installer.HOST).chmod(0o666)
        with self.assertRaisesRegex(ValueError, 'UNTRUSTED_PATH'):
            self.install()
        (self.source / installer.HOST).chmod(0o644)
        (self.source / 'unified-release.py').unlink()
        with self.assertRaises(FileNotFoundError):
            self.install()
        self.assertEqual(self.entry.read_text(), self.before)

    def test_private_umask_still_allows_unprivileged_probe(self):
        previous = os.umask(0o077)
        try:
            target = self.install()
        finally:
            os.umask(previous)
        self.assertEqual(self.entry.stat().st_mode & 0o007, 0o005)
        self.assertTrue(target.parent.stat().st_mode & 0o001)
        self.assertTrue(target.stat().st_mode & 0o001)
        self.assertTrue((target / installer.HOST).stat().st_mode & 0o004)

    def test_rejects_symlinks_and_inaccessible_existing_parents(self):
        path = self.root / 'usr/local/lib/workspacex-image-release'
        path.symlink_to(self.old.parent, target_is_directory=True)
        with self.assertRaisesRegex(ValueError, 'UNTRUSTED'):
            self.install()
        path.unlink()
        path.mkdir(mode=0o700)
        with self.assertRaisesRegex(ValueError, 'CAPABILITY_PATH_PRIVATE'):
            self.install()
        self.assertEqual(self.entry.read_text(), self.before)

    def test_previous_bundle_and_entry_preserved_on_upgrade(self):
        original = self.install()
        name = installer.HOST
        data = (original / name).read_bytes()
        (self.source / name).write_bytes(data + b'\n# updated\n')
        latest = self.install()
        self.assertNotEqual(latest, original)
        self.assertEqual((original / name).read_bytes(), data)
        self.assertIn(str(latest), self.entry.read_text())
        (original / name).write_bytes(b'changed')
        (self.source / name).write_bytes(data)
        with self.assertRaisesRegex(ValueError, 'PACKAGE_CHANGED'):
            self.install()
        self.assertIn(str(latest), self.entry.read_text())
