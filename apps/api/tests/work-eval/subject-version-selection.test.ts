import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterAll,it,expect} from 'vitest';
import {resolveSubjectVersion,skillPackageVersion} from '../../src/infrastructure/work-eval/fs-eval-suite';
const roots:string[]=[];
const root=()=>{const r=mkdtempSync(join(tmpdir(),'work-eval-exact-'));roots.push(r);return r;};
function skill(r:string,name:string,version:string,json=false){const d=join(r,'skills',name,'risk-assessment');mkdirSync(d,{recursive:true});const p=join(d,'SKILL.md');writeFileSync(p,'---\nname: risk-assessment\nversion: '+version+'\ncapability_id: WX-WORK-S010\n'+(json?'metadata: {"work":{"stableId":"S010"}}':'metadata:\n  work:\n    stableId: S010')+'\n---\n# Synthetic version selection\n');return p;}
afterAll(()=>roots.forEach(r=>rmSync(r,{recursive:true,force:true})));
it('selects an explicit digest across JSON/YAML metadata, never silently chooses an available version',()=>{const r=root(),old=skill(r,'old','1.0.0'),fresh=skill(r,'candidate','1.0.1',true);expect(resolveSubjectVersion(r,'S010')).toBeNull();expect(resolveSubjectVersion(r,'S010',skillPackageVersion(fresh).digest)).toEqual(skillPackageVersion(fresh));expect(resolveSubjectVersion(r,'S010',skillPackageVersion(old).digest)?.label).toBe('skill@1.0.0');});
it('unknown requested digest cannot fall back to a different available version',()=>{const r=root();skill(r,'candidate','1.0.1',true);expect(resolveSubjectVersion(r,'S010','sha256:'+'0'.repeat(64))).toBeNull();});
it('byte-identical copies remain a single selectable exact version',()=>{const r=root(),a=skill(r,'line-a','1.0.1',true);skill(r,'line-b','1.0.1',true);expect(resolveSubjectVersion(r,'S010')).toEqual(skillPackageVersion(a));});
it('malformed matching metadata cannot be silently masked by another version',()=>{const r=root(),a=skill(r,'line-a','1.0.1');const bad=skill(r,'line-b','1.0.0');writeFileSync(bad,'---\nmetadata:\n  work:\n    stableId: S010\n    broken: [\n---\n');expect(resolveSubjectVersion(r,'S010',skillPackageVersion(a).digest)).toBeNull();});
