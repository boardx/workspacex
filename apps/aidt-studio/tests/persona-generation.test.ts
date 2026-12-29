// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { createPersonaGeneration } from '../web/personaGeneration';
import { personaPhoto } from '../web/personaCards';
import { materializeCard } from '../web/templates';
import { cleanGroupArtifact } from '../../web/lib/aidt/group-artifact';
import { resolveCloudBlockedToastMessage } from '../web/cloudBridge';
import type { Workshop } from '../web/types';

function workshop(ids: string[] = [], id = 'workshop-a'): Workshop {
  const personaCandidates = ids.map((key) => ({ id: key, name: '用户 ' + key }));
  return {
    id,
    steps: [{}, {}, { personaCandidates, fields: {} }],
    artifacts: { drafts: [], saved: [] },
  } as unknown as Workshop;
}

function mount(initial = workshop(), workspaceImages = false) {
  let active = initial;
  let busy = false;
  const root = document.createElement('div');
  const generate = vi.fn(async (_id: string, _count: number, _append: boolean) => workshop());
  const portrait = vi.fn(async (_id: string, request: { personaId: string }) => {
    const next = structuredClone(active);
    next.steps[2].personaCandidates!.find((person) => person.id === request.personaId)!.photoDataUrl =
      'data:image/png;base64,' + btoa(request.personaId);
    return next;
  });
  const sync = vi.fn(async (ws: Workshop) => {
    ws.artifacts.saved[3] = '<article>人物卡</article>';
    return structuredClone(ws);
  });
  function render() {
    const row = document.createElement('div');
    root.replaceChildren(row);
    controls.render(root, row);
    for (const person of active.steps[2].personaCandidates ?? []) {
      root.append(controls.portraitButton(active, person));
    }
  }
  const controls = createPersonaGeneration({
    current: () => active,
    disabled: () => busy,
    setBusy: (value) => { busy = value; render(); },
    replace: (ws) => { active = ws; },
    generate, sync, portrait, workspaceImages,
  });
  render();
  function click(label: string) {
    const button = Array.from(root.querySelectorAll('button')).find((el) => el.textContent?.includes(label));
    expect(button, label).toBeDefined();
    button!.click();
  }
  return {
    root, generate, sync, portrait, render, click, current: () => active,
    switchTo: (ws: Workshop) => { active = ws; render(); },
    idle: () => vi.waitFor(() => expect(busy).toBe(false), { interval: 5 }),
  };
}

beforeEach(() => {
  document.body.replaceChildren();
  setLang('zh');
});

test.each([1, 2, 3, 4, 5])('generates and syncs %i personas once, preserving a pending indicator across renders', async (count) => {
  const ui = mount();
  const ids = Array.from({ length: count }, (_, i) => String(i));
  ui.generate.mockResolvedValue(workshop(ids));
  ui.click('生成 ' + count);
  ui.render();
  expect(ui.root.querySelector('[role=status]')?.textContent).toContain(String(count));
  ui.click('生成 ' + count);
  await ui.idle();
  expect(ui.generate).toHaveBeenCalledTimes(1);
  expect(ui.generate).toHaveBeenCalledWith('workshop-a', count, false);
  expect(ui.sync).toHaveBeenCalledTimes(1);
  expect(ui.current().steps[2].personaCandidates).toHaveLength(count);
  expect(ui.current().artifacts.saved[3]).toContain('人物卡');
  expect(ui.root.querySelector('[role]')).toBeNull();
});

test.each([
  ['empty', workshop()],
  ['unchanged', workshop(['a', 'b', 'c'])],
  ['incomplete', workshop(['x', 'y'])],
  ['duplicate', workshop(['x', 'y', 'y'])],
  ['missing ID', workshop(['', 'y', 'z'])],
  ['wrong workshop', workshop(['x', 'y', 'z'], 'workshop-b')],
  ['invalid payload', {} as Workshop],
] as const)('regeneration rejects %s results before replacing the original or syncing', async (_, response) => {
  const original = workshop(['a', 'b', 'c']);
  const ui = mount(original);
  ui.generate.mockResolvedValueOnce(response);
  ui.click('重新综合');
  await ui.idle();
  ui.render();
  expect(ui.root.querySelector('[role=alert]')?.textContent).toContain('画像');
  expect(ui.current()).toBe(original);
  expect(ui.sync).not.toHaveBeenCalled();
});

