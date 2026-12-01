import * as React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { StageContent, StageDraft } from '@repo/contracts/aidt-stages';
import { AidtProblemChatReview } from '@/features/aidt/components/aidt-problem-chat-review';
import { confirmAidtGuideArtifact } from '@/features/aidt/lib/aidt-guide-artifact';
import { readAidtProblemEntityDraft } from '@/features/aidt/lib/aidt-problem-entities';
import { ApiError } from '@/lib/api-client';
import { saveAidtStage, reconcileAidtEntity, type AidtSharedStage } from '@/features/aidt/lib/live-aidt-stages';
import fixture from './aidt-s1-real-missing-fixture.json';
vi.mock('@/features/aidt/lib/live-aidt-stages',()=>({saveAidtStage:vi.fn(),reconcileAidtEntity:vi.fn()}));
vi.mock('@/features/aidt/components/aidt-problem-candidates',()=>({AidtProblemCandidates:()=> <div data-testid="independent-candidate-tools">候选工具</div>}));
const entity='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
const neighbor={initial:'邻居独立原始命题',whyWorthStudying:'邻居自己的选题理由',problemSources:'["guess"]',sourceDetails:'邻居合成猜测，未验证',rewrittenTheme:'邻居独立重写命题'};
function stage(fields:Record<string,string>):AidtSharedStage{return {projectId:'synthetic-project',stageId:1,revision:3,sourceStageRevisions:[],updatedBy:'synthetic-member',updatedAt:'2026-11-22T14:00:00Z',content:StageContent.parse({schemaVersion:1,draft:{fields:{['problemEntity:'+entity]:JSON.stringify({id:entity,title:'本组实际合成命题',archived:false}),['problemDraft:'+entity]:JSON.stringify(fields),['problemEntity:'+other]:JSON.stringify({id:other,title:'邻居命题',archived:false}),['problemDraft:'+other]:JSON.stringify(neighbor)},ideas:[],selectedIdeaId:''}})};}
const props=(value:AidtSharedStage)=>({projectId:value.projectId,entityId:entity,stage:value,sessionToken:'test-only-fixture',threadId:'thr_synthetic_current_entity',loading:false,running:false,messages:[],onRefresh:vi.fn()});
beforeEach(()=>{vi.resetAllMocks();vi.mocked(reconcileAidtEntity).mockResolvedValue(undefined);vi.mocked(saveAidtStage).mockResolvedValue({} as Awaited<ReturnType<typeof saveAidtStage>>);});
it('the actual three missing fields are individually visible after a request, with current-Chat instructions and no save action',async()=>{
 const current = props(stage(fixture.incomplete));
 const view = render(<AidtProblemChatReview {...current} />);
 await screen.findByTestId('independent-candidate-tools');
 expect(screen.queryByTestId('aidt-problem-missing-input')).toBeNull();
 view.rerender(<AidtProblemChatReview {...current} messages={[{ id: 'request', role: 'user', content: '请帮我们聚焦命题' }]} />);
 const status=await screen.findByTestId('aidt-problem-missing-input');
 expect(status).toHaveAttribute('role','status');expect(status).toHaveAttribute('aria-label','本步待补充');const items=within(status).getAllByRole('listitem');expect(items).toHaveLength(3);expect(items[0]).toHaveTextContent('选题理由');expect(items[1]).toHaveTextContent('问题来源');expect(items[2]).toHaveTextContent('来源描述');expect(status).toHaveTextContent('当前聊天');expect(status).toHaveTextContent('补充');
 expect(screen.queryByRole('button',{name:'确认本轮成果并保存'})).toBeNull();expect(screen.queryByRole('link',{name:'继续第2步'})).toBeNull();expect(screen.queryByRole('textbox')).toBeNull();expect(screen.queryByRole('checkbox')).toBeNull();expect(saveAidtStage).not.toHaveBeenCalled();
});
it.each<Record<string,string>>([{}, {initial:'你好！'}])('an empty/control-only welcome hides confirmation and cannot borrow a complete neighbor: %j',async fields=>{
 render(<AidtProblemChatReview {...props(stage(fields))}/>);await screen.findByTestId('independent-candidate-tools');expect(screen.queryByTestId('aidt-problem-missing-input')).toBeNull();expect(screen.queryByRole('button',{name:'确认本轮成果并保存'})).toBeNull();expect(screen.queryByRole('link',{name:'继续第2步'})).toBeNull();expect(screen.queryByText(neighbor.rewrittenTheme)).toBeNull();expect(saveAidtStage).not.toHaveBeenCalled();
});
it('a completed native discussion has no second confirmation while a response is running', async () => {
  render(<AidtProblemChatReview {...props(stage(fixture.complete))} running />);
  expect(await screen.findByText(fixture.complete.rewrittenTheme)).toBeVisible();
  expect(screen.queryByRole('button', { name: '确认本轮成果并保存' })).toBeNull();
  expect(saveAidtStage).not.toHaveBeenCalled();
  expect(screen.queryByRole('link', { name: '继续第2步' })).toBeNull();
  expect(screen.queryByTestId('aidt-problem-missing-input')).toBeNull();
});
it('the card artifact preserves its neighbor and the tools handoff uses the confirmed revision', async () => {
  const current = stage(fixture.complete);
  const view = render(<AidtProblemChatReview {...props(current)} />);
  expect(await screen.findByText(fixture.complete.rewrittenTheme)).toBeVisible();
  expect(screen.queryByRole('link', { name: '继续第2步' })).toBeNull();

  const draft = await confirmAidtGuideArtifact(current, entity, {
    stageId: 1, revision: 2, artifactRevision: current.revision, phase: 'ready',
    confirmed: fixture.complete, currentField: null, proposal: null, waitingFor: null,
  }, 'test-only-fixture');
  expect(draft.fields['problemDraft:' + other]).toBe(current.content.draft.fields['problemDraft:' + other]);
  expect(draft.fields.problemHandoffEntity).toBe(entity);
  expect(readAidtProblemEntityDraft(draft, entity).fields).toMatchObject({ ...fixture.complete, problemReflectionConfirmed: 'true' });
  expect(readAidtProblemEntityDraft(draft, entity).fields.roundCompletion).toBeTruthy();
  const confirmed = { ...current, revision: current.revision + 1, content: StageContent.parse({ ...current.content, draft }) };
  view.rerender(<AidtProblemChatReview {...props(confirmed)} />);
  const next = await screen.findByRole('link', { name: '继续第2步' });
  expect(next).toHaveAttribute('href', expect.stringContaining('problemEntity=' + entity));
  expect(next).toHaveAttribute('href', expect.stringContaining('problemRevision=' + confirmed.revision));
  expect(next).toHaveAttribute('data-wsx-button', 'primary');
  expect(screen.queryByTestId('independent-candidate-tools')).toBeNull();
  expect(saveAidtStage).not.toHaveBeenCalled();
});
it('a rejected stage-level CAS uses the displayed revision and never advances or retries', async () => {
  const old = stage(fixture.complete);
  const legacy = { ...old, content: { ...old.content, draft: StageDraft.parse(readAidtProblemEntityDraft(old.content.draft, entity)) } };
  vi.mocked(saveAidtStage).mockRejectedValue(new ApiError(409, 'CONFLICT', { error: 'synthetic conflict' }));
  render(<AidtProblemChatReview {...props(legacy)} entityId={undefined} />);
  fireEvent.click(await screen.findByRole('button', { name: '确认本轮成果并保存' }));
  expect(await screen.findByText('小组草稿已更新，请核对最新版本后确认。')).toBeVisible();
  expect(saveAidtStage).toHaveBeenCalledTimes(1);
  expect(vi.mocked(saveAidtStage).mock.calls[0]?.[0]).toMatchObject({
    projectId: old.projectId, stageId: 1, expectedRevision: old.revision, sourceStageRevisions: [],
  });
  expect(screen.queryByText('本轮成果已确认并保存')).toBeNull();
  expect(screen.queryByRole('link', { name: '继续第2步' })).toBeNull();
});
