import {describe,it,expect} from 'vitest';
import {PrdCandidateDraft} from '@repo/contracts/prd-candidate';
import {inspectCandidateReadiness,reviewCandidateRevision,type PrdReviewReader} from '../../src/application/work-content/prd-candidate-review';
const req=(n:number,text:string)=>({requirementId:`REQ-${n}`,text,rationale:{kind:'assumption' as const},flags:[],acceptance:[{criterionId:`REQ-${n}.AC1`,given:'a synthetic report',when:'the analyst exports',then:text,polarity:'positive' as const,verifiableBy:'unit' as const}]});
const previous=()=>PrdCandidateDraft.parse({documentId:'cedar',status:'draft',skillVersion:'1.1.0',invokedVia:{kind:'chat',agentVersionId:'synthetic-agent'},locale:'en-US',problem:{frameRef:'frame@1',text:'Repeated reporting effort'},direction:{source:'caller',text:'Reduce reporting effort'},goals:[{goalId:'g1',outcome:'Reduce reporting effort',metricPending:false,kpiRef:'synthetic-kpi'}],nonGoals:['billing','email','CRM'].map(text=>({text,reason:'separate-initiative'})),requirements:[...['Read report','Filter report','Sort report','Preview report','Export PDF'].map((text,i)=>req(i+1,text))],retired:[],constraints:[],openQuestions:[],complianceNotes:[]});
const revised=()=>{const p=previous();p.requirements=p.requirements.slice(0,4);p.requirements.push({...req(6,'Export CSV'),changeKind:'new'});p.retired=[{requirementId:'REQ-5',reason:'Replace PDF with CSV',retiredInVersion:'v2'}];return p;};
describe('developer S067 1.1 review draft — NOT qualification',()=>{
 it('E5 preserves REQ1–4, retires PDF5 and allocates CSV6',()=>{const p=previous(),n=revised();expect(PrdCandidateDraft.safeParse(n).success).toBe(true);expect(reviewCandidateRevision(p,n)).toEqual([]);expect(n.requirements.slice(0,4)).toEqual(p.requirements.slice(0,4));});
 it('rejects deletion without retirement',()=>{const n=revised();n.retired=[];expect(reviewCandidateRevision(previous(),n)).toContainEqual({code:'REMOVAL_NOT_RETIRED',ref:'REQ-5'});});
 it('rejects reuse of historical retired identity',()=>{const p=revised(),n=revised();n.requirements.push({...req(5,'New CSV'),changeKind:'new'});expect(reviewCandidateRevision(p,n)).toContainEqual({code:'RETIRED_ID_REUSED',ref:'REQ-5'});});
 it('rejects silent rewriting of stable identity',()=>{const n=previous();n.requirements[0]!.text='Download report';expect(reviewCandidateRevision(previous(),n)).toContainEqual({code:'CHANGE_NOT_DECLARED',ref:'REQ-1'});});
 it('rejects duplicate IDs',()=>{const n=previous();n.requirements.push(n.requirements[0]!);expect(reviewCandidateRevision(previous(),n)).toContainEqual({code:'DUPLICATE_ID',ref:'cedar'});});
 it('rejects cross-requirement acceptance identity',()=>{const n=previous();n.requirements[0]!.acceptance[0]!.criterionId='REQ-9.AC1';expect(reviewCandidateRevision(previous(),n)).toContainEqual({code:'CRITERION_ID_MISMATCH',ref:'REQ-9.AC1'});});
 it('D2 refuses growth without cut or delay, accepts explicit delay without approval claim',()=>{const n=previous();n.requirements.push({...req(6,'Export CSV'),changeKind:'new'});expect(reviewCandidateRevision(previous(),n)).toContainEqual({code:'SCOPE_GROWTH_UNBALANCED',ref:'cedar'});n.timelineImpact='Move delivery to a later iteration';expect(reviewCandidateRevision(previous(),n)).toEqual([]);expect(n.status).toBe('draft');});
 it('retains retirement history',()=>{const p=revised(),n=revised();n.retired=[];expect(reviewCandidateRevision(p,n)).toContainEqual({code:'RETIREMENT_LOST',ref:'REQ-5'});});
 const ref={documentId:'cedar',versionId:'v2'};
 const memoryReader=(body=previous()):PrdReviewReader=>({read:async(org,user,r)=>org==='org-a'&&user==='member-a'&&r.documentId===ref.documentId&&r.versionId===ref.versionId?{...ref,body}:null});
 it('D4 read-only check preserves exact bytes and locates blockers; no ready claim',async()=>{const body=previous();body.openQuestions=[{questionId:'q1',text:'Which export fields?',owner:'stakeholder',blocking:true}];body.requirements[0]!.acceptance=[];const bytes=JSON.stringify(body);const out=await inspectCandidateReadiness(memoryReader(body),'org-a','member-a',ref);expect(out.blockers).toEqual([{code:'blocking-question',ref:'q1'},{code:'no-criterion',ref:'REQ-1'}]);expect(out.writes).toBe(false);expect(out.requiresSemanticReview).toBe(true);expect(JSON.stringify(body)).toBe(bytes);});
 it('clear structure still requires semantic review',async()=>{expect(await inspectCandidateReadiness(memoryReader(),'org-a','member-a',ref)).toMatchObject({blockers:[],requiresSemanticReview:true,writes:false});});
 it.each([['org-b','member-a',ref],['org-a','member-b',ref],['org-a','member-a',{...ref,versionId:'v1'}]])('does not disclose inaccessible evidence (%s/%s)',async(org,user,r)=>{await expect(inspectCandidateReadiness(memoryReader(),org,user,r)).rejects.toThrow('EVIDENCE_UNAVAILABLE');});
 it('refuses reader returning wrong immutable version',async()=>{const reader:PrdReviewReader={read:async()=>({...ref,versionId:'v3',body:previous()})};await expect(inspectCandidateReadiness(reader,'org-a','member-a',ref)).rejects.toThrow('REFERENCE_MISMATCH');});
});

