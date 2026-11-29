import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {s010RuntimeSubject,S010_VERSION_DIGEST} from '../../src/application/work-eval/s010-runtime-subject';
const input=JSON.parse(readFileSync(resolve(process.cwd(),'../../evals/work-stack/S010/cases.jsonl'),'utf8').split('\n')[0]!).input;
it('registered S010 cannot fabricate execution when runtime is absent',async()=>{await expect(s010RuntimeSubject().run(input,{} as never)).rejects.toThrow('S010_RUNTIME_NOT_CONFIGURED');});
it('wrong immutable version cannot satisfy the registered exact subject',async()=>{await expect(s010RuntimeSubject({run:async()=>({output:{},versionDigest:'sha256:'+'0'.repeat(64),versionId:'v',runtimeRunId:'r'})}).run(input,{} as never)).rejects.toThrow('S010_RUNTIME_VERSION_MISMATCH');});
it('matching digest without persisted execution identity is refused',async()=>{await expect(s010RuntimeSubject({run:async()=>({output:{},versionDigest:S010_VERSION_DIGEST,versionId:'v',runtimeRunId:''})}).run(input,{} as never)).rejects.toThrow('S010_RUNTIME_VERSION_MISMATCH');});
it('invalid project profile never invokes runtime',async()=>{let calls=0;const invalid=structuredClone(input);delete invalid.subjectRef.projectId;await expect(s010RuntimeSubject({run:async()=>{calls++;throw Error('must not run');}}).run(invalid,{} as never)).rejects.toThrow();expect(calls).toBe(0);});
