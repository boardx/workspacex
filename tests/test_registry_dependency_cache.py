"""Dependency cache survives fresh builders and immutable registry tags."""
import importlib.util
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def module():
    spec = importlib.util.spec_from_file_location('dependency_cache_registry', ROOT / 'scripts/registry-images.py')
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value


class DependencyCache(unittest.TestCase):
    def test_older_source_context_can_omit_later_dependency_inputs(self):
        m = module()
        with tempfile.TemporaryDirectory() as directory:
            context = Path(directory)
            (context / 'Dockerfile').write_text('FROM node:22-slim\n')
            (context / 'package.json').write_text('{}\n')
            absent = m.sandbox_dependency_cache_key(context, [])
            self.assertEqual(m.sandbox_dependency_cache_key(context, []), absent)
            (context / 'package-lock.json').write_text('{}\n')
            self.assertNotEqual(m.sandbox_dependency_cache_key(context, []), absent)

    def test_every_dependency_stage_copy_input_is_part_of_the_key(self):
        # Fail when a future Dockerfile adds an unhashed dependency input.
        stage = None
        fixed = {'package.json', 'package-lock.json', 'scripts/materialize-office-config.py',
                 'security/generate-seccomp.py', 'scripts/build-report-font.py'}
        for line in (ROOT / 'apps/skill-sandbox/Dockerfile').read_text().splitlines():
            if match := re.match(r'FROM .* AS (\S+)', line):
                stage = match[1]
            if stage not in ('analysis', 'analysis-font', 'runtime-dependencies'):
                continue
            if line.startswith('COPY ') and not line.startswith('COPY --from='):
                for source in line.split()[1:-1]:
                    self.assertTrue(source in fixed or source.startswith('analysis/'), source)

    def test_key_tracks_dependency_bytes_and_pins_but_not_application_revision(self):
        m = module()
        with tempfile.TemporaryDirectory() as directory:
            context = Path(directory) / 'sandbox'
            shutil.copytree(ROOT / 'apps/skill-sandbox', context, ignore=shutil.ignore_patterns('node_modules'))
            args = ['--build-arg', 'NODE_IMAGE=node@sha256:' + 'a' * 64,
                    '--build-arg', 'PYTHON_IMAGE=python@sha256:' + 'b' * 64,
                    '--build-arg', 'SOURCE_REVISION=' + 'c' * 40]
            key = m.sandbox_dependency_cache_key(context, args)
            self.assertRegex(key, r'^[a-f0-9]{64}$')
            args[-1] = 'SOURCE_REVISION=' + 'd' * 40
            (context / 'src/main.ts').write_text('// application change\n')
            (context / 'scripts/decode-audio.py').write_text('# application change\n')
            self.assertEqual(m.sandbox_dependency_cache_key(context, args), key)
            for path in ('analysis/requirements.lock', 'package-lock.json', 'Dockerfile',
                         'scripts/materialize-office-config.py', 'security/generate-seccomp.py'):
                file = context / path
                original = file.read_bytes()
                file.write_bytes(original + b'\n')
                self.assertNotEqual(m.sandbox_dependency_cache_key(context, args), key, path)
                file.write_bytes(original)
            args[1] = 'NODE_IMAGE=node@sha256:' + 'e' * 64
            self.assertNotEqual(m.sandbox_dependency_cache_key(context, args), key)
            args[1] = 'NODE_IMAGE=node@sha256:' + 'a' * 64
            file = context / 'security/generate-seccomp.py'
            file.chmod(file.stat().st_mode ^ 0o100)
            self.assertNotEqual(m.sandbox_dependency_cache_key(context, args), key)
            file.chmod(file.stat().st_mode ^ 0o100)
            args += ['--build-arg', 'PYPI_INDEX_URL=https://mirror.example/simple/']
            self.assertNotEqual(m.sandbox_dependency_cache_key(context, args), key)

    def build_args(self, exists=False, probe_error=None, role="sandbox"):
        m = module()
        source, digest = 'b' * 40, 'sha256:' + 'a' * 64
        env = {'USE_ACR_VPC': '1', 'GITHUB_RUN_ID': '123', 'GITHUB_RUN_ATTEMPT': '1',
               'PGVECTOR_IMAGE': 'pgvector@' + digest, 'NODE_IMAGE': 'node@' + digest, 'PYTHON_IMAGE': 'python@' + digest}

        def probe(args, **kwargs):
            if args[:4] == ['docker', 'buildx', 'imagetools', 'inspect']:
                return subprocess.CompletedProcess(args, 1 if probe_error or not exists else 0,
                                                   '{}', probe_error or 'manifest unknown')
            return subprocess.CompletedProcess(args, 1, '', 'manifest unknown')

        with patch.dict(os.environ, env, clear=True), \
             patch.object(m, 'run', side_effect=[source, '{}', digest] if role == 'postgres' and not exists else [source, digest]), \
             patch.object(m.subprocess, 'run', side_effect=probe), \
             patch.object(m, 'run_release_stage') as stage, \
             patch.object(m, 'verify_publication'):
            stage.side_effect = ['', f'123-1: digest: {digest} size: 123\n']
            m.build(role, 'example-registry.cn-shanghai.cr.aliyuncs.com/team',
                    '123-1', 'result.json', source)
        return stage.call_args_list[0].args[2]

    def test_cold_build_writes_a_dependency_key_instead_of_overwriting_legacy_tag(self):
        args = self.build_args()
        export = args[args.index('--cache-to') + 1]
        self.assertRegex(export, r'ref=.+/skill-sandbox:deps-linux-amd64-v1-[a-f0-9]{64}$')
        self.assertIn('mode=max', export)
        imports = [args[i + 1] for i, value in enumerate(args) if value == '--cache-from']
        self.assertIn('type=registry,ref=' + export.split('ref=')[1], imports)
        self.assertTrue(any(value.endswith(':buildkit-cache-linux-amd64') for value in imports))

    def test_warm_build_imports_same_dependency_key_without_overwriting_it(self):
        cold, warm = self.build_args(), self.build_args(exists=True)
        reference = cold[cold.index('--cache-to') + 1].split('ref=')[1]
        self.assertIn('type=registry,ref=' + reference, warm)
        self.assertFalse(any(value.endswith(':buildkit-cache-linux-amd64') for value in warm))
        self.assertNotIn('--cache-to', warm)

    def test_sandbox_reuses_source_cache_across_tags_and_seeds_only_missing_keys(self):
        m = module()
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root/'src').mkdir()
            (root/'scripts').mkdir()
            source = root/'src/index.ts'
            source.write_text('export const version = 1')
            def lookup(revision, cached):
                args = ['--build-arg', 'SOURCE_REVISION='+revision,
                        '--label', 'io.boardx.workspacex.release-tag=123-'+revision[0]]
                with patch.object(m, 'registry_cache_exists', side_effect=[True, cached]):
                    return m.registry_dependency_cache_args('sandbox', 'registry.example/team',
                                                            'skill-sandbox', root, args)
            def exported(args):
                return args[args.index('--cache-to')+1].split('ref=')[1]
            seed = lookup('1'*40, False)
            ref = exported(seed)
            self.assertRegex(ref, r':build-linux-amd64-v1-[a-f0-9]{64}$')
            warm = lookup('2'*40, True)
            self.assertIn('type=registry,ref='+ref, warm)
            self.assertNotIn('--cache-to', warm)
            source.write_text('export const version = 2')
            changed = lookup('3'*40, False)
            self.assertNotEqual(exported(changed), ref)
            self.assertEqual(seed[1], changed[1], 'source changes should keep dependency imports')
            (root/'scripts/ocr-document.py').write_text('print(1)')
            self.assertNotEqual(exported(lookup('4'*40, False)), exported(changed))

    def test_postgres_fresh_builder_reuses_dependency_manifest(self):
        cold = self.build_args(role='postgres')
        warm = self.build_args(role='postgres', exists=True)
        ref = cold[cold.index('--cache-to') + 1].split('ref=')[1]
        self.assertRegex(ref, r'/postgres-age:deps-linux-amd64-v1-[a-f0-9]{64}$')
        self.assertEqual(warm.count('--cache-from'), 1)
        self.assertIn('type=registry,ref=' + ref, warm)
        self.assertNotIn('--cache-to', warm)

    def test_api_apt_layer_reused_across_fresh_builders(self):
        dockerfile = (ROOT / 'deploy/aliyun/images/api.Dockerfile').read_text()
        self.assertLess(dockerfile.index('apt-get install'), dockerfile.index('COPY '))
        cold = self.build_args(role='api')
        warm = self.build_args(role='api', exists=True)
        ref = cold[cold.index('--cache-to') + 1].split('ref=')[1]
        self.assertIn('type=registry,ref=' + ref, warm)
        self.assertNotIn('--cache-to', warm)

    def test_authentication_error_is_not_treated_as_an_absent_cache(self):
        for error in ('unauthorized: authentication required', 'lookup registry.example: host not found'):
            with self.subTest(error=error), self.assertRaisesRegex(ValueError, 'DEPENDENCY_CACHE_UNVERIFIED'):
                self.build_args(probe_error=error)


if __name__ == '__main__':
    unittest.main()
