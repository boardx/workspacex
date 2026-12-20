import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ResearchIntake } from '@/components/research-studio/research-intake';
const m = vi.hoisted(() => ({ confirm: vi.fn(), create: vi.fn(), get: vi.fn(), execute: vi.fn() }));
vi.mock('@/lib/guided-research-api', () => ({ confirmResearchBrief: m.confirm, createGuidedResearchSession: m.create, getResearchRuntime: m.get, executeResearchRuntime: m.execute }));
vi.mock('@/components/session/session-provider', () => ({ useOptionalSession: () => null }));
vi.mock('@/components/itv/interview-voice-input', () => ({ InterviewVoiceInput: () => null }));
vi.mock('@/components/research-studio/guided-research-step-layout', () => ({ GuidedResearchStepLayout: (p: any) => p.children }));
afterEach(() => { cleanup(); vi.clearAllMocks(); localStorage.clear(); sessionStorage.clear(); });
it('persists online search before opening the plan', async () => {
 const runtime = { sessionId: 'grs-mode', version: 0, currentNode: 'brief', planRevision: 0, errorCode: null, sourcePolicy: { mode: 'open', domains: [], internalSourceIds: ['already-selected'], revision: 1 } };
 m.create.mockResolvedValue({ sessionId: 'grs-mode' }); m.get.mockResolvedValue(runtime);
 m.execute.mockImplementation(async (input: any) => ({ ...runtime, version: 1, sourcePolicy: input.sourcePolicy }));
 const next = vi.fn();
 render(<ResearchIntake session={null} workflow={null} onPending={vi.fn()} onSession={vi.fn()} onWorkflow={vi.fn()} onNavigate={next} />);
 fireEvent.change(screen.getByTestId('research-brief-goal'), { target: { value: '仅分析已提供的测试描述，保留材料缺口' } });
 expect(screen.queryByRole('radio')).not.toBeInTheDocument();
 expect(screen.getByText('生成报告需要联网检索公开来源。')).toBeVisible();
 fireEvent.click(screen.getByTestId('research-confirm-brief'));
 await waitFor(() => expect(m.execute).toHaveBeenCalled());
 expect(m.execute.mock.calls[0]![0]).toMatchObject({ action: 'refine_source_policy', sourcePolicy: { mode: 'open', revision: 2, internalSourceIds: ['already-selected'] } });
 await waitFor(() => expect(next).toHaveBeenCalledWith('outline', 'grs-mode'));
 expect(m.execute.mock.invocationCallOrder[0]!).toBeLessThan(next.mock.invocationCallOrder[0]!);
});

