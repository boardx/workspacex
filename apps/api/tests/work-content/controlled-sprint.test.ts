import {expect,it} from 'vitest';
import {buildControlledSprint,renderControlledSprint} from '../../src/domain/work-content/controlled-sprint';
import {controlledSprintDefinition} from '../../src/domain/work-content/controlled-sprint-definition';
import {WorkflowDefinitionVersionInput} from '@repo/contracts/workflow-runtime';
import {builtInWorkflowDefinitions} from '../../src/infrastructure/workflow/create-workflow-runtime';
const input=()=>({sourceInstanceId:'source',projectId:'project',syntheticOnly:true as const,reference:{artifactId:'artifact',versionId:'version',contentHash:'a'.repeat(64)},goal:'明确容量边界',start:'2026-11-01',end:'2026-11-14',capacityHours:20,items:[{id:'item',requirementId:'R1',estimateHours:8 as number|null}]});
const prd=()=>({kind:'prd' as const,title:'合成PRD',problem:{text:'problem',evidenceRefs:[],confidence:'high' as const,claimId:'claim'},requirements:[{id:'R1',text:'真实来源需求 | 不伪造',priority:'P0'},{id:'R2',text:'未选择需求',priority:'P1'}],metrics:[{name:'m',definition:'d'}],digest:'b'.repeat(64)});
it('binds exact source text, defers unselected requirements, and computes declared capacity',()=>{const x=input(),a=buildControlledSprint(x,prd(),'gate');expect(a).toMatchObject({totalHours:8,remainingHours:12,deferredRequirementIds:['R2'],qualifiedSkillExecution:false,boardWrite:false,source:{approvalGateId:'gate',reference:x.reference}});expect(a.items[0]!.text).toBe(prd().requirements[0]!.text);x.items[0]!.estimateHours=12;const b=buildControlledSprint(x,prd(),'gate');expect(b.remainingHours).toBe(8);expect(b.digest).not.toBe(a.digest);expect(renderControlledSprint(a)).toContain('未创建看板卡片');expect(renderControlledSprint(a)).toContain('\\|');});
it('unknown estimates and excessive load never become a valid proposal',()=>{const x=input();x.items[0]!.estimateHours=null;expect(()=>buildControlledSprint(x,prd(),'gate')).toThrow('SPRINT_ESTIMATE_UNKNOWN');x.items[0]!.estimateHours=21;expect(()=>buildControlledSprint(x,prd(),'gate')).toThrow('SPRINT_CAPACITY_EXCEEDED');});
it('rejects unknown or ambiguous source requirements and duplicated allocations',()=>{const x=input();x.items[0]!.requirementId='missing';expect(()=>buildControlledSprint(x,prd(),'gate')).toThrow('SPRINT_UNKNOWN_REQUIREMENT');x.items[0]!.requirementId='R1';x.items.push({...x.items[0]!,id:'other'});expect(()=>buildControlledSprint(x,prd(),'gate')).toThrow('SPRINT_DUPLICATE_ITEM');const p=prd();p.requirements.push({...p.requirements[0]!});expect(()=>buildControlledSprint(input(),p,'gate')).toThrow('SPRINT_AMBIGUOUS_REQUIREMENT');});
it('rejects invalid windows, nonfinite estimates and nonsynthetic input at the domain boundary',()=>{const x=input();x.end='2026-10-31';expect(()=>buildControlledSprint(x,prd(),'gate')).toThrow('SPRINT_WINDOW_INVALID');x.end='2026-12-01';expect(()=>buildControlledSprint(x,prd(),'gate')).toThrow('SPRINT_WINDOW_INVALID');x.end='2026-11-14';x.items[0]!.estimateHours=Infinity;expect(()=>buildControlledSprint(x,prd(),'gate')).toThrow();expect(()=>buildControlledSprint({...input(),syntheticOnly:false} as never,prd(),'gate')).toThrow();});
it('controlled definition preserves existing review policy and is never automatically published',()=>{const d=WorkflowDefinitionVersionInput.parse(controlledSprintDefinition());expect(d.version).toBe(2);expect(d.stages.find(s=>s.stageId==='plan_gate')!.humanGate).toMatchObject({approverRoles:['workflow_initiator'],allowSelfApproval:true});expect(d.stages.flatMap(s=>s.skills)).toEqual([]);expect(builtInWorkflowDefinitions().filter(d=>d.key==='prd-to-sprint').map(d=>d.version)).not.toContain(2);});

it("defers explicitly unestimated requirements without counting them as zero-hour plan items", () => {
  const draft = input();
  draft.items.push({ id: "await-estimate", requirementId: "R2", estimateHours: null });
  const partial = buildControlledSprint(draft, prd(), "gate");
  expect(partial).toMatchObject({
    items: [{ requirementId: "R1", estimateHours: 8 }],
    deferredRequirementIds: ["R2"],
    needsEstimateRequirementIds: ["R2"],
    pendingEstimateDetails: [{ requirementId: "R2", text: "未选择需求" }],
    totalHours: 8, remainingHours: 12,
    qualifiedSkillExecution: false, boardWrite: false,
  });
  expect(renderControlledSprint(partial)).toContain("待补估时（未纳入计划）：R2");
  draft.items[1]!.estimateHours = 0;
  const explicitlyEstimated = buildControlledSprint(draft, prd(), "gate");
  expect(explicitlyEstimated.items).toHaveLength(2);
  expect(explicitlyEstimated).not.toHaveProperty("needsEstimateRequirementIds");
  expect(explicitlyEstimated.digest).not.toBe(partial.digest);
  draft.items[1]!.estimateHours = 13;
  expect(() => buildControlledSprint(draft, prd(), "gate")).toThrow("SPRINT_CAPACITY_EXCEEDED");
});

it("keeps historical pending IDs readable without substituting current PRD wording", () => {
  const draft = input();
  draft.items.push({ id: "await-estimate", requirementId: "R2", estimateHours: null });
  const proposal = buildControlledSprint(draft, prd(), "gate");
  const { pendingEstimateDetails: _newDetails, ...historical } = proposal;
  expect(renderControlledSprint(historical)).toContain("待补估时（未纳入计划）：R2");
  expect(renderControlledSprint(historical)).not.toContain("未选择需求");
  expect(renderControlledSprint(proposal)).toContain("- R2：未选择需求");
});