test('an append must retain the originals, and retry uses the same action', async () => {
  const original = workshop(['a', 'b', 'c']);
  const ui = mount(original);
  ui.generate.mockResolvedValueOnce(workshop(['x', 'b', 'c', 'd'])).mockResolvedValueOnce(workshop(['a', 'b', 'c', 'd']));
  ui.click('追加');
  await ui.idle();
  expect(ui.sync).not.toHaveBeenCalled();
  expect(ui.current()).toBe(original);
  ui.click('重试');
  await ui.idle();
  expect(ui.generate).toHaveBeenLastCalledWith('workshop-a', 1, true);
  expect(ui.current().steps[2].personaCandidates).toHaveLength(4);
  expect(ui.root.querySelector('[role=alert]')).toBeNull();
});

test('failed generation stays visible in English as plain text; retry succeeds', async () => {
  setLang('en');
  const ui = mount();
  ui.generate.mockRejectedValueOnce(new Error('<img src=x>')).mockResolvedValueOnce(workshop(['1', '2', '3']));
  ui.click('Generate 3');
  await ui.idle();
  ui.render();
  expect(ui.root.querySelector('[role=alert]')?.textContent).toContain('<img src=x>');
  expect(ui.root.querySelector('img')).toBeNull();
  expect(ui.sync).not.toHaveBeenCalled();
  ui.click('Retry');
  await ui.idle();
  expect(ui.root.querySelector('[role=alert]')).toBeNull();
  expect(ui.sync).toHaveBeenCalledTimes(1);
});

test('a stale sync response retains the generated results and allows sync-only retry', async () => {
  const ui = mount();
  ui.generate.mockResolvedValueOnce(workshop(['a', 'b', 'c']));
  ui.sync.mockResolvedValueOnce(workshop());
  ui.click('生成 3');
  await ui.idle();
  expect(ui.root.querySelector('[role=alert]')?.textContent).toContain('同步');
  expect(ui.current().steps[2].personaCandidates).toHaveLength(3);
  ui.click('重试');
  await ui.idle();
  expect(ui.generate).toHaveBeenCalledTimes(1);
  expect(ui.sync).toHaveBeenCalledTimes(2);
  expect(ui.root.querySelector('[role=alert]')).toBeNull();
});

test('sync cannot report success if the server still returns the old saved card', async () => {
  const ui = mount();
  const generated = workshop(['a', 'b', 'c']);
  ui.generate.mockResolvedValueOnce(generated);
  ui.sync.mockImplementationOnce(async (ws) => {
    ws.artifacts.saved[3] = 'new';
    const stale = structuredClone(ws);
    stale.artifacts.saved[3] = 'old';
    return stale;
  });
  ui.click('生成 3');
  await ui.idle();
  expect(ui.root.querySelector('[role=alert]')?.textContent).toContain('同步');
  expect(ui.current().artifacts.saved[3]).toBe('new');
});

test.each(['generate', 'sync'])('switching workshop during %s discards late responses', async (phase) => {
  const ui = mount();
  const next = workshop([], 'workshop-b');
  ui.generate.mockResolvedValueOnce(workshop(['a', 'b', 'c']));
  ui.click('生成 3');
  if (phase === 'sync') await Promise.resolve();
  ui.switchTo(next);
  await ui.idle();
  expect(ui.current()).toBe(next);
  expect(ui.root.querySelector('[role]')).toBeNull();
  expect(ui.sync).toHaveBeenCalledTimes(phase === 'sync' ? 1 : 0);
});

async function syncGroup(workshop: Workshop) {
  const html = materializeCard(workshop, 2, 3);
  workshop.artifacts.saved[3] = html;
  const next = structuredClone(workshop);
  next.artifacts.saved[3] = cleanGroupArtifact(html);
  return next;
}