function begin(onCreated?: (sessionId: string) => Promise<void>) {
 const next = vi.fn();
 const view = render(<ResearchIntake session={null} workflow={null} onCreated={onCreated} onPending={vi.fn()} onSession={vi.fn()} onWorkflow={vi.fn()} onNavigate={next} />);
 fireEvent.change(screen.getByTestId('research-brief-goal'), { target: { value: '只使用获准的测试材料' } });
 fireEvent.click(screen.getByTestId('research-confirm-brief'));
 return { ...view, next };
}
it('reads runtime while linking the project but waits for the link before writing or navigating', async () => {
 const runtime = { sessionId: 'grs-mode', version: 0, currentNode: 'brief' };
 let finishLink!: () => void;
 const link = vi.fn(() => new Promise<void>(resolve => { finishLink = resolve; }));
 m.create.mockResolvedValue(runtime);
 m.get.mockResolvedValue(runtime);
 m.execute.mockResolvedValue({ ...runtime, version: 1, sourcePolicy: { mode: 'open' } });
 const view = begin(link);
 await waitFor(() => expect(link).toHaveBeenCalledWith(runtime.sessionId));
 expect(m.get).toHaveBeenCalledOnce();
 expect(m.get.mock.calls[0]![0]).toBe(runtime.sessionId);
 expect(m.execute).not.toHaveBeenCalled();
 expect(view.next).not.toHaveBeenCalled();
 await act(async () => { finishLink(); });
 expect(m.execute).toHaveBeenCalledOnce();
 expect(view.next).toHaveBeenCalledWith('outline', runtime.sessionId);
});
it('stops on link failure and reuses the creation key when the user retries', async () => {
 const link = vi.fn().mockRejectedValueOnce(new Error('link failed')).mockResolvedValue(undefined);
 m.create.mockResolvedValue({ sessionId: 'grs-mode' });
 m.get.mockResolvedValueOnce({ sessionId: 'grs-mode', version: 0, currentNode: 'brief' })
   .mockResolvedValue({ sessionId: 'grs-mode', version: 1, currentNode: 'brief', sourcePolicy: { mode: 'open' } });
 const view = begin(link);
 await screen.findByTestId('err-research-create');
 expect(m.execute).not.toHaveBeenCalled();
 expect(view.next).not.toHaveBeenCalled();
 fireEvent.click(screen.getByTestId('research-confirm-brief'));
 await waitFor(() => expect(view.next).toHaveBeenCalledOnce());
 expect(m.create.mock.calls[0]![0].idempotencyKey).toBeTruthy();
 expect(m.create.mock.calls[1]![0].idempotencyKey).toBe(m.create.mock.calls[0]![0].idempotencyKey);
 expect(m.get).toHaveBeenCalledTimes(2);
 expect(m.execute).not.toHaveBeenCalled();
});
it('retries only the read once when the runtime stays unavailable', async () => {
 const link = vi.fn().mockResolvedValue(undefined);
 m.create.mockResolvedValue({ sessionId: 'grs-mode' });
 m.get.mockRejectedValue(new Error('read failed'));
 const view = begin(link);
 await screen.findByTestId('err-research-create');
 expect(m.create).toHaveBeenCalledOnce();
 expect(link).toHaveBeenCalledOnce();
 expect(m.get).toHaveBeenCalledTimes(2);
 expect(m.execute).not.toHaveBeenCalled();
 expect(view.next).not.toHaveBeenCalled();
});
it('does not retry a failed read after leaving while the project link is pending', async () => {
 let finishLink!: () => void;
 m.create.mockResolvedValue({ sessionId: 'grs-mode' });
 m.get.mockRejectedValue(new Error('read failed'));
 const view = begin(() => new Promise<void>(resolve => { finishLink = resolve; }));
 await waitFor(() => expect(m.get).toHaveBeenCalledOnce());
 view.unmount();
 await act(async () => { finishLink(); });
 expect(m.get).toHaveBeenCalledOnce();
 expect(m.execute).not.toHaveBeenCalled();
 expect(view.next).not.toHaveBeenCalled();
});
it('does not navigate after leaving while the source policy write is pending', async () => {
 const runtime = { sessionId: 'grs-mode', version: 0, currentNode: 'brief', planRevision: 0, errorCode: null };
 let finish!: (value: unknown) => void;
 m.create.mockResolvedValue({ sessionId: 'grs-mode' }); m.get.mockResolvedValue(runtime);
 m.execute.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
 const view = begin();
 await waitFor(() => expect(m.execute).toHaveBeenCalledTimes(1)); view.unmount();
 finish({ ...runtime, version: 1, sourcePolicy: { mode: 'open' } });
 await waitFor(() => expect(m.execute).toHaveResolved());
 expect(view.next).not.toHaveBeenCalled();
});
it('reuses an already persisted matching policy without a second steering command', async () => {
 m.create.mockResolvedValue({ sessionId: 'grs-mode' });
 m.get.mockResolvedValue({ sessionId: 'grs-mode', version: 1, currentNode: 'brief', errorCode: null, sourcePolicy: { mode: 'open' } });
 const view = begin();
 await waitFor(() => expect(view.next).toHaveBeenCalledWith('outline', 'grs-mode'));
 expect(m.execute).not.toHaveBeenCalled();
});
it.each([0, 2])('binds policy command identity to the loaded version %i', async version => {
 const runtime = { sessionId: 'grs-mode', version, currentNode: 'brief', planRevision: 0, errorCode: null, sourcePolicy: { mode: 'prioritize', domains: [], internalSourceIds: [], revision: 1 } };
 m.create.mockResolvedValue({ sessionId: 'grs-mode' }); m.get.mockResolvedValue(runtime);
 m.execute.mockImplementation(async (input: any) => ({ ...runtime, version: version + 1, sourcePolicy: input.sourcePolicy }));
 const view = begin();
 await waitFor(() => expect(view.next).toHaveBeenCalled());
 expect(m.execute.mock.calls[0]![0]).toMatchObject({ requestId: `source-policy-grs-mode-${version}-open`, idempotencyKey: `source-policy-grs-mode-${version}-open`, expectedVersion: version });
});

