import { runEvalCommand, skillPackageVersion } from "../../src/infrastructure/work-eval/fs-eval-suite";
import {it,expect,afterAll} from 'vitest';
import {cpSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {goodRepo,writeSkill,s003Manifest,SKILL_DIR,cleanupFixtures,quiet} from './gates-fixture';
import {runWorkStackGates} from '../../src/infrastructure/work-eval/fs-work-stack-gates';
afterAll(cleanupFixtures);
function version(root:string,dir:string,v:string,name='enterprise-search'){const p=join(root,dir,'SKILL.md');let s=readFileSync(p,'utf8').replace('version: 1.0.0','version: '+v).replace('name: enterprise-search','name: '+name);s=s.replace('---\n','---\ncapability_id: WX-WORK-S003\n');writeFileSync(p,s);}
const g0=(r:string)=>runWorkStackGates({repoRoot:r,entity:'S003',out:()=>undefined,err:()=>undefined}).judgements.map(j=>j.gates.find(g=>g.gate==='G0'));
it('same identity with two valid immutable versions coexists without weakening other gates',()=>{const r=goodRepo();version(r,SKILL_DIR,'1.0.0');writeSkill(r,s003Manifest(),'skills/next/enterprise-search','# New method\n');version(r,'skills/next/enterprise-search','1.0.1');expect(g0(r).every(g=>g?.outcome==='pass')).toBe(true);expect(runWorkStackGates({repoRoot:r,out:()=>undefined,err:()=>undefined}).exitCode).toBe(1);});
it('same label with forked bytes remains red',()=>{const r=goodRepo();version(r,SKILL_DIR,'1.0.0');writeSkill(r,s003Manifest(),'skills/next/enterprise-search','# Forked same label\n');version(r,'skills/next/enterprise-search','1.0.0');expect(g0(r).every(g=>g?.reasonCode==='STABLE_ID_MISMATCH')).toBe(true);});
it('renaming an identity cannot bypass conflict using a different version',()=>{const r=goodRepo();version(r,SKILL_DIR,'1.0.0');writeSkill(r,s003Manifest(),'skills/next/renamed','# Other identity\n');version(r,'skills/next/renamed','1.0.1','renamed');expect(g0(r).every(g=>g?.outcome==='fail')).toBe(true);});
it('missing/invalid semantic identity remains fail closed',()=>{const r=goodRepo();version(r,SKILL_DIR,'1.0.0');writeSkill(r,s003Manifest(),'skills/next/enterprise-search','# Unknown version\n');version(r,'skills/next/enterprise-search','unknown');expect(g0(r).every(g=>g?.outcome==='fail')).toBe(true);});

it('changing capability identity cannot hide behind a new semantic version',()=>{const r=goodRepo();version(r,SKILL_DIR,'1.0.0');const d='skills/next/enterprise-search';writeSkill(r,s003Manifest(),d,'# Other capability\n');version(r,d,'1.0.1');const p=join(r,d,'SKILL.md');writeFileSync(p,readFileSync(p,'utf8').replace('WX-WORK-S003','WX-WORK-S999'));expect(g0(r).every(g=>g?.outcome==='fail')).toBe(true);});

it("uses disjoint suites for two pinned versions and refuses wrong-version evidence", async () => {
  const root = goodRepo();
  const nextDir = "skills/next/enterprise-search";
  version(root, SKILL_DIR, "1.0.0");
  writeSkill(root, s003Manifest(), nextDir, "# New method\n");
  version(root, nextDir, "2.0.0");
  const shared = join(root, "evals/work-stack/S003");
  const exact = join(shared, "versions", "2.0.0");
  mkdirSync(exact, { recursive: true });
  for (const file of ["cases.jsonl", "grader.ts", "fixtures"]) {
    cpSync(join(shared, file), join(exact, file), { recursive: true });
  }
  const suite = JSON.parse(readFileSync(join(shared, "suite.json"), "utf8"));
  writeFileSync(join(exact, "suite.json"), JSON.stringify({ ...suite, targetVersionRange: "=2.0.0" }));
  const old = skillPackageVersion(join(root, SKILL_DIR, "SKILL.md"));
  const fresh = skillPackageVersion(join(root, nextDir, "SKILL.md"));
  const run = (digest: string) => runEvalCommand({ repoRoot: root, entity: "S003", version: digest, ...quiet });
  const first = await run(old.digest);
  const second = await run(fresh.digest);
  expect(first.report?.subjectVersionDigest).toBe(old.digest);
  expect(second.report?.subjectVersionDigest).toBe(fresh.digest);
  expect(second.report?.suiteDigest).not.toBe(first.report?.suiteDigest);
  expect(first.report?.subject.results.length).toBeGreaterThan(0);
  expect(second.report?.subject.results.length).toBe(first.report?.subject.results.length);
  expect(runWorkStackGates({ repoRoot: root, ...quiet }).exitCode).toBe(0);

  rmSync(second.reportPath!);
  cpSync(first.reportPath!, join(exact, "reports", "wrong-version.json"));
  const current = () => runWorkStackGates({ repoRoot: root, ...quiet }).judgements
    .find(row => row.sourcePath.startsWith(nextDir))!;
  expect(current().gates.find(g => g.gate === "G4")?.outcome).toBe("fail");
  expect(current().gates.find(g => g.gate === "G5")?.outcome).toBe("fail");

  writeFileSync(join(exact, "suite.json"), JSON.stringify({ ...suite, targetVersionRange: "=1.0.0" }));
  expect((await run(fresh.digest)).report).toBeNull();
  expect(current().gates.find(g => g.gate === "G4")?.reason).toContain("must target its exact version");
});

it("retains applicable shared cases and rejects an overlapping exact suite", () => {
  const root = goodRepo();
  const nextDir = "skills/next/enterprise-search";
  version(root, SKILL_DIR, "1.0.0");
  writeSkill(root, { ...s003Manifest(), inputSchema: { type: "object", required: ["different"] } }, nextDir);
  version(root, nextDir, "1.0.1");
  const current = () => runWorkStackGates({ repoRoot: root, ...quiet }).judgements
    .find(row => row.sourcePath.startsWith(nextDir))!;
  expect(current().gates.find(g => g.gate === "G2")?.reason).toContain("different");
  const exact = join(root, "evals/work-stack/S003/versions/1.0.1");
  mkdirSync(exact, { recursive: true });
  writeFileSync(join(exact, "suite.json"), JSON.stringify({ targetVersionRange: "=1.0.1" }));
  expect(current().gates.find(g => g.gate === "G4")?.reason).toContain("overlap");
});
