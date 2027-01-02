import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {parse} from 'yaml';
import {expect,it} from 'vitest';
it('all manual targets use the same artifact and installed-host gate',()=>{
 const w=parse(readFileSync('.github/workflows/image-release.yml','utf8'));
 expect(w.jobs.build.needs).toBe('plan');
 expect(w.jobs.admission).toBeUndefined();
 expect(w.jobs.deploy.needs).toEqual(['plan','build','manifest']);
 expect(w.jobs.deploy.if).toContain("github.event_name == 'workflow_dispatch'");
 expect(w.jobs.deploy.if).not.toContain("target == 'devapp'");
 expect(w.jobs.deploy.steps.at(-1).run).toContain('/usr/local/bin/workspacex-image-release');
});

it('rejects stale or failing release workers before the privileged call',()=>{
 const {deploy}=parse(readFileSync('.github/workflows/image-release.yml','utf8')).jobs;
 const check=deploy.steps.at(-2).run;
 expect(check).not.toMatch(/\bsudo\b/);
 const probe='/usr/local/bin/workspacex-image-release --check-release-support';
 expect(check).toContain(probe);
 for(const [command,success] of [
   ['printf wsx-unified-release-v2',true],
   ['printf wsx-unified-release-v2-fake',false],
   ['printf wsx-unified-release-v2 && exit 1',false],
   ['printf wsx-unified-livekit-v1',false],
   ['false',false],
 ] as const){
   const result=spawnSync('bash',['-c',check.replace(probe,command)]);
   expect(result.status===0).toBe(success);
 }
});

it('packages the common worker after its contracts without a media service',()=>{
 const workflow=readFileSync('.github/workflows/unified-release-tests.yml','utf8');
 const {jobs}=parse(workflow);
 expect(jobs.package.needs).toBe('contracts');
 expect(workflow).not.toMatch(/livekit/i);
 expect(readFileSync('.github/workflows/image-release.yml','utf8')).not.toMatch(/livekit/i);
});

import {assertReleaseSource} from './ci-devapp-integration-gate.mjs';
it('never uses current branch verification to admit an existing Devapp tag of unknown source',()=>{
 const source={event:'workflow_dispatch',ref:'refs/heads/develop',sha:'a'.repeat(40),tag:''};
 expect(()=>assertReleaseSource(source)).not.toThrow();
 expect(()=>assertReleaseSource({...source,event:'push'})).not.toThrow();
 expect(()=>assertReleaseSource({...source,tag:'older-release'})).toThrow('TAG_SOURCE_UNVERIFIED');
 expect(()=>assertReleaseSource({...source,ref:'refs/heads/main'})).toThrow('SOURCE_REQUIRED');
 expect(()=>assertReleaseSource({...source,sha:''})).toThrow('SOURCE_REQUIRED');
 const w=parse(readFileSync('.github/workflows/image-release.yml','utf8'));
 expect(w.jobs.admission).toBeUndefined();
});

it('keeps installed standalone candidate policy generated from the admission contract',()=>{
 expect(()=>execFileSync(process.execPath,['.harness/scripts/gen-devapp-ci-policy.mjs','--check'])).not.toThrow();
});

it('allows explicit manual CN branch releases while retaining frozen source and installed deployment',()=>{
 const w=parse(readFileSync('.github/workflows/image-release.yml','utf8'));
 expect(w.jobs.plan.if).toContain("github.ref_type == 'branch'");
 expect(w.jobs.build.steps.filter((s:any)=>s.uses==='actions/checkout@v5').at(-1).with.ref).toBe('${{ needs.plan.outputs.source }}');
 expect(w.jobs.deploy.if).toContain("needs.manifest.result == 'success'");
 expect(w.jobs.deploy.if).toContain("needs.plan.outputs.build == 'false'");
 expect(w.jobs.deploy.steps.some((s:any)=>s.uses?.startsWith('actions/checkout'))).toBe(false);
});

it('omits only sprint archives from current image builds and keeps historical source intact',()=>{
 const {jobs}=parse(readFileSync('.github/workflows/image-release.yml','utf8'));
 const [current,historical]=jobs.build.steps.filter((s:any)=>s.uses==='actions/checkout@v5');
 expect(current.with).toMatchObject({
  ref:'${{ github.sha }}','persist-credentials':false,'sparse-checkout-cone-mode':false,
 });
 expect(current.with['sparse-checkout'].trim().split('\n')).toEqual(['/*','!/phases/']);
 expect(historical.with.ref).toBe('${{ needs.plan.outputs.source }}');
 expect(historical.with).not.toHaveProperty('sparse-checkout');
});

it('plans a full release from the pinned checkout and assembles all five receipts before deployment',()=>{
 const {on,jobs}=parse(readFileSync('.github/workflows/image-release.yml','utf8'));
 expect(on.workflow_dispatch.inputs.service.default).toBe('all');
 const plan=jobs.plan.steps;
 const checkout=plan.find((s:any)=>s.id==='checkout_source');
 expect(checkout.if).toBe("steps.source.outputs.source != github.sha || inputs.baseline_revision != ''");
 expect(checkout.with.ref).toBe('${{ steps.source.outputs.source }}');
 expect(checkout.with).not.toHaveProperty('sparse-checkout');
 expect(plan.find((s:any)=>s.id==='plan')['working-directory'])
   .toBe("${{ steps.checkout_source.outcome == 'skipped' && 'control' || 'source' }}");
 expect(jobs.build.strategy.matrix.service).toContain('needs.plan.outputs.services');
 expect(jobs.manifest.if).toContain("needs.plan.outputs.fullset == 'true'");
 expect(jobs.manifest.steps.find((s:any)=>s.run?.includes(' aggregate ')).env)
   .toMatchObject({IMAGE_TAG:'${{ needs.plan.outputs.tag }}',SOURCE_REVISION:'${{ needs.plan.outputs.source }}'});
});

it('retains strict application-only release typechecking without bundling API E2E fixtures',()=>{
 execFileSync('python3',['-B','-m','unittest','discover','-s','tests','-p','test_web_builder_imports.py'],{timeout:60_000});
});