it('preserves local edits on an identical refresh and ignores confirmation after leaving', async () => {
 const session = { sessionId: 'existing', briefVersion: 1, brief: { topic: 'Habitat', goal: 'Survey', timeRange: '', region: '', focus: '' } } as NonNullable<Parameters<typeof ResearchIntake>[0]['session']>;
 const props = { sessionId: session.sessionId, session, workflow: null, onPending: vi.fn(), onSession: vi.fn(), onWorkflow: vi.fn(), onNavigate: vi.fn(), onClear: vi.fn() };
 let finish!: () => void;
 m.confirm.mockImplementation(() => new Promise(resolve => { finish = () => resolve(session); }));
 const view = render(<ResearchIntake {...props}/>);
 fireEvent.change(screen.getByTestId('research-brief-goal'), { target: { value: 'Draft observation' } });
 view.rerender(<ResearchIntake {...props} session={{ ...session, brief: { ...session.brief } }}/>);
 expect(screen.getByTestId('research-brief-goal')).toHaveValue('Draft observation');
 fireEvent.click(screen.getByTestId('research-confirm-brief'));
 expect(m.confirm).toHaveBeenCalledOnce();
 view.unmount();
 await act(async () => { finish(); });
 expect(props.onNavigate).not.toHaveBeenCalled();
 expect(props.onSession).not.toHaveBeenCalled();
 expect(props.onClear).not.toHaveBeenCalled();
});

vi.mock('@/lib/live-files', () => ({ listProjectArtifacts: vi.fn(async () => ({ nodes: [{ artifactId: 'doc1', name: '流程说明' }], cursor: null })) }));
it.each([true,false])('requires acknowledged project file selection before navigating (saved=%s)', async saved => {
 const next = vi.fn();
 const runtime = { sessionId: 'grs-files', version: 0, currentNode: 'brief', planRevision: 0, errorCode: null };
 m.create.mockResolvedValue({ sessionId: 'grs-files' });
 m.get.mockResolvedValue(runtime);
 m.execute.mockResolvedValue({ ...runtime, version: 1, sourcePolicy: {mode:'open', internalSourceIds: saved ? ['doc1'] : []} });
 render(<ResearchIntake projectId="project" session={null} workflow={null} onPending={vi.fn()} onSession={vi.fn()} onWorkflow={vi.fn()} onNavigate={next} />);
 fireEvent.change(screen.getByTestId('research-brief-goal'), {target:{value:'客服 AI 转型'}});
 fireEvent.click(screen.getByLabelText('同时使用项目文件'));
 expect(screen.getByTestId('research-confirm-brief')).toBeDisabled();
 fireEvent.click(await screen.findByLabelText('流程说明'));
 fireEvent.click(screen.getByTestId('research-confirm-brief'));
 await waitFor(() => expect(m.execute).toHaveBeenCalled());
 expect(m.execute.mock.calls[0]![0].sourcePolicy).toMatchObject({mode:'open', internalSourceIds:['doc1']});
 if (saved) await waitFor(() => expect(next).toHaveBeenCalledWith('outline','grs-files'));
 else {
   await screen.findByTestId('research-confirm-brief');
   expect(next).not.toHaveBeenCalled();
 }
});

it('protects the original goal and submits multiline text only with a deliberate shortcut', () => {
 const confirm = vi.fn();
 render(<ResearchIntake session={null} workflow={null} onPending={vi.fn()} onSession={vi.fn()} onWorkflow={vi.fn()} onNavigate={vi.fn()} onConfirmBrief={confirm} />);
 const input = screen.getByTestId('research-brief-goal');
 fireEvent.change(input, {target: {value: '第一行\n第二行'}});
 fireEvent.click(screen.getByText('展开编辑'));
 expect(input).toHaveFocus();
 expect(fireEvent.paste(input, {clipboardData: {getData: () => 'a'.repeat(50000)}})).toBe(false);
 fireEvent.keyDown(input, {key: 'Enter', ctrlKey: true, isComposing: true});
 expect(confirm).not.toHaveBeenCalled();
 fireEvent.keyDown(input, {key: 'Enter', metaKey: true});
 expect(confirm).toHaveBeenCalledTimes(1);
});