async function confirmBilling(confirm = true) {
  const dialog = document.querySelector('[role=dialog]')!;
  expect(dialog.textContent).toContain('按张计费');
  dialog.querySelector<HTMLButtonElement>(confirm ? '[data-ok]' : '[data-cancel]')!.click();
  await Promise.resolve();
}

test('the actual Web group sanitizer preserves persona content while changing the HTML', async () => {
  const ui = mount();
  const generated = workshop(['a', 'b', 'c']);
  ui.generate.mockResolvedValueOnce(generated);
  ui.sync.mockImplementation(syncGroup);
  ui.click('生成 3');
  await ui.idle();
  expect(ui.root.querySelector('[role=alert]')).toBeNull();
  expect(ui.current().artifacts.saved[3]).not.toEqual(generated.artifacts.saved[3]);
  expect(ui.current().artifacts.saved[3]).toContain('用户 c');
});

test('workspace portraits require explicit confirmation once for each action and sync real images', async () => {
  const ui = mount(workshop(['a', 'b', 'c']), true);
  ui.sync.mockImplementation(syncGroup);
  ui.click('AI生图');
  await confirmBilling(false);
  expect(ui.portrait).not.toHaveBeenCalled();
  expect(ui.sync).not.toHaveBeenCalled();
  ui.click('AI生图');
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('1 张');
  await confirmBilling();
  await ui.idle();
  expect(ui.portrait).toHaveBeenCalledWith('workshop-a', {
    action: 'generate_persona_photo', personaId: 'a', explicitImageConsent: true,
  });
  expect(ui.current().artifacts.saved[3]).toContain('data:image/png;base64,YQ==');
  ui.click('一键生成');
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('2 张');
  await confirmBilling();
  await ui.idle();
  expect(ui.portrait.mock.calls.map(([, request]) => request)).toEqual(
    ['a', 'b', 'c'].map((personaId) => ({ action: 'generate_persona_photo', personaId, explicitImageConsent: true })));
  expect(ui.sync).toHaveBeenCalledTimes(2);
  expect(ui.root.textContent).not.toContain('一键生成');
  expect(ui.root.querySelector('[role=alert]')).toBeNull();
  expect(ui.current().artifacts.saved[3]?.match(/data:image\/png/g)).toHaveLength(3);
});

test('local batch accepts a migrated legacy portrait while only generating the missing one', async () => {
  const original = workshop(['a', 'b']);
  const step = original.steps[2];
  step.activePersonaId = 'a';
  step.personaPhoto = 'data:image/png;base64,YQ==';
  const ui = mount(original);
  const generated = structuredClone(original);
  const people = generated.steps[2].personaCandidates!;
  people[0].photoDataUrl = step.personaPhoto;
  people[1].photoDataUrl = 'data:image/png;base64,Yg==';
  ui.portrait.mockResolvedValueOnce(generated);
  ui.click('一键生成');
  await ui.idle();
  expect(ui.portrait.mock.calls).toEqual([['workshop-a', { action: 'generate_persona_photo', personaId: 'b' }]]);
  expect(ui.sync).toHaveBeenCalledTimes(1);
  expect(ui.current().steps[2].personaCandidates).toEqual(people);
  expect(ui.root.querySelector('[role=alert]')).toBeNull();
});

