// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { createStoryboardStudio } from '../web/storyboardStudio';
import type { StoryboardFrame, Workshop } from '../web/types';

const element = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;
function type(selector: string, value: string) {
  const field = element(selector);
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

function mount(count = 6, limited = false) {
  vi.useFakeTimers();
  const storyboardFrames = Array.from({ length: count }, (_, index) => ({
    index, title: '帧' + index, desc: '故事' + index, imagePrompt: '画面' + index,
  }));
  let current = {
    id: 'group', steps: [null, null, null, null, { activeStoryboardId: 'deck', storyboardFrames }],
    artifacts: { saved: [], drafts: [] },
  } as unknown as Workshop;
  let busy = false;
  let finish: (complete: boolean) => void;
  let outline = '';
  const drain = vi.fn(async () => true);
  const sync = vi.fn(async () => {});
  const calls: { action: string; frames: StoryboardFrame[]; iterationNote?: string }[] = [];
  const studio = createStoryboardStudio({
    current: () => current, replace: result => { current = result; },
    busy: () => busy, refresh: value => { busy = value; document.body.replaceChildren(studio.render()); },
    workspaceImages: false, uploadOnly: () => limited, localBlocked: () => false,
    engineName: () => 'local', localParams: () => ({}), sync, drain,
    refreshEngine: async () => {}, cancel: vi.fn(), lightbox: vi.fn(), escape: s => s,
    resize: async () => 'data:image/png;base64,ZmFrZQ==',
    request: async (_id, _path, body) => {
      const call = structuredClone(body) as typeof calls[number];
      calls.push(call);
      const result = structuredClone(current);
      if (call.frames) result.steps[4].storyboardFrames = call.frames;
      return result;
    },
    promptVoice: () => document.createElement('button'),
    iteration: options => {
      const panel = document.createElement('div');
      const input = document.createElement('textarea');
      input.id = 'idea';
      input.value = options.value ?? outline;
      input.oninput = () => {
        if (options.onDraft) options.onDraft(input.value);
        else outline = input.value;
      };
      const submit = document.createElement('button');
      submit.id = 'submit';
      submit.onclick = () => options.onSubmit(input.value.trim());
      panel.append(input, submit);
      return panel;
    },
  });
  document.body.replaceChildren(studio.render());
  return {
    calls, drain, sync,
    frames: () => current.steps[4].storyboardFrames!,
    pause() { drain.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve; })); },
    async finish(complete = true) {
      finish(complete);
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

test.each([
  ['move', 6, 1], ['drag', 6, 4], ['add', 7, 0], ['grow', 9, 0], ['shrink', 6, 0], ['upload', 6, 0],
] as const)('%s applies the operation to the final dictated and manually edited frame', async (action, count, index) => {
  const board = mount(action === 'shrink' ? 9 : 6);
  type('#sb-ed-title', '开场');
  type('#idea', '语音');
  board.pause();
  if (action === 'drag') {
    const thumbs = document.querySelectorAll('.sb2-thumb');
    thumbs[0].dispatchEvent(new Event('dragstart'));
    thumbs[index].dispatchEvent(new Event('drop'));
  } else if (action === 'upload') {
    const file = element('input[type=file]');
    Object.defineProperty(file, 'files', { value: [new File(['sketch'], 'sketch.png')] });
    file.dispatchEvent(new Event('change'));
  } else {
    element({ move: '[data-move="1"]', add: '.sb2-thumb-add', grow: '[data-sb-count="9"]', shrink: '[data-sb-count="6"]' }[action]).click();
    if (action === 'shrink') element('[data-ok]').click();
  }
  await vi.advanceTimersByTimeAsync(0);
  expect(board.drain).toHaveBeenCalledOnce();
  expect(board.calls).toHaveLength(0);
  type('#sb-ed-desc', '手动修改');
  type('#sb-ed-prompt', '夜景');
  type('#idea', '语音末句');
  await board.finish();
  await vi.advanceTimersByTimeAsync(500);
  expect(board.calls).toHaveLength(1);
  expect(board.frames()).toHaveLength(count);
  expect(board.frames()[index]).toMatchObject({
    index, title: '开场', desc: '手动修改', imagePrompt: '夜景', iterationNote: '语音末句',
    ...(action === 'upload' ? { dataUrl: 'data:image/png;base64,ZmFrZQ==' } : {}),
  });
  expect(board.frames().filter(f => f.iterationNote)).toHaveLength(1);
});

test.each(['limited', 'infer', 'translate'])('%s uses feedback committed while draining', async action => {
  const board = mount(6, action === 'limited');
  type('#idea', '建议');
  board.pause();
  element(action === 'translate' ? '.sb2-opt' : '#submit').click();
  type('#sb-ed-desc', '手写');
  type('#idea', '建议末句');
  await board.finish();
  if (action === 'limited') {
    expect(board.calls).toHaveLength(1);
    expect(board.frames()[0]).toMatchObject({ desc: '手写 建议末句', iterationNote: '' });
  } else {
    const last = board.calls.at(-1)!;
    expect(last.action).toBe(action === 'infer' ? 'infer_storyboard_frame' : 'translate_storyboard_prompts');
    expect(last.frames[0]).toMatchObject({ desc: '手写', iterationNote: '建议末句' });
    if (action === 'infer') expect(last.iterationNote).toBe('建议末句');
  }
});

test('deleting a frame keeps pending edits on its neighbour without moving the deleted draft onto it', async () => {
  const board = mount();
  type('#idea', '保留这格');
  element('.sb2-next').click();
  await vi.advanceTimersByTimeAsync(0);
  board.pause();
  element('.sb2-del').click();
  element('[data-ok]').click();
  await vi.advanceTimersByTimeAsync(0);
  type('#idea', '要删除的格');
  await board.finish();
  expect(board.frames()).toHaveLength(5);
  expect(board.frames()[0].iterationNote).toBe('保留这格');
  expect(board.frames()[1]).toMatchObject({ index: 1, title: '帧2' });
  expect(board.frames()[1].iterationNote).toBeUndefined();
});

test('changing an empty outline count waits for transcription before remounting the draft', async () => {
  const board = mount(0);
  const input = element('#idea');
  board.pause();
  element('[data-sb-count="9"]').click();
  expect(input.isConnected).toBe(true);
  type('#idea', '故事线末句');
  await board.finish();
  expect(element('#idea').value).toBe('故事线末句');
  expect(document.querySelectorAll('.sb2-empty-strip span')).toHaveLength(9);
});

test('a failed drain leaves edits in place and does not run the structural write', async () => {
  const board = mount();
  board.pause();
  element('.sb2-thumb-add').click();
  type('#idea', '重试时保留');
  await board.finish(false);
  expect(board.calls).toHaveLength(0);
  expect(element('#idea').value).toBe('重试时保留');
  expect(board.frames()).toHaveLength(6);
});
