/** Read-only exact source gate audit, no evaluation execution or qualification mutation. */
import {resolve} from 'node:path';
import {writeFileSync,readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parseSkillFrontmatter} from '../src/domain/skill/skill-frontmatter';
import {collectGateSubjects,runWorkStackGates} from '../src/infrastructure/work-eval/fs-work-stack-gates';
const repoRoot=resolve(process.cwd(),'../..'),at=new Date(),subjects=collectGateSubjects(repoRoot).filter(s=>s.stableId==='S067');
const result=runWorkStackGates({repoRoot,entity:'S067',now:at,out:()=>{},err:()=>{}});
const out={at:at.toISOString(),scope:'read-only current cloud source; no eval run, no baseline construction, no approval or promotion',suitePath:'evals/work-stack/S067',suiteExists:existsSync(resolve(repoRoot,'evals/work-stack/S067/suite.json')),sources:subjects.map(s=>{
 const reports=s.reports.filter(r=>!r.report.partial&&r.report.lane==='loopback'&&r.report.stableId===s.stableId).sort((a,b)=>b.report.finishedAt.localeCompare(a.report.finishedAt));const latest=reports[0]??null;
 const current={versionDigest:s.versionDigest,suiteDigest:s.suite.state==='ok'?s.suite.evidenceDigests.suiteDigest:null,fixturesDigest:s.suite.state==='ok'?s.suite.evidenceDigests.fixturesDigest:null,graderVersion:s.suite.state==='ok'?s.suite.suite.graderVersion:null};
 const tuple=latest?{versionDigest:latest.report.subjectVersionDigest,suiteDigest:latest.report.suiteDigest,fixturesDigest:latest.report.fixturesDigest,graderVersion:latest.report.graderVersion}:null;
 return {sourcePath:s.sourcePath,semanticVersion:parseSkillFrontmatter(readFileSync(resolve(repoRoot,s.sourcePath),'utf8')).semanticVersion,stableName:parseSkillFrontmatter(readFileSync(resolve(repoRoot,s.sourcePath),'utf8')).stableName,sourceSha256:createHash('sha256').update(readFileSync(resolve(repoRoot,s.sourcePath))).digest('hex'),current,suiteState:s.suite.state,latestCompleteLoopback:latest?{path:latest.path,startedAt:latest.report.startedAt,finishedAt:latest.report.finishedAt,tuple,tupleMatches:JSON.stringify(tuple)===JSON.stringify(current),subjectResults:latest.report.subject.results,baseline:latest.report.baseline}:null,completeLoopbackReports:reports.length,judgement:result.judgements.find(j=>j.sourcePath===s.sourcePath)};
}),gateExitCode:result.exitCode};
writeFileSync(process.argv[2]!,JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify({at:out.at,suiteExists:out.suiteExists,sources:out.sources.map(s=>({path:s.sourcePath,current:s.current,gates:s.judgement?.gates})),gateExitCode:out.gateExitCode}));
