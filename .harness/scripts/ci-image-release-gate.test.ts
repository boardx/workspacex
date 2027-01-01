import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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

it('recognizes only the known legacy unified CLI on DevApp and reports pending LiveKit',()=>{
 const workflow=parse(readFileSync('.github/workflows/image-release.yml','utf8'));
 expect(workflow.on.workflow_dispatch.inputs.allow_legacy_devapp).toMatchObject({type:'boolean',default:false});
 const check=workflow.jobs.deploy.steps.at(-2);
 expect(check.run).not.toMatch(/\bsudo\b/);
 expect(check.env.TARGET_ENVIRONMENT).toBe('${{ needs.plan.outputs.target }}');
 expect(check.env.ALLOW_LEGACY_DEVAPP).toBe('${{ inputs.allow_legacy_devapp }}');
 expect(check.env.BUILD_IMAGES).toBe('${{ needs.plan.outputs.build }}');
 const entry='/usr/local/bin/workspacex-image-release';
 expect(check.run).toContain(entry+' --check-livekit-support');
 const dir=mkdtempSync(join(tmpdir(),'wsx-release-capability-'));
 const stub=join(dir,'worker'),summary=join(dir,'summary');
 function run(body:string,target='devapp',allow='true',build='false'){
   writeFileSync(stub,'#!/bin/sh\n[ "$#" -eq 1 ] && [ "$1" = --check-livekit-support ] || exit 93\n'+body+'\n',{mode:0o700});
   writeFileSync(summary,'');
   const result=spawnSync('bash',['-e','-c',check.run.replace(entry,'"$TEST_WORKER"')],{
     encoding:'utf8',env:{...process.env,TEST_WORKER:stub,TARGET_ENVIRONMENT:target,GITHUB_STEP_SUMMARY:summary,
             ALLOW_LEGACY_DEVAPP:allow,BUILD_IMAGES:build},
   });
   return {status:result.status,logs:result.stdout+result.stderr,summary:readFileSync(summary,'utf8')};
 }
 try {
   // The root wrapper used to forward all arguments to this argparse CLI.
   // Invalid arguments are rejected before the CLI checks root or starts a release.
   const legacy='exec python3 -I -B scripts/unified-release-host.py "$@"';
   expect(run(legacy,'devapp','false').status).toBe(1);
   expect(run(legacy,'devapp','').status).toBe(1);
   expect(run(legacy,'devapp','true','true').status).toBe(1);
   const previous=run(legacy);
   expect(previous.status,previous.logs).toBe(0);
   expect(previous.logs).toContain('::warning::');
   expect(previous.summary).toContain('LiveKit');
   expect(previous.summary).toContain('not enabled');
   for(const target of ['devapp','cn','us']){
     const current=run('echo wsx-unified-livekit-v1',target,'false','true');
     expect(run('echo wsx-unified-livekit-v1',target).logs).not.toContain('::warning::');
     expect(current.status,current.logs).toBe(0);
     expect(current.logs).not.toContain('::warning::');
   }
   for(const target of ['cn','us','auto',''])expect(run(legacy,target).status).toBe(1);
   for(const body of [
     'echo wsx-unified-livekit-v1-fake','echo wsx-unified-livekit-v1; exit 1',
     'exit 2','exit 126','echo private-diagnostic >&2; exit 2',
     'echo private-diagnostic >&2; '+legacy,
     'python3 -I -B scripts/unified-release-host.py "$@"; exit 1',
     'python3 -I -B scripts/unified-release-host.py "$@"; exit 0',
   ]){
     const failure=run(body);
     expect(failure.status,body).toBe(1);
     expect(failure.logs).toContain('::error::');
     expect(failure.logs+failure.summary).not.toContain('private-diagnostic');
   }
 } finally {rmSync(dir,{recursive:true,force:true});}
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
