import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SurveyRuntime } from '@repo/contracts/survey-runtime';
import { parseSurveyDesignMarkdown, parseSurveyReportTemplateMarkdown, serializeSurveyPublicationMarkdown } from '@repo/contracts/survey-source';
import { LiveSurveyWorkspace } from '@/components/survey/live/survey-workspace';
const request=vi.hoisted(()=>vi.fn());
const router=vi.hoisted(()=>({replace:vi.fn(),push:vi.fn()}));
vi.mock('@/lib/survey/runtime-client',async(importOriginal)=>({...(await importOriginal<typeof import('@/lib/survey/runtime-client')>()),surveyRequest:request}));
vi.mock('next/navigation',()=>({useRouter:()=>router}));
const runtime=(patch:Partial<SurveyRuntime>={}):SurveyRuntime=>({id:'saved-survey',title:'已保存问卷',version:4,status:'draft',anonymity:'anonymous',answerRevision:0,reportBasisAnswerRevision:null,updatedAt:'2026-09-20T10:00:00.000Z',questions:[{id:'q1',title:'真实问题',type:'single',chapterId:'general',order:1,required:true,options:['甲','乙']}],template:{id:'template',title:'模板报告',sections:[]},responses:[],publication:null,report:null,reportBasisVersion:null,reportGeneratedAt:null,...patch});
beforeEach(()=>{request.mockReset();router.replace.mockReset();router.push.mockReset();});
const flushAutosave=async()=>{await act(async()=>{await new Promise(resolve=>setTimeout(resolve,1700));});};
const openOptionalReport=()=>{
 const report=screen.getByRole('group',{name:'分析报告（可选）'});
 fireEvent.click(report.querySelector('summary')!);
 return report;
};
describe('live survey workspace persistence',()=>{
 it('prevents an open appearance editor from overwriting an external logo after a focus refresh',async()=>{
  const appearance = {theme:'team',plain:false} as const;
  const next = {...appearance, logo: {src:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',height:36,position:'left',backing:false}} as const;
  request.mockResolvedValueOnce(runtime({appearance}))
   .mockResolvedValueOnce(runtime({appearance:{...appearance},version:5}))
   .mockResolvedValueOnce(runtime({appearance:next,version:6}));
  render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  const open = await screen.findByRole('button',{name:'问卷外观'});
  fireEvent.click(open);
  const panel = within(screen.getByRole('dialog'));
  fireEvent.click(panel.getByRole('button',{name:'消费调研'}));
  await act(async()=>{fireEvent.focus(window);});
  expect(panel.getByRole('button',{name:'应用外观'})).toBeEnabled();
  await act(async()=>{fireEvent.focus(window);});
  expect(panel.getByRole('button',{name:'应用外观'})).toBeDisabled();
  expect(panel.getByRole('alert')).toHaveTextContent('外观已更新');
  fireEvent.click(panel.getByRole('button',{name:'取消'}));
  fireEvent.click(open);
  const reopened = within(screen.getByRole('dialog'));
  expect(reopened.getByRole('button',{name:'应用外观'})).toBeEnabled();
  expect(reopened.getByRole('button',{name:'团队与成长'})).toHaveAttribute('aria-pressed','true');
  expect(reopened.getByRole('region',{name:'填写效果预览'}).querySelector('header img')).toHaveAttribute('src',next.logo.src);
  expect(request).toHaveBeenCalledTimes(3);
 });
 it('previews all themes without committing on cancel and autosaves appearance without changing Markdown',async()=>{
  const appearance = {theme:'team',plain:false} as const;
  request.mockResolvedValueOnce(runtime()).mockResolvedValueOnce(runtime({appearance,version:5}));
  render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  const open = await screen.findByRole('button',{name:'问卷外观'});
  fireEvent.click(open);
  const panel = within(screen.getByRole('dialog'));
  const themes = within(panel.getByRole('group',{name:'问卷主题'}));
  expect(themes.getAllByRole('button')).toHaveLength(12);
  fireEvent.click(panel.getByRole('radio',{name:'甲'}));
  fireEvent.click(themes.getByRole('button',{name:'团队与成长'}));
  expect(panel.getByRole('radio',{name:'甲'})).toBeChecked();
  const preview = panel.getByRole('region',{name:'填写效果预览'});
  expect(preview).toHaveAttribute('data-survey-theme','team');
  fireEvent.click(panel.getByLabelText('纯色背景'));
  expect(preview.querySelector('header img')).toBeNull();
  fireEvent.click(panel.getByRole('button',{name:'取消'}));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.click(open);
  const next = within(screen.getByRole('dialog'));
  expect(next.getByRole('button',{name:'品牌默认'})).toHaveAttribute('aria-pressed','true');
  fireEvent.click(next.getByRole('button',{name:'团队与成长'}));
  fireEvent.click(next.getByRole('button',{name:'应用外观'}));
  await flushAutosave();
  const save = request.mock.calls.find(([url])=>url==='/surveys/saved-survey/source');
  expect(save?.[1].body).toMatchObject({expectedVersion:4,appearance});
  expect(save?.[1].body.documents.design).not.toContain('appearance');
  expect(screen.getByRole('region',{name:'问卷封面'}).querySelector('img')).toHaveAttribute('src','/images/survey-team.svg');
  fireEvent.click(screen.getByRole('button',{name:'试填问卷'}));
  expect(screen.getByRole('region',{name:'问卷试填'})).toHaveAttribute('data-survey-theme','team');
 });
 it('saves before opening publish and stays in the designer when that save fails',async()=>{
  request.mockResolvedValueOnce(runtime()).mockRejectedValueOnce(new Error('保存服务暂不可用'));
  render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  fireEvent.change(await screen.findByLabelText('问卷名称'),{target:{value:'尚未保存的设计'}});
  fireEvent.click(screen.getByRole('button',{name:'发布回收'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('保存服务暂不可用');
  expect(screen.getByRole('region',{name:'问卷设计画布'})).toBeInTheDocument();
  expect(screen.getByLabelText('问卷名称')).toHaveValue('尚未保存的设计');
  request.mockResolvedValueOnce(runtime({title:'尚未保存的设计',version:5}));
  fireEvent.click(screen.getByRole('button',{name:'发布回收'}));
  expect(await screen.findByRole('region',{name:'问卷回收状态'})).toBeInTheDocument();
 });
 it('keeps a single header publish action and moves template saving into more actions',async()=>{
  request.mockResolvedValueOnce(runtime());
  render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  await screen.findByRole('button',{name:'编辑第 1 题：真实问题'});
  expect(screen.queryByRole('button',{name:'保存修改'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'使用问卷模板'})).not.toBeInTheDocument();
  expect(screen.queryByText('管理模板库')).not.toBeInTheDocument();
  expect(screen.queryByText('所有修改已保存')).not.toBeInTheDocument();
  const publish=screen.getByRole('button',{name:'发布回收'});
  expect(publish.closest('header')).not.toBeNull();
  expect(screen.queryByRole('button',{name:'保存为问卷模板'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'更多操作'}));
  fireEvent.click(screen.getByRole('button',{name:'保存为问卷模板'}));
  expect(screen.getByRole('dialog',{name:'保存为问卷模板'})).toBeInTheDocument();
 });
 it('puts real responses before the optional report area and keeps secondary operations grouped',async()=>{
  request.mockResolvedValueOnce(runtime({responses:[]}));
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="responses"/>);
  const responses=await screen.findByRole('region',{name:'答卷列表'});
  const report=screen.getByRole('group',{name:'分析报告（可选）'});
  expect(responses.compareDocumentPosition(report) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole('button',{name:'更多操作'})).toHaveAttribute('aria-expanded','false');
  expect(screen.queryByRole('button',{name:'设计报告模板（可选）'})).not.toBeInTheDocument();
 });
 it('preserves existing tags in canonical Markdown when applying an AI proposal without tags',async()=>{
  const original=runtime({tags:['客户调研']});
  request.mockResolvedValueOnce(original).mockResolvedValueOnce({markdown:'# AI 客户反馈\n\n## feedback [open]\n请描述体验\n',execution:{id:'85f6e172-8b43-4a75-a917-0e91742d1e8c',provider:'test',modelId:'model',generatedAt:'2026-09-28T00:00:00.000Z'},source:{kind:'text',sha256:'a'.repeat(64)}}).mockResolvedValueOnce(runtime({title:'AI 客户反馈',tags:['客户调研'],version:5}));
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="import"/>);
  fireEvent.change(await screen.findByLabelText('问卷需求'),{target:{value:'客户体验'}});
  fireEvent.click(screen.getByRole('button',{name:'生成问卷'}));
  await screen.findByLabelText('AI 提案 Markdown');
  fireEvent.click(screen.getByRole('button',{name:'应用到问卷'}));
  await screen.findByText('修改已保存',{}, {timeout:4000});
  expect(request).toHaveBeenLastCalledWith('/surveys/saved-survey/source',expect.objectContaining({body:expect.objectContaining({documents:expect.objectContaining({design:expect.stringContaining('客户调研')})})}),expect.anything());
  const persisted=parseSurveyDesignMarkdown(request.mock.calls.at(-1)![1].body.documents.design);
  expect(persisted.ok).toBe(true);
  if(persisted.ok){expect(persisted.draft.tags).toEqual(['客户调研']);expect(persisted.draft.questions[0]!.title).toBe('请描述体验');}
 });
 it('keeps project context when leaving the AI import step',async()=>{
  window.history.replaceState(null,'','/studio/survey/saved-survey?step=import&mode=ai&projectId=project-1');
  request.mockResolvedValueOnce(runtime());
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="import" creationMode="ai" projectId="project-1"/>);
  fireEvent.click(await screen.findByRole('button',{name:'跳过导入，空白设计'}));
  expect(window.location.pathname).toBe('/studio/survey/saved-survey/design');
  expect(window.location.search).toContain('projectId=project-1');
 });
 it('saves repeat policy and success Markdown through canonical publication source',async()=>{
  request.mockResolvedValueOnce(runtime()).mockResolvedValueOnce(runtime({version:5}));
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="publish"/>);
  fireEvent.click(await screen.findByRole('checkbox',{name:'同一浏览器限答一次'}));
  fireEvent.change(screen.getByLabelText('成功页 Markdown'),{target:{value:'# 感谢反馈'}});
  fireEvent.click(screen.getByRole('button',{name:'保存修改'}));
  await screen.findByText('修改已保存');
  expect(request).toHaveBeenLastCalledWith('/surveys/saved-survey/source',expect.objectContaining({body:expect.objectContaining({documents:expect.objectContaining({publication:serializeSurveyPublicationMarkdown({responseLimitScope:'browser',successMessageMarkdown:'# 感谢反馈'})})})}),expect.anything());
 });
 it('keeps title focus while saving without permitting concurrent edits',async()=>{
  let finish!:(value:SurveyRuntime)=>void;
  request.mockResolvedValueOnce(runtime()).mockImplementationOnce(()=>new Promise<SurveyRuntime>(resolve=>{finish=resolve;}));
  render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  const title=await screen.findByLabelText('问卷名称');title.focus();
  fireEvent.change(title,{target:{value:'保存中保留焦点'}});
  await flushAutosave();
  expect(screen.getByText('正在自动保存…')).toBeInTheDocument();
  expect(title).toHaveFocus();expect(title).not.toBeDisabled();expect(title).toHaveAttribute('readonly');
  await act(async()=>finish(runtime({title:'保存中保留焦点',version:5})));
  expect(title).toHaveFocus();expect(title).not.toHaveAttribute('readonly');
 });
 it('automatically persists applied valid changes on an existing draft',async()=>{
  request.mockResolvedValueOnce(runtime()).mockResolvedValueOnce(runtime({title:'自动保存后的标题',version:5}));
  render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  fireEvent.change(await screen.findByLabelText('问卷名称'),{target:{value:'自动保存后的标题'}});
  expect(await screen.findByText('修改已保存',{}, {timeout:4000})).toBeInTheDocument();
  expect(screen.getByLabelText('问卷名称')).toHaveValue('自动保存后的标题');
  expect(request).toHaveBeenLastCalledWith('/surveys/saved-survey/source',expect.objectContaining({method:'PUT',body:expect.objectContaining({expectedVersion:4,documents:expect.objectContaining({design:expect.stringContaining('# 自动保存后的标题')})})}),expect.anything());
 });
 it('does not repeatedly save after an automatic version conflict or discard local content',async()=>{
  const {SurveyConflictError}=await import('@/lib/survey/runtime-client');
 request.mockResolvedValueOnce(runtime()).mockRejectedValueOnce(new SurveyConflictError(null));
  render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  const title=await screen.findByLabelText('问卷名称');
  // Advance the real debounce logic without wall-clock sleeps competing with builds.
  vi.useFakeTimers();
  try {
   fireEvent.change(title,{target:{value:'保留我的标题'}});
   await act(async()=>{await vi.advanceTimersByTimeAsync(1600);});
   expect(screen.getByRole('alert')).toBeInTheDocument();
   expect(screen.getByLabelText('问卷名称')).toHaveValue('保留我的标题');
   expect(screen.getByRole('button',{name:'读取最新版本并保留我的修改'})).toBeInTheDocument();
   await act(async()=>{await vi.advanceTimersByTimeAsync(1700);});
   expect(request).toHaveBeenCalledTimes(2);
  } finally {vi.useRealTimers();}
 });
 it('does not manually save or publish valid Markdown before explicit application',async()=>{
  request.mockResolvedValueOnce(runtime());render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="import"/>);
  const source=await screen.findByLabelText('问卷 Markdown');
  fireEvent.change(source,{target:{value:'# 待校对\n\n## q2 [open]\n未确认的问题\n'}});
  fireEvent.click(screen.getByRole('button',{name:'保存修改'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('请先校对并应用 Markdown');
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button',{name:'3. 发布回收'}));
  fireEvent.click(screen.getByRole('button',{name:'开始回收'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('请先校对并应用 Markdown');
  expect(request).toHaveBeenCalledTimes(1);
 });
 it('keeps visual editing enabled while replacing a question title',async()=>{
  request.mockResolvedValueOnce(runtime());render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  fireEvent.click(await screen.findByRole('button',{name:'编辑第 1 题：真实问题'}));
  const title=screen.getByRole('textbox',{name:'问题内容'});
  fireEvent.change(title,{target:{value:''}});
  expect(title).toBeEnabled();
  fireEvent.change(title,{target:{value:'新问题 '}});
  expect(title).toBeEnabled();
 });
 it('shows the prototype design preview beside question settings and a clear publish action',async()=>{
  request.mockResolvedValueOnce(runtime());render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  expect(await screen.findByRole('complementary',{name:'实时预览'})).toBeInTheDocument();
  expect(screen.getByRole('region',{name:'题目设置'})).toBeInTheDocument();
  expect(screen.queryByRole('heading',{name:'AI 智能生成问卷'})).not.toBeInTheDocument();
  expect(screen.queryByLabelText('问卷 Markdown')).not.toBeInTheDocument();
  expect(screen.getByRole('heading',{name:'题型工具箱'})).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'发布回收'}));
  expect(screen.getByRole('button',{name:'开始回收'})).toBeInTheDocument();
  expect(screen.getByRole('region',{name:'问卷回收状态'})).toBeInTheDocument();
  expect(screen.getByRole('complementary',{name:'回收设置面板'})).toBeInTheDocument();
 });
 it('restores the visible workflow step when browser history changes',async()=>{
  window.history.replaceState(null,'','/studio/survey/saved-survey/design');
  request.mockResolvedValueOnce(runtime());
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="design"/>);
  fireEvent.click(await screen.findByRole('button',{name:'发布回收'}));
  expect(screen.getByRole('region',{name:'问卷回收状态'})).toBeInTheDocument();
  window.history.replaceState(null,'','/studio/survey/saved-survey/design');
  fireEvent(window,new PopStateEvent('popstate'));
  expect(screen.getByRole('region',{name:'问卷设计画布'})).toBeInTheDocument();
 });
 it('accepts a successful published template save without a second GET',async()=>{
  const original=runtime({publication:{token:'token',status:'collecting',version:4,expiresAt:'2026-10-20T10:00:00.000Z',questions:runtime().questions}});
  request.mockResolvedValueOnce(original).mockResolvedValueOnce({...original,version:5,template:{...original.template,title:'更新报告'}});
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="template"/>);
  fireEvent.change(await screen.findByLabelText('报告标题'),{target:{value:'更新报告'}});
  fireEvent.click(screen.getByRole('button',{name:'保存修改'}));
  await screen.findByText('报告模板已保存');
  expect(request).toHaveBeenCalledTimes(2);
 });
 it('locks projected question edits until changed Markdown is applied',async()=>{
  request.mockResolvedValueOnce(runtime());
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="import"/>);
  const source=await screen.findByLabelText('问卷 Markdown');
  fireEvent.change(source,{target:{value:'# 导入内容\n\n## q2 [open]\n新问题\n'}});
  expect(screen.queryByRole('button',{name:'新增题目'})).not.toBeInTheDocument();
  expect(source).toHaveValue('# 导入内容\n\n## q2 [open]\n新问题\n');
  await new Promise(resolve=>setTimeout(resolve,1700));
  expect(request).toHaveBeenCalledTimes(1);
 });
 it('preserves the local report template when keeping the local version after a conflict',async()=>{
  const {SurveyConflictError}=await import('@/lib/survey/runtime-client');
  const remote=runtime({version:5,template:{id:'remote',title:'远端报告模板',sections:[]}});
  request.mockResolvedValueOnce(runtime()).mockRejectedValueOnce(new SurveyConflictError(null)).mockResolvedValueOnce(remote).mockResolvedValueOnce({...remote,version:6});
  render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  await screen.findByLabelText('问卷名称');
  fireEvent.change(screen.getByLabelText('问卷名称'),{target:{value:'本地设计'}});
  await flushAutosave();
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button',{name:'读取最新版本并保留我的修改'}));
  fireEvent.click(await screen.findByRole('button',{name:'确认保留本地版本'}));
  await flushAutosave();
  await screen.findByText('修改已保存');
  expect(request).toHaveBeenLastCalledWith('/surveys/saved-survey/source',expect.objectContaining({body:expect.objectContaining({expectedVersion:5,documents:expect.objectContaining({reportTemplate:expect.stringContaining('模板报告')})})}),expect.anything());
 });
 it('inserts replacement tokens in survey names literally',async()=>{
  request.mockResolvedValueOnce(runtime());render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  fireEvent.change(await screen.findByLabelText('问卷名称'),{target:{value:'标题 $& 测试'}});
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('问卷名称')).toHaveValue('标题 $& 测试');
 });
 it('reuses the created draft when saving its source fails',async()=>{
  request.mockResolvedValueOnce(runtime({id:'created-draft',version:1,title:'未命名问卷'})).mockRejectedValueOnce(new Error('源文档暂时保存失败'));
  render(<LiveSurveyWorkspace surveyId="new"/>);
  await screen.findByLabelText('问卷名称'); fireEvent.click(screen.getByRole('button',{name:'发布回收'}));
  await screen.findByRole('alert');
  expect(router.replace).toHaveBeenCalledWith('/studio/survey/created-draft/design');
  request.mockResolvedValueOnce(runtime({id:'created-draft',version:2,title:'未命名问卷'}));
  fireEvent.click(screen.getByRole('button',{name:'重试保存'}));
  await screen.findByText('修改已保存');
  expect(request.mock.calls.filter(([path,options])=>path==='/surveys' && options?.method==='POST')).toHaveLength(1);
 });
 it('loads the conflicting remote version without discarding local Markdown',async()=>{
  const {SurveyConflictError}=await import('@/lib/survey/runtime-client');
  request.mockResolvedValueOnce(runtime()).mockRejectedValueOnce(new SurveyConflictError(null)).mockResolvedValueOnce(runtime({version:5,title:'其他人的修改'}));
  render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  await screen.findByDisplayValue('已保存问卷');
  fireEvent.change(screen.getByLabelText('问卷名称'),{target:{value:'我的修改'}});
  await flushAutosave();
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button',{name:'读取最新版本并保留我的修改'}));
  expect((await screen.findByLabelText('远端 Markdown') as HTMLTextAreaElement).value).toContain('# 其他人的修改');
  expect(screen.getByLabelText('问卷名称')).toHaveValue('我的修改');
  expect(screen.getByRole('button',{name:'确认保留本地版本'})).toBeEnabled();
 });
 it('offers four primary steps with direct access to analysis',async()=>{
  request.mockResolvedValueOnce(runtime());
  render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  await screen.findByDisplayValue('已保存问卷');
  const workflow=screen.getByRole('navigation',{name:'问卷工作流'});
  expect(workflow.querySelectorAll('button')).toHaveLength(4);
  expect(screen.getByRole('button',{name:'4. 分析与报告'})).toBeVisible();
  expect(screen.getByRole('button',{name:'1. 设计问卷'})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'2. 发布回收'})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'3. 查看答卷'})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'1. 设计问卷'})).toHaveAttribute('aria-current','step');
  expect(screen.queryByLabelText('问卷 Markdown')).not.toBeInTheDocument();
  expect(screen.queryByRole('heading',{name:'AI 智能生成问卷'})).not.toBeInTheDocument();
  expect(request).toHaveBeenCalledTimes(1);
 });
 it('keeps the design step active while editing the optional report template',async()=>{
  request.mockResolvedValueOnce(runtime());
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="template"/>);
  await screen.findByRole('navigation',{name:'问卷工作流'});
  expect(screen.getByRole('button',{name:'1. 设计问卷'})).toHaveAttribute('aria-current','step');
  expect(screen.getByRole('button',{name:'2. 发布回收'})).not.toHaveAttribute('aria-current');
 });
 it('shows optional report-template and latest-report readiness without blocking responses',async()=>{
  request.mockResolvedValueOnce(runtime());
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="responses"/>);
  await screen.findByRole('region',{name:'答卷列表'});
  const readiness=openOptionalReport();
  expect(readiness).toHaveTextContent('可直接使用默认模板');
  expect(readiness).toHaveTextContent('未生成');
  expect(screen.getByRole('region',{name:'答卷列表'})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'设计报告模板'})).toBeInTheDocument();
 });
 it('closes the optional actions menu after choosing an action',async()=>{
 request.mockResolvedValueOnce(runtime());
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="design"/>);
  await screen.findByRole('region',{name:'问卷设计画布'});
  const trigger=screen.getByRole('button',{name:'更多操作'});
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded','true');
  fireEvent.click(screen.getByRole('button',{name:'设计报告模板（可选）'}));
  expect(trigger).toHaveAttribute('aria-expanded','false');
 });
 it('uses an AI import step before the four primary steps and enters a clean designer after applying Markdown',async()=>{
  request.mockResolvedValueOnce(runtime()).mockResolvedValueOnce({markdown:'# AI 草稿\n\n## feedback [open]\n请描述体验\n',execution:{id:'85f6e172-8b43-4a75-a917-0e91742d1e8c',provider:'test',modelId:'model',generatedAt:'2026-09-28T00:00:00.000Z'},source:{kind:'text',sha256:'a'.repeat(64)}});
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="import" creationMode="ai"/>);
  expect(await screen.findByRole('region',{name:'导入内容步骤'})).toBeInTheDocument();
  expect(screen.getByRole('navigation',{name:'问卷工作流'}).querySelectorAll('button')).toHaveLength(5);
  expect(screen.getByRole('button',{name:'5. 分析与报告'})).toBeVisible();
  fireEvent.change(screen.getByLabelText('问卷需求'),{target:{value:'客户体验'}});
  fireEvent.click(screen.getByRole('button',{name:'生成问卷'}));
  await screen.findByLabelText('AI 提案 Markdown');
  fireEvent.click(screen.getByRole('button',{name:'应用到问卷'}));
  expect(screen.getByRole('region',{name:'问卷设计画布'})).toBeInTheDocument();
  expect(screen.queryByRole('heading',{name:'AI 智能生成问卷'})).not.toBeInTheDocument();
  expect(screen.queryByLabelText('问卷 Markdown')).not.toBeInTheDocument();
 });
 it('retains unsaved inputs when saving fails and never shows a success notice',async()=>{
  request.mockResolvedValueOnce(runtime()).mockRejectedValueOnce(new Error('版本冲突，请刷新后重试'));
  render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  await screen.findByDisplayValue('已保存问卷');
  fireEvent.change(screen.getByLabelText('问卷名称'),{target:{value:'尚未保存的新标题'}});
  await flushAutosave();
  expect(await screen.findByRole('alert')).toHaveTextContent('版本冲突');
  expect(screen.getByLabelText('问卷名称')).toHaveValue('尚未保存的新标题');
  expect(screen.getByText('有未保存修改')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('保存失败，修改仍保留');
  expect(screen.getByRole('button',{name:'重试保存'})).toBeEnabled();
  expect(screen.queryByText('修改已保存')).not.toBeInTheDocument();
  expect(request).toHaveBeenLastCalledWith('/surveys/saved-survey/source',expect.objectContaining({method:'PUT',body:expect.objectContaining({expectedVersion:4,documents:expect.objectContaining({design:expect.stringContaining('# 尚未保存的新标题')})})}),expect.anything());
 });
 it('shows a dedicated saving state while a manual save is pending',async()=>{
  let finishSave:(value:SurveyRuntime)=>void=()=>undefined;
  request.mockResolvedValueOnce(runtime()).mockReturnValueOnce(new Promise<SurveyRuntime>(resolve=>{finishSave=resolve;}));
  render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  await screen.findByDisplayValue('已保存问卷');
  fireEvent.change(screen.getByLabelText('问卷名称'),{target:{value:'等待保存的标题'}});
  await flushAutosave();
  expect(screen.getByText('正在自动保存…')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'发布回收'})).toBeDisabled();
  await act(async()=>finishSave(runtime({title:'等待保存的标题',version:5})));
  await screen.findByText('修改已保存');
 });
 it('accepts only the returned saved runtime, including its canonical title and version',async()=>{
  request.mockResolvedValueOnce(runtime()).mockResolvedValueOnce(runtime({title:'服务端保存的标题',version:5}));
  render(<LiveSurveyWorkspace surveyId="saved-survey"/>);
  await screen.findByDisplayValue('已保存问卷');
  fireEvent.change(screen.getByLabelText('问卷名称'),{target:{value:'提交的标题'}});
  await flushAutosave();
  await screen.findByText('修改已保存');
  expect(screen.getByLabelText('问卷名称')).toHaveValue('服务端保存的标题');
  expect(screen.getByRole('button',{name:'发布回收'})).toBeEnabled();
  fireEvent.change(screen.getByLabelText('问卷名称'),{target:{value:'再次修改'}});
  expect(screen.getByText('有未保存修改')).toBeInTheDocument();
  expect(screen.queryByText('修改已保存')).not.toBeInTheDocument();
  request.mockResolvedValueOnce(runtime({version:6,title:'再次修改'}));
  await flushAutosave();
  expect(await screen.findByText('修改已保存')).toBeInTheDocument();
  await waitFor(()=>expect(request).toHaveBeenCalledWith('/surveys/saved-survey/source',expect.objectContaining({body:expect.objectContaining({expectedVersion:5})}),expect.anything()));
 });
 it('refreshes the draft and write version together when another tab saves a design', async () => {
  request.mockResolvedValueOnce(runtime()).mockResolvedValueOnce(runtime({ title: '另一个窗口的标题', version: 5 }));
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="design" />);
  await screen.findByDisplayValue('已保存问卷');
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  expect(screen.getByLabelText('问卷名称')).toHaveValue('另一个窗口的标题');
  await flushAutosave();
  expect(request).toHaveBeenCalledTimes(2);
 });
 it('blocks sharing after the response set changes even when the previous report met the sample threshold', async () => {
  const report = { id:'r', title:'旧样本报告', sections:[], issues:[], sampleSummary:{total:8, included:8, excluded:0, pendingReview:0} };
  request.mockResolvedValueOnce(runtime({report, reportBasisVersion:3, answerRevision:2, reportBasisAnswerRevision:1}));
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="report" />);
  expect(await screen.findByRole('button', {name:'导出 Word'})).toBeDisabled();
  expect(screen.getByRole('button', {name:'导出 PDF'})).toBeDisabled();
  expect(screen.getByRole('button', {name:'导出 Markdown'})).toBeDisabled();
  expect(screen.queryByLabelText('报告 Markdown')).toBeNull();
 });
 it('marks an older report stale while preserving it and clears the warning after generation returns',async()=>{
  const report={id:'report',title:'上次生成报告',sections:[{id:'s',title:'真实章节',blocks:[]}],issues:[]};
  request.mockResolvedValueOnce(runtime({report,reportBasisVersion:3,answerRevision:1,reportBasisAnswerRevision:0,reportGeneratedAt:'2026-09-19T10:00:00.000Z'})).mockResolvedValueOnce(runtime({version:5,answerRevision:1,reportBasisAnswerRevision:1,report:{...report,title:'新生成报告'},reportBasisVersion:4,reportGeneratedAt:'2026-09-20T10:00:00.000Z'}));
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="report"/>);
  await screen.findByRole('heading',{name:'上次生成报告'});
  expect(screen.getByText(/当前展示上次生成的报告/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'重新生成报告'}));
  await screen.findByRole('heading',{name:'新生成报告'});
  expect(screen.queryByText(/当前展示上次生成的报告/)).not.toBeInTheDocument();
  expect(request).toHaveBeenLastCalledWith('/surveys/saved-survey/report',{method:'POST',body:{expectedVersion:4}},expect.anything());
 });
 it('shows report-template revisions as stale in response readiness, even without new answers',async()=>{
  const report={id:'report',title:'旧模板生成的报告',sections:[{id:'s',title:'真实章节',blocks:[]}],issues:[]};
  request.mockResolvedValueOnce(runtime({version:5,report,reportBasisVersion:3,answerRevision:0,reportBasisAnswerRevision:0,reportGeneratedAt:'2026-09-19T10:00:00.000Z'}));
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="responses"/>);
  await screen.findByRole('region',{name:'答卷列表'});
  expect(openOptionalReport()).toHaveTextContent('模板或答卷已有更新，可重新生成报告');
 });
 it('keeps exports disabled with a clear privacy reason until the report reaches the sharing threshold',async()=>{
  const report={id:'report',title:'受保护报告',issues:[],sampleSummary:{total:4,pendingReview:0,excluded:1,included:3},sections:[{id:'s',title:'章节',blocks:[]}]};
  request.mockResolvedValueOnce(runtime({report,reportBasisVersion:4,reportBasisAnswerRevision:0}));
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="report"/>);
  expect(await screen.findByTestId('survey-report-share-privacy-warning')).toHaveTextContent('纳入分析的样本不足 8 份');
  expect(screen.getByRole('button',{name:'导出 Word'})).toBeDisabled();
  expect(screen.getByRole('button',{name:'导出 PDF'})).toBeDisabled();
 });
 it('keeps the respondent collection link available while a small report is protected',async()=>{
  const report={id:'report',title:'受保护报告',issues:[],sampleSummary:{total:1,pendingReview:0,excluded:0,included:1},sections:[{id:'s',title:'章节',blocks:[]}]};
  request.mockResolvedValueOnce(runtime({status:'collecting',report,publication:{token:'collecting-link',status:'collecting',version:4,expiresAt:new Date(Date.now()+86_400_000).toISOString(),questions:[{id:'q1',title:'真实问题',type:'single',chapterId:'general',order:1,required:true,options:['甲','乙']}]}}));
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="publish"/>);
  expect(await screen.findByLabelText('答题链接')).toHaveValue('http://localhost:3000/surveys/collecting-link');
  expect(screen.getByRole('button',{name:'复制答题链接'})).toBeEnabled();
  expect(screen.getByRole('region',{name:'回收数据'})).toHaveTextContent('已收到答卷');
  expect(screen.getByRole('complementary',{name:'回收设置面板'})).toHaveTextContent('截止时间');
  expect(screen.getByRole('region',{name:'最近回收动态'})).toHaveTextContent('暂无答卷');
 });
 it('does not advertise an expired collection as accepting new answers',async()=>{
  request.mockResolvedValueOnce(runtime({status:'collecting',publication:{token:'expired-link',status:'collecting',version:4,expiresAt:'2020-01-01T00:00:00.000Z',questions:[{id:'q1',title:'真实问题',type:'single',chapterId:'general',order:1,required:true,options:['甲','乙']}]}}));
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="publish"/>);
  expect(await screen.findByRole('heading',{name:'问卷已到截止时间'})).toBeInTheDocument();
  expect(screen.getByRole('region',{name:'问卷回收状态'})).toHaveTextContent('当前链接不再接受新答卷');
  expect(screen.queryByRole('button',{name:'复制答题链接'})).not.toBeInTheDocument();
 });
 it('does not replace a failed load with prototype questions',async()=>{
  request.mockRejectedValueOnce(new Error('问卷不存在或无访问权限'));
  render(<LiveSurveyWorkspace surveyId="private"/>);
  expect(await screen.findByRole('alert')).toHaveTextContent('无访问权限');
  expect(screen.queryByTestId('survey-design-question-Q01')).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'新增题目'})).not.toBeInTheDocument();
 });
 it('sends an explicit reason when excluding a response from analysis',async()=>{
  const response={id:'answer-1',analysis:'included' as const,quality:'normal' as const,role:'未填写',companySize:'未填写',submittedAt:'2026-09-20T11:00:00.000Z',durationSeconds:20,answers:[{questionId:'q1',value:'甲'}]};
  request.mockResolvedValueOnce(runtime({status:'closed',responses:[response]})).mockResolvedValueOnce(runtime({status:'closed',version:5,responses:[{...response,analysis:'excluded',exclusionReason:'重复测试提交'}]}));
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="responses"/>);
  await screen.findByRole('region',{name:'答卷列表'});
  expect(openOptionalReport()).toHaveTextContent('尚未生成；可直接使用默认模板');
  fireEvent.click(await screen.findByRole('button',{name:'查看完整答卷'}));
  fireEvent.change(screen.getByLabelText('排除分析原因'),{target:{value:'重复测试提交'}});
  fireEvent.click(screen.getByRole('button',{name:'排除分析'}));
  await waitFor(()=>expect(request).toHaveBeenLastCalledWith('/surveys/saved-survey/responses/answer-1',{
    method:'PATCH',body:{expectedVersion:4,analysis:'excluded',exclusionReason:'重复测试提交'},
  }));
  expect(await screen.findByText('排除原因：重复测试提交')).toBeInTheDocument();
 });
});


