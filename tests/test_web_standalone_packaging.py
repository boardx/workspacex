"""Executable Next config and packaging contract checks; no build/readiness claim."""
import json,os,re,subprocess,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
class WebStandalonePackaging(unittest.TestCase):
    def config(self,release):
        env=os.environ.copy()
        for key in list(env):
            if key.startswith(('WORKSPACEX_','FULLSTACK_E2E_','CHAT_READ_E2E_','NEXT_DIST_DIR')):env.pop(key)
        if release:env['WORKSPACEX_RELEASE_BUILD']='1'
        env['FULLSTACK_E2E_API_ORIGIN']='http://127.0.0.1:3200';env['NEXT_PUBLIC_API_URL']='/api'
        script="const {default:c}=await import('./apps/web/next.config.mjs');console.log(JSON.stringify({unoptimized:c.images?.unoptimized??false,output:c.output??null,root:c.experimental.outputFileTracingRoot??null,timeout:c.experimental.proxyTimeout,dist:c.distDir,rewrites:await c.rewrites()}))"
        r=subprocess.run(['node','--input-type=module','-e',script],cwd=ROOT,env=env,check=True,capture_output=True,text=True)
        return json.loads(r.stdout)
    def test_release_traces_monorepo_root(self):
        c=self.config(True);self.assertEqual(c['output'],'standalone');self.assertEqual(Path(c['root']).resolve(),ROOT)
    def test_dev_output_and_rewrites_preserved(self):
        dev=self.config(False);release=self.config(True)
        self.assertIsNone(dev['output']);self.assertIsNone(dev['root']);self.assertEqual(dev['rewrites'],release['rewrites']);self.assertEqual(release['timeout'],300000)
    def test_runtime_copies_traced_output_public_static_only(self):
        s=(ROOT/'deploy/aliyun/images/web.Dockerfile').read_text();runtime=s.split('FROM ${NODE_IMAGE} AS runtime\n')[1]
        copies=[line for line in runtime.splitlines() if line.startswith('COPY ')]
        self.assertEqual(len(copies),3)
        for name in ['/.next/standalone ./','/public ./apps/web/public','/.next/static ./apps/web/.next/static']:
            self.assertTrue(any(name in line for line in copies))
        self.assertNotIn('pnpm install',runtime);self.assertNotIn('COPY packages',runtime);self.assertNotIn('COPY apps/web',runtime)
        self.assertIn('USER node',runtime);self.assertIn('CMD ["node", "server.js"]',runtime);self.assertIn('HOSTNAME=0.0.0.0 PORT=3000',runtime)
    def test_original_images_do_not_require_sharp_in_release_or_dev(self):
        for release in [False,True]:self.assertTrue(self.config(release)['unoptimized'])
        package=json.loads((ROOT/'apps/web/package.json').read_text())
        for field in ['dependencies','optionalDependencies']:self.assertNotIn('sharp',package.get(field,{}))
        lock=(ROOT/'pnpm-lock.yaml').read_text();web=re.split(r'\n  [^ ]',lock.split('  apps/web:\n',1)[1],maxsplit=1)[0]
        self.assertNotIn('      sharp:',web)
    def test_builder_requires_actual_standalone_entry(self):
        text=(ROOT/'deploy/aliyun/images/web.Dockerfile').read_text()
        self.assertIn('test -f apps/web/.next/standalone/apps/web/server.js',text)
        self.assertIn('pnpm --filter @repo/contracts exec tsc -p tsconfig.release.json',text)

    def test_web_edits_reuse_prerequisites_but_still_build_and_validate_the_app(self):
        dockerfile = (ROOT / 'deploy/aliyun/images/web.Dockerfile').read_text()
        dependencies = dockerfile.split('FROM ${NODE_IMAGE} AS build-dependencies\n')[1].split('\nFROM ',1)[0]
        self.assertIn('pnpm install --frozen-lockfile', dependencies)
        self.assertNotIn('COPY packages/contracts/src', dependencies)
        builder = dockerfile.split('FROM build-dependencies AS builder\n')[1].split('\nFROM ',1)[0]
        before, after = builder.split('COPY apps/web ./apps/web\n')
        steps = ['COPY apps/aidt-studio ./apps/aidt-studio', 'pnpm --filter @workspacex/aidt-studio build']
        positions = [before.index(step) for step in steps]
        self.assertEqual(positions, sorted(positions))
        # localTitleCover imports this module before the full workspace is copied.
        self.assertIn('COPY packages/contracts/src/aidt-cover.ts ./packages/contracts/src/',
                      before[:positions[-1]].splitlines())
        for copy in ('COPY packages ./packages', 'COPY shared ./shared'):
            self.assertLess(positions[-1], before.index(copy))
        excluded = (ROOT / 'deploy/aliyun/images/web.Dockerfile.dockerignore').read_text().splitlines()
        self.assertIn('apps/aidt-studio/docs-guide', excluded)
        self.assertIn('apps/aidt-studio/tests', excluded)
        self.assertNotIn('apps/aidt-studio/public', excluded)
        build = next(line for line in after.replace('\\\n', ' ').splitlines() if 'pnpm --filter web build' in line)
        self.assertIn('RUN --network=none --mount=type=cache,', build)
        self.assertIn('target=/opt/workspacex/apps/web/.next/cache,sharing=locked', build)
        self.assertIn('assert-runtime-image-dependencies.mjs', build)

    def test_api_checks_survive_web_edits_but_renderer_sees_current_web_sources(self):
        dockerfile = (ROOT / 'deploy/aliyun/images/api.Dockerfile').read_text()
        build = dockerfile.split('FROM build-dependencies AS build\n')[1].split('FROM sources AS runtime\n')[0]
        before, after = build.split('COPY --chown=node:node apps/web ./apps/web\n')
        self.assertIn('pnpm --filter @repo/api exec tsc -p tsconfig.release.json', before)
        self.assertIn('RUN --network=none node apps/api/scripts/build-board-thumbnail-renderer.mjs', after)
if __name__=='__main__':unittest.main()