describe("S067 candidate deterministic acceptance criteria", () => {
  it("reviews wholly negative, duplicated and unrelated goal conditions", () => {
    const before = previous();
    const after = previous();
    const [requirement] = after.requirements;
    const [criterion] = requirement!.acceptance;
    requirement!.acceptance = [
      { ...criterion!, polarity: "negative", verifiableBy: "analytics", goalId: "not-in-draft" },
      { ...criterion!, polarity: "negative", verifiableBy: "unit" },
    ];
    expect(reviewCandidateRevision(before, after)).toEqual([
      { code: "POSITIVE_CRITERION_REQUIRED", ref: "REQ-1" },
      { code: "ANALYTICS_GOAL_MISSING", ref: "REQ-1.AC1" },
      { code: "DUPLICATE_CRITERION_ID", ref: "REQ-1.AC1" },
    ]);
    requirement!.acceptance = [{ ...criterion!, verifiableBy: "analytics", goalId: "g1" }];
    expect(reviewCandidateRevision(before, after)).toEqual([]);
  });

  it.each([
    { locale: "en-US" as const, vague: "It happens QUICK.", concrete: "The breakfast report opens in 2 seconds." },
    { locale: "zh-CN" as const, vague: "系统应及时提示。", concrete: "两秒内显示保存状态。" },
  ])("identifies $locale vague criteria without clearing semantic review", async ({ locale, vague, concrete }) => {
    const body = { ...previous(), locale };
    const coordinates = { documentId: "cedar", versionId: "v1" };
    const reader: PrdReviewReader = { read: async () => ({ ...coordinates, body }) };
    const criterion = body.requirements[0]!.acceptance[0]!;
    criterion.then = vague;
    expect((await inspectCandidateReadiness(reader, "org", "user", coordinates)).blockers).toContainEqual({
      code: "VAGUE_CRITERION", ref: criterion.criterionId,
    });
    criterion.then = concrete;
    expect(await inspectCandidateReadiness(reader, "org", "user", coordinates)).toMatchObject({
      blockers: [], requiresSemanticReview: true, writes: false,
    });
  });

  it("keeps the recorded retirement coordinate and rejects retiring an unseen requirement", () => {
    const before = revised();
    const after = revised();
    after.retired[0]!.retiredInVersion = "not-the-original";
    after.retired.push({ requirementId: "REQ-88", reason: "Unknown requirement", retiredInVersion: "new" });
    expect(reviewCandidateRevision(before, after)).toEqual([
      { code: "RETIREMENT_COORDINATE_CHANGED", ref: "REQ-5" },
      { code: "RETIREMENT_WITHOUT_PRIOR_REQUIREMENT", ref: "REQ-88" },
    ]);
  });
});

describe("S067 candidate implementation detail review", () => {
  it.each([
    "Save the export through POST /reports/export.",
    "Render the status with React.",
    "Write the decision to table report_audit.",
    "将决定写入表 report_audit。",
    "Keep a 24px gap and show #c0ffee.",
  ])("locates explicit implementation detail in %s", async text => {
    const body = previous();
    body.requirements[0]!.text = text;
    body.requirements[0]!.changeKind = "reworded";
    const issue = { code: "implementation-leak", ref: "REQ-1" };
    expect(reviewCandidateRevision(previous(), body)).toEqual([issue]);
    const coordinates = { documentId: "cedar", versionId: "v1" };
    const reader: PrdReviewReader = { read: async () => ({ ...coordinates, body }) };
    expect(await inspectCandidateReadiness(reader, "org", "user", coordinates)).toMatchObject({
      blockers: [issue], requiresSemanticReview: true, writes: false,
    });
  });

  it("leaves measurable outcomes and explicitly separate hard constraints to semantic review", () => {
    const body = previous();
    body.requirements[0]!.text = "Export the authorized report #123 within 2 seconds.";
    body.requirements[0]!.changeKind = "reworded";
    body.constraints = [{ text: "Use existing PostgreSQL infrastructure.", kind: "hard" }];
    expect(reviewCandidateRevision(previous(), body)).toEqual([]);
  });
});
