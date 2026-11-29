import {it,expect,afterAll} from 'vitest';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {goodRepo,writeSkill,s003Manifest,SKILL_DIR,cleanupFixtures} from './gates-fixture';
import {runWorkStackGates} from '../../src/infrastructure/work-eval/fs-work-stack-gates';
afterAll(cleanupFixtures);
function version(root:string,dir:string,v:string,name='enterprise-search'){const p=join(root,dir,'SKILL.md');let s=readFileSync(p,'utf8').replace('version: 1.0.0','version: '+v).replace('name: enterprise-search','name: '+name);s=s.replace('---\n','---\ncapability_id: WX-WORK-S003\n');writeFileSync(p,s);}
const g0=(r:string)=>runWorkStackGates({repoRoot:r,entity:'S003',out:()=>undefined,err:()=>undefined}).judgements.map(j=>j.gates.find(g=>g.gate==='G0'));
it('same identity with two valid immutable versions coexists without weakening other gates',()=>{const r=goodRepo();version(r,SKILL_DIR,'1.0.0');writeSkill(r,s003Manifest(),'skills/next/enterprise-search','# New method\n');version(r,'skills/next/enterprise-search','1.0.1');expect(g0(r).every(g=>g?.outcome==='pass')).toBe(true);expect(runWorkStackGates({repoRoot:r,out:()=>undefined,err:()=>undefined}).exitCode).toBe(1);});
it('same label with forked bytes remains red',()=>{const r=goodRepo();version(r,SKILL_DIR,'1.0.0');writeSkill(r,s003Manifest(),'skills/next/enterprise-search','# Forked same label\n');version(r,'skills/next/enterprise-search','1.0.0');expect(g0(r).every(g=>g?.reasonCode==='STABLE_ID_MISMATCH')).toBe(true);});
it('renaming an identity cannot bypass conflict using a different version',()=>{const r=goodRepo();version(r,SKILL_DIR,'1.0.0');writeSkill(r,s003Manifest(),'skills/next/renamed','# Other identity\n');version(r,'skills/next/renamed','1.0.1','renamed');expect(g0(r).every(g=>g?.outcome==='fail')).toBe(true);});
it('missing/invalid semantic identity remains fail closed',()=>{const r=goodRepo();version(r,SKILL_DIR,'1.0.0');writeSkill(r,s003Manifest(),'skills/next/enterprise-search','# Unknown version\n');version(r,'skills/next/enterprise-search','unknown');expect(g0(r).every(g=>g?.outcome==='fail')).toBe(true);});

it('changing capability identity cannot hide behind a new semantic version',()=>{const r=goodRepo();version(r,SKILL_DIR,'1.0.0');const d='skills/next/enterprise-search';writeSkill(r,s003Manifest(),d,'# Other capability\n');version(r,d,'1.0.1');const p=join(r,d,'SKILL.md');writeFileSync(p,readFileSync(p,'utf8').replace('WX-WORK-S003','WX-WORK-S999'));expect(g0(r).every(g=>g?.outcome==='fail')).toBe(true);});
