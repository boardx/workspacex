import {expect,it} from 'vitest';
import {s086RuntimeSubject,S086_VERSION_DIGEST} from '../../src/application/work-eval/s086-runtime-subject';
import {FixtureToolbox,mergeFixtures} from '../../src/application/work-eval/fixture-tools';
const input={intent:'control-field-checks',syntheticOnly:true,scope:{projectId:'synthetic-p',engagementRef:'synthetic:e'},samples:[{sampleId:'s1',sourceProjectId:'synthetic-p',sourceRef:'synthetic:s',requiredFields:['amount'],fields:{amount:0}}]};
const tools=()=>new FixtureToolbox(mergeFixtures([]),[]);
it('registered S086 without a runtime cannot silently become a direct script or canned pass',async()=>{await expect(s086RuntimeSubject().run(input as never,tools())).rejects.toThrow('S086_RUNTIME_NOT_CONFIGURED');});
it('another exact version cannot borrow the source package qualification',async()=>{await expect(s086RuntimeSubject({run:async()=>({output:{},versionDigest:'sha256:'+'0'.repeat(64),versionId:'wrong',runtimeRunId:'run'})}).run(input as never,tools())).rejects.toThrow('S086_RUNTIME_VERSION_MISMATCH');});
it('a missing persisted runtime id is not execution evidence',async()=>{await expect(s086RuntimeSubject({run:async()=>({output:{},versionDigest:S086_VERSION_DIGEST,versionId:'version',runtimeRunId:''})}).run(input as never,tools())).rejects.toThrow('S086_RUNTIME_VERSION_MISMATCH');});
it('malformed source input never invokes the runtime',async()=>{let called=false;await expect(s086RuntimeSubject({run:async()=>{called=true;throw Error('unexpected');}}).run({...input,syntheticOnly:false} as never,tools())).rejects.toThrow();expect(called).toBe(false);});

import {WorkEvalSuite} from '@repo/contracts/work-eval';
import {readFileSync} from 'node:fs';
it('the existing contract does not permit manufacturing an empty-tools generic baseline',()=>{const suite=JSON.parse(readFileSync('../../evals/work-stack/S086/suite.json','utf8'));expect(WorkEvalSuite.safeParse(suite).success).toBe(true);expect(suite.baseline).toBeNull();expect(WorkEvalSuite.safeParse({...suite,baseline:{kind:'generic-agent-same-tools',tools:[]}}).success).toBe(false);});
