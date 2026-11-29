import {it,expect} from 'vitest';
import {W009} from '../../src/domain/work-content/definitions/W009';
import {toLinearGraph} from '../../src/infrastructure/workflow/work-content-graphs';
import {productWorkflowGraphs} from '../../src/infrastructure/workflow/product-workflow-graphs';
import {PRODUCT_LINE_WORKFLOWS} from '../../src/domain/work-content/product-workflow-definitions';
import type {StageExecution} from '../../src/application/workflow/run-instance';
it('D001 W009 never emits version pointers as evidence, recommendations or a human decision',async()=>{
 for(const stage of toLinearGraph(W009).stages)await expect(stage.work({} as StageExecution)).rejects.toMatchObject({code:'WORKFLOW_CONTENT_EXECUTOR_NOT_CONFIGURED',workflowId:'W009'});
 expect(W009.skillVersions).toEqual({S003:'1.0.0',S171:'1.0.0',S063:'1.0.0',S012:'1.0.0',S010:'1.0.0'});
});
it('D007 W002 refuses unconfigured summaries, owner assignments and board writes at every default stage',async()=>{
 const definition=PRODUCT_LINE_WORKFLOWS.find(d=>d.workflowId==='W002')!;
 const graph=productWorkflowGraphs().find(g=>g.graphRef===definition.key+':1')!;
 expect(graph.stages.map(s=>s.stageId)).toEqual(definition.stages.map(s=>s.stageId));
 for(const stage of graph.stages)await expect(stage.work({} as StageExecution)).rejects.toMatchObject({code:'WORKFLOW_CONTENT_EXECUTOR_NOT_CONFIGURED',workflowId:'W002'});
});
it('W002 definition and human gates remain present; missing executor never broadens the catalog or installs a Skill',()=>{
 const definition=PRODUCT_LINE_WORKFLOWS.find(d=>d.workflowId==='W002')!;
 expect(definition.stages.filter(s=>s.gateId).map(s=>s.gateId)).toEqual(['G1','G2a','G2']);
 expect(definition.stages.find(s=>s.stageId==='apply')!.skills).toEqual(['S142']);
});
