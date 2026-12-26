// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { CloudAidtWorkshopStore } from '../../web/lib/aidt/cloud-aidt-store';
import { cleanGroupArtifact } from '../../web/lib/aidt/group-artifact';
import { setLang } from '../web/i18n';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

test('checklist → observed feedback → improvements → confirmed report, including a rejected sync and stale confirmation', async () => {
  setLang('zh');
  history.replaceState(null, '', '/_aidt/index.html#step-6');
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  vi.stubGlobal('scrollTo', vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  const store = new CloudAidtWorkshopStore(undefined, cleanGroupArtifact);
  const { workshop } = store.create({ title: '社区共创' });
  workshop.steps[5]!.fields['测试目标'] = '验证报名流程';
  workshop.steps[5]!.fields['使用的原型版本'] = '移动版 V3';
  let rejectSync = false;
  let staleSync = false;
  let staleConfirm = true;
  let staleCard: string | null = null;
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => {
    if (url.endsWith('/steps/5/message')) {
      store.addStepMessage(workshop.id, 5, JSON.parse(String(options?.body)).message);
    }
    if (url.endsWith('/steps/5/action')) {
      const payload = JSON.parse(String(options?.body));
      if (payload.action === 'sync_artifacts' && rejectSync) {
        rejectSync = false;
        return Response.json({ error: '写入失败' }, { status: 503 });
      }
      if (payload.action === 'sync_artifacts' && staleSync) staleSync = false;
      else if (payload.action === 'confirm_step' && staleConfirm) staleConfirm = false;
      else if (payload.action === 'confirm_step' && staleCard) {
        const receipt = structuredClone(workshop);
        receipt.steps[5]!.confirmed = true;
        receipt.artifacts.saved[9] = staleCard;
        staleCard = null;
        return Response.json({ workshop: receipt });
      }
      else store.applyStepAction(workshop.id, 5, payload);
    }
    return Response.json({ ok: true, mode: 'cloud-web', models: [], workshops: [], active: workshop, workshop });
  });
  const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
  const fill = (selector: string, value: string) => {
    const input = document.querySelector<HTMLTextAreaElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  const card = (index: number, completed: number) => {
    expect([...document.querySelectorAll<HTMLElement>('[data-artifact]')].map(el => el.dataset.artifact)).toEqual([String(index)]);
    expect(document.querySelector('.task-strip-badge')!.textContent).toContain(`${completed}/3`);
  };
  await import('../web/main');
  await vi.waitFor(() => expect(button('#save-test-goal')).toBeTruthy());
  card(7, 0);
  expect(document.querySelector<HTMLTextAreaElement>('#test-goal')!.value).toBe('验证报名流程');
  expect(document.querySelector('.dschool-quad-grid, #test-improvements')).toBeNull();
  expect(document.querySelector<HTMLElement>('.actions.confirmation')!.hidden).toBe(true);
  fill('#test-goal', '能独立完成报名吗');
  button('#save-test-goal').click();
  await vi.waitFor(() => expect(button('#save-test-feedback')?.disabled).toBe(false));
  card(8, 1);
  expect(workshop.artifacts.saved[7]).toContain('移动版 V3');
  expect(workshop.artifacts.saved[7]).toContain('能独立完成报名吗');
  expect(document.querySelectorAll('.dschool-quad-grid textarea')).toHaveLength(4);
  expect(document.querySelector('#test-improvements')).toBeNull();
  button('#save-test-feedback').click();
  expect(workshop.steps[5]!.feedbackGrid).toBeNull();
  fill('#test-negative', '找不到报名入口');
  fill('#test-question', '可以撤销吗');
  rejectSync = true;
  button('#save-test-feedback').click();
  await vi.waitFor(() => expect(document.body.textContent).toContain('写入失败'));
  card(8, 1);
  expect(document.querySelector<HTMLTextAreaElement>('#test-negative')!.value).toBe('找不到报名入口');
  button('#save-test-feedback').click();
  await vi.waitFor(() => expect(button('#save-test-improvements')?.disabled).toBe(false));
  card(9, 2);
  expect(document.querySelector('.dschool-quad-grid, #test-goal')).toBeNull();
  expect(document.querySelector<HTMLElement>('.actions.confirmation')!.hidden).toBe(true);
  expect(workshop.artifacts.saved[8]).toContain('可以撤销吗');
  expect(workshop.steps[5]!.confirmed).toBe(false);
  staleCard = workshop.artifacts.saved[9]!;
  expect(staleCard).toBeTruthy();
  fill('#chat-input', '本轮改进：补充时间选择');
  button('#btn-send').click();
  await vi.waitFor(() => expect(workshop.artifacts.saved[9]).toContain('补充时间选择'));
  expect(workshop.artifacts.drafts[9]).toContain('补充时间选择');
  expect(document.querySelector<HTMLIFrameElement>('[data-artifact="9"] iframe')!.srcdoc).toContain('补充时间选择');
  expect(document.querySelector<HTMLTextAreaElement>('#test-improvements')!.value).toBe('补充时间选择');
  expect(button('#btn-confirm-step').disabled).toBe(false);
  expect(workshop.steps[5]!.confirmed).toBe(false);
  fill('#test-improvements', '把报名入口移到首页');
  staleSync = true;
  button('#save-test-improvements').click();
  await vi.waitFor(() => expect(document.body.textContent).toContain('未能核实本次保存'));
  expect(button('#btn-confirm-step').disabled).toBe(true);
  expect(document.querySelector<HTMLTextAreaElement>('#test-improvements')!.value).toBe('把报名入口移到首页');
  document.querySelector('#aidt-toast-stack')?.replaceChildren();
  button('#save-test-improvements').click();
  await vi.waitFor(() => expect(button('#btn-confirm-step').disabled).toBe(false));
  expect(document.querySelector<HTMLElement>('.actions.confirmation')!.hidden).toBe(false);
  expect(workshop.artifacts.saved[9]).toContain('把报名入口移到首页');
  expect(workshop.steps[5]!.confirmed).toBe(false);
  button('[data-subtask-id="s6-feedback"]').click();
  card(8, 2);
  expect(workshop.steps[5]!.fields['现场反馈']).toBeTruthy();
  expect(document.body.textContent).not.toContain('用 AI 重新归纳四象限');
  expect(document.querySelector<HTMLTextAreaElement>('#test-question')!.value).toBe('可以撤销吗');
  button('[data-subtask-id="s6-confirm"]').click();
  expect(document.querySelector<HTMLTextAreaElement>('#test-improvements')!.value).toBe('把报名入口移到首页');
  // The chat receipt persisted but syncing its same-length change returned an old card.
  staleSync = true;
  fill('#chat-input', '本轮改进：把报名入口移到页首');
  button('#btn-send').click();
  await vi.waitFor(() => expect(document.body.textContent).toContain('卡片内容与本次测试不一致'));
  expect(workshop.artifacts.saved[9]).toContain('把报名入口移到首页');
  expect(document.querySelector<HTMLIFrameElement>('[data-artifact="9"] iframe')!.srcdoc).toContain('把报名入口移到页首');
  expect(document.querySelector<HTMLTextAreaElement>('#chat-input')!.value).toBe('');
  document.querySelector('#aidt-toast-stack')?.replaceChildren();
  button('#btn-confirm-step').click();
  await vi.waitFor(() => expect(document.body.textContent).toContain('未能核实本次保存'));
  expect(button('#btn-next-step')).toBeNull();
  document.querySelector('#aidt-toast-stack')?.replaceChildren();
  button('#btn-confirm-step').click();
  await vi.waitFor(() => expect(document.body.textContent).toContain('未能核实本次保存'));
  expect(button('#btn-next-step')).toBeNull();
  button('#btn-confirm-step').click();
  await vi.waitFor(() => expect(button('#btn-next-step')).toBeTruthy());
  card(9, 3);
  expect(workshop.steps[5]!.confirmed).toBe(true);
  expect(workshop.artifacts.saved[9]).toContain('把报名入口移到页首');
  button('#btn-next-step').click();
  await vi.waitFor(() => expect(location.hash).toBe('#step-7'));
  expect(button('[data-top-step="5"]').classList.contains('is-done')).toBe(true);
  button('[data-top-step="5"]').click();
  await vi.waitFor(() => expect(location.hash).toBe('#step-6'));
  card(9, 3);
  expect(button('#btn-confirm-step').disabled).toBe(true);
  expect(document.querySelector<HTMLTextAreaElement>('#test-improvements')!.value).toBe('把报名入口移到页首');
  expect(document.querySelector<HTMLIFrameElement>('[data-artifact="9"] iframe')!.srcdoc).toContain('把报名入口移到页首');
}, 60_000);