test('local batch skips legacy portraits, never consents to cloud and syncs successful images only once', async () => {
  const original = workshop(['a', 'b', 'c']);
  const step = original.steps[2];
  step.personaPhoto = 'data:image/png;base64,Yw==';
  step.activePersonaId = 'a';
  step.personaCandidates![2].photoDataUrl = step.personaPhoto;
  expect(personaPhoto(step, step.personaCandidates![0])).toBe('');
  const ui = mount(original);
  ui.portrait.mockRejectedValueOnce(new Error('本地生成失败'));
  ui.click('一键生成');
  ui.click('AI生图');
  await ui.idle();
  expect(document.querySelector('[role=dialog]')).toBeNull();
  expect(ui.portrait.mock.calls.map(([, request]) => request)).toEqual([
    { action: 'generate_persona_photo', personaId: 'a' }, { action: 'generate_persona_photo', personaId: 'b' },
  ]);
  expect(ui.sync).toHaveBeenCalledTimes(1);
  expect(ui.root.querySelector('[role=alert]')?.textContent).toContain('本地生成失败');
  ui.click('重试生成');
  await ui.idle();
  expect(ui.portrait).toHaveBeenCalledTimes(3);
  expect(ui.portrait.mock.calls[2][1].personaId).toBe('a');
  expect(ui.current().steps[2].personaCandidates?.map((p) => p.photoDataUrl)).toEqual(
    ['YQ==', 'Yg==', 'Yw=='].map((v) => 'data:image/png;base64,' + v));
  expect(ui.root.querySelector('[role=alert]')).toBeNull();
});

test('an unchanged portrait response cannot silently succeed or sync over an existing card', async () => {
  const original = workshop(['a', 'b']);
  const ui = mount(original);
  ui.portrait.mockResolvedValueOnce(structuredClone(original));
  ui.click('AI生图');
  await ui.idle();
  expect(ui.root.querySelector('[role=alert]')?.textContent).toContain('未收到对应的肖像');
  expect(ui.current()).toBe(original);
  expect(ui.sync).not.toHaveBeenCalled();
});

test('a wrong portrait in the saved HTML offers sync-only retry without billing again', async () => {
  const ui = mount(workshop(['a', 'b']), true);
  ui.sync.mockImplementation(syncGroup).mockImplementationOnce(async (source) => {
    const result = await syncGroup(source);
    result.artifacts.saved[3] = result.artifacts.saved[3]!.replace('base64,YQ==', 'base64,WA==');
    return result;
  });
  ui.click('AI生图');
  await confirmBilling();
  await ui.idle();
  expect(ui.root.querySelector('[role=alert]')?.textContent).toContain('重试同步');
  ui.click('重试同步');
  await ui.idle();
  expect(document.querySelector('[role=dialog]')).toBeNull();
  expect(ui.portrait).toHaveBeenCalledTimes(1);
  expect(ui.sync).toHaveBeenCalledTimes(2);
  expect(ui.root.querySelector('[role=alert]')).toBeNull();
});

test.each([
  [402, '可用额度不足，暂时无法生成肖像。'],
  [403, '请重新确认当前云端模型授权后再试。'],
] as const)('a workspace failure (%i) pauses the batch and requires fresh consent to retry', async (status, reason) => {
  const ui = mount(workshop(['a', 'b']), true);
  const message = resolveCloudBlockedToastMessage(status, { error: 'cloud_execution_blocked', message: 'CLOUD_AUTH_REQUIRED' });
  ui.portrait.mockRejectedValueOnce(Object.assign(new Error(message ?? '可用额度不足，暂时无法生成肖像。'), { status }));
  ui.click('一键生成');
  await confirmBilling();
  await ui.idle();
  expect(ui.root.querySelector('[role=alert]')?.textContent).toContain(reason);
  expect(ui.portrait).toHaveBeenCalledTimes(1);
  expect(ui.sync).not.toHaveBeenCalled();
  ui.click('重试生成');
  await confirmBilling();
  await ui.idle();
  expect(ui.root.querySelector('[role=alert]')).toBeNull();
  expect(ui.portrait).toHaveBeenCalledTimes(3);
  expect(ui.sync).toHaveBeenCalledTimes(1);
});

test('switching groups during an in-flight batch suppresses stale responses and later requests', async () => {
  const ui = mount(workshop(['a', 'b']));
  ui.click('一键生成');
  const next = workshop(['a', 'b'], 'workshop-b');
  ui.switchTo(next);
  await ui.idle();
  expect(ui.portrait).toHaveBeenCalledTimes(1);
  expect(ui.sync).not.toHaveBeenCalled();
  expect(ui.current()).toBe(next);
});
