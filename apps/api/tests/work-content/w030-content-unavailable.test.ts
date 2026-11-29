import {expect,it} from 'vitest';
import {productWorkflowGraphs} from '../../src/infrastructure/workflow/product-workflow-graphs';
import type {StageExecution} from '../../src/application/workflow/run-instance';
it('W030 registered metadata graph cannot masquerade as any successful content stage',async()=>{const graph=productWorkflowGraphs().find(g=>g.graphRef==='prd-to-sprint:1')!;expect(graph.stages).toHaveLength(12);for(const stage of graph.stages)await expect(stage.work({instanceId:'synthetic',stageId:stage.stageId,attempt:1,input:{},pinnedSkills:[],lease:{orgId:'synthetic',instanceId:'synthetic',holder:'synthetic-worker',epoch:1},approval:null} satisfies StageExecution)).rejects.toMatchObject({code:'WORKFLOW_CONTENT_EXECUTOR_NOT_CONFIGURED',workflowId:'W030'});});
