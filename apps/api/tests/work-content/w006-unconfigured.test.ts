import {it,expect} from 'vitest';
import {W006} from '../../src/domain/work-content/definitions/W006';
import {W001} from '../../src/domain/work-content/definitions/W001';
import {toLinearGraph} from '../../src/infrastructure/workflow/work-content-graphs';
import type {StageExecution} from '../../src/application/workflow/run-instance';
it('every unconfigured W006 stage refuses rather than claiming pointer output, staging or promotion',async()=>{
 const graph=toLinearGraph(W006);
 expect(graph.stages.map(s=>s.stageId)).toEqual(W006.stages.map(s=>s.stageId));
 for(const stage of graph.stages)await expect(stage.work({} as StageExecution)).rejects.toMatchObject({code:'WORKFLOW_CONTENT_EXECUTOR_NOT_CONFIGURED',workflowId:'W006'});
});
it('other research graph defaults and frozen pins remain unchanged',async()=>{
 const graph=toLinearGraph(W001),stage=graph.stages[0]!;
 expect(await stage.work({} as StageExecution)).toMatchObject({content:{workflowId:'W001',stageId:stage.stageId}});
 expect(W006.skillVersions).toEqual({S016:'1.0.0',S063:'1.0.0',S003:'1.0.0',S017:'1.0.0'});
});