describe('report template unbinding persistence',()=>{
 const boundRuntime=():SurveyRuntime=>runtime({tags:['保留标签'],template:{id:'bound-template',title:'坏映射报告',sections:[{id:'bad-section',title:'分析',blocks:[{id:'bad-block',title:'已删除题目',type:'bar',questionIds:['missing-question'],statistic:'distribution',samplePolicy:'valid',minGroupSize:5}]}]}});
 it('clears local mapping blockers immediately and autosaves an optional empty report template that survives reload',async()=>{
  const original=boundRuntime();let persisted:SurveyRuntime=original;
  request.mockResolvedValueOnce(original).mockImplementationOnce(async(_path:string,options:{body:{documents:{reportTemplate:string}}})=>{
   const parsed=parseSurveyReportTemplateMarkdown(options.body.documents.reportTemplate);
   if(!parsed.ok)throw new Error('invalid saved report document');
   persisted={...original,version:5,template:parsed.template};return persisted;
  });
  const view=render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="template"/>);
  await screen.findByRole('button',{name:'不使用报告模板'});
  expect(screen.getByRole('region',{name:'设计检查'})).not.toHaveTextContent('设计检查通过');
  fireEvent.click(screen.getByRole('button',{name:'不使用报告模板'}));
  expect(screen.getByRole('region',{name:'设计检查'})).toHaveTextContent('设计检查通过');
  expect(screen.queryByText('部分内容块需要配置或补充数据，请检查对应内容块。')).not.toBeInTheDocument();
  expect(request).toHaveBeenCalledTimes(1);
  await flushAutosave();
  expect(request).toHaveBeenLastCalledWith('/surveys/saved-survey/source',expect.objectContaining({method:'PUT',body:expect.objectContaining({expectedVersion:4})}),expect.anything());
  expect(persisted.template.sections).toEqual([]);expect(persisted.questions).toEqual(original.questions);expect(persisted.tags).toEqual(original.tags);
  view.unmount();request.mockResolvedValueOnce(structuredClone(persisted));
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="template"/>);
  await screen.findByLabelText('报告标题');
  expect(screen.queryByRole('button',{name:'不使用报告模板'})).not.toBeInTheDocument();
  expect(screen.getByRole('region',{name:'设计检查'})).toHaveTextContent('设计检查通过');
  expect(request).toHaveBeenCalledTimes(3);
 });
 it('autosaves only report configuration on a published survey while preserving its questions, publication, batches and old report',async()=>{
  const original=boundRuntime();
  const publication={token:'frozen-token',version:4,status:'collecting' as const,expiresAt:'2030-10-20T10:00:00.000Z',questions:original.questions};
  const batch={...publication,id:'original-batch',createdAt:'2026-09-20T10:00:00.000Z',closedAt:null};
  const report={id:'old-report',title:'旧报告应保留',sections:[{id:'s',title:'旧报告章节',blocks:[]}],issues:[]};
  const published=runtime({...original,status:'collecting',publication,collectionBatches:[batch],activeCollectionBatchId:batch.id,report,reportBasisVersion:3,reportBasisAnswerRevision:0});
  let saved:SurveyRuntime=published;
  request.mockResolvedValueOnce(published).mockImplementationOnce(async(_path:string,options:{body:{template:SurveyRuntime['template']}})=>{
   saved={...published,version:5,template:options.body.template};return saved;
  });
  render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="template"/>);
  fireEvent.click(await screen.findByRole('button',{name:'不使用报告模板'}));
  await flushAutosave();
  expect(request).toHaveBeenLastCalledWith('/surveys/saved-survey',expect.objectContaining({method:'PUT',body:expect.objectContaining({expectedVersion:4,questions:published.questions,tags:published.tags,template:expect.objectContaining({sections:[]})})}),expect.anything());
  expect(saved.publication).toEqual(publication);expect(saved.collectionBatches).toEqual([batch]);expect(saved.questions).toEqual(published.questions);expect(saved.report).toEqual(report);
  fireEvent.click(screen.getByRole('button',{name:'更多操作'}));
  fireEvent.click(screen.getByRole('button',{name:'分析报告（可选）'}));
  await screen.findByRole('heading',{name:'旧报告应保留'});
  expect(screen.getByText(/当前展示上次生成的报告/)).toBeInTheDocument();
  request.mockResolvedValueOnce({...saved,version:6,report:{...report,title:'新报告'},reportBasisVersion:5});
  fireEvent.click(screen.getByRole('button',{name:'重新生成报告'}));
  await screen.findByRole('heading',{name:'新报告'});
  expect(screen.queryByText(/当前展示上次生成的报告/)).not.toBeInTheDocument();
 });
});

