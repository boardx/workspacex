// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { createPersonaGeneration } from '../web/personaGeneration';
import type { Workshop } from '../web/types';

function workshop(ids: string[] = [], id = 'workshop-a'): Workshop {
  const personaCandidates = ids.map((key) => ({ id: key, name: '用户 ' + key }));
  return {
    id,
    steps: [{}, {}, { personaCandidates }],
    artifacts: { drafts: [], saved: [] },
  } as unknown as Workshop;
}

function mount(initial = workshop()) {
  let active = initial;
  let busy = false;
  const root = document.createElement('div');
  const generate = vi.fn(async (_id: string, _count: number, _append: boolean) => workshop());
  const sync = vi.fn(async (ws: Workshop) => {
    ws.artifacts.saved[3] = '<article>人物卡</article>';
    return structuredClone(ws);
  });
  function render() {
    const row = document.createElement('div');
    root.replaceChildren(row);
    controls.render(root, row);
  }
  const controls = createPersonaGeneration({
    current: () => active,
    disabled: () => busy,
    setBusy: (value) => { busy = value; render(); },
    replace: (ws) => { active = ws; },
    generate, sync,
  });
  render();
  function click(label: string) {
    const button = Array.from(root.querySelectorAll('button')).find((el) => el.textContent?.includes(label));
    expect(button, label).toBeDefined();
    button!.click();
  }
  return {
    root, generate, sync, render, click, current: () => active,
    switchTo: (ws: Workshop) => { active = ws; render(); },
    idle: () => vi.waitFor(() => expect(busy).toBe(false), { interval: 5 }),
  };
}

beforeEach(() => setLang('zh'));

test.each([3, 4, 5])('generates and syncs %i personas once, preserving a pending indicator across renders', async (count) => {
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