it('keeps ordinary report template title edits unsaved until explicit save',async()=>{
 request.mockResolvedValueOnce(runtime());
 render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="template"/>);
 fireEvent.change(await screen.findByLabelText('报告标题'),{target:{value:'仅预览的新标题'}});
 await flushAutosave();
 expect(request).toHaveBeenCalledTimes(1);
 expect(screen.getByLabelText('报告标题')).toHaveValue('仅预览的新标题');
});

it('reloads remote answers on window focus without a full page reload',async()=>{
 request.mockResolvedValue(runtime());
 render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="responses"/>);
 await screen.findByRole('region',{name:'答卷列表'});
 const calls=request.mock.calls.length;
 fireEvent(window,new Event('focus'));
 await waitFor(()=>expect(request.mock.calls.length).toBeGreaterThan(calls));
});
it('updates waiting collection status when the scheduled start boundary passes',async()=>{
 vi.useFakeTimers({toFake:['setTimeout','clearTimeout','Date']});
 try {
  const now=Date.now();
  const publication={version:1,token:'token',status:'collecting' as const,startsAt:new Date(now+1000).toISOString(),expiresAt:new Date(now+60000).toISOString(),questions:runtime().questions};
  request.mockResolvedValue(runtime({status:'collecting',publication}));
  await act(async()=>{render(<LiveSurveyWorkspace surveyId="saved-survey" initialStep="publish"/>);});
  expect(screen.getByRole('heading',{name:'问卷等待开始'})).toBeInTheDocument();
  await act(async()=>{await vi.advanceTimersByTimeAsync(1002);});
  expect(screen.getByRole('heading',{name:'问卷正在回收中'})).toBeInTheDocument();
 }finally{vi.useRealTimers();}
});
