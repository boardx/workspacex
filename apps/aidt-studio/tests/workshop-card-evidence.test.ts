// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { materializeCard } from '../web/templates';
import type { Workshop } from '../web/types';

function workshop() {
  return {
    title: '图书馆借阅',
    steps: Array.from({ length: 6 }, () => ({
      fields: {}, notes: [{ value: '举个例子好吗？', guideOnly: true }],
    })),
  } as unknown as Workshop;
}

function render(ws: Workshop, step: number, card: number) {
  const html = materializeCard(ws, step, card);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (key: string) => doc.querySelector<HTMLElement>(`[data-field="${key}"]`)!;
}

beforeEach(() => setLang('zh'));
afterEach(() => vi.restoreAllMocks());

test.each(['zh', 'en'] as const)('keeps empty card fields editable without inventing answers in %s', lang => {
  setLang(lang);
  const draw = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const ws = workshop();
  const before = structuredClone(ws);
  const topic = render(ws, 0, 0);
  const idea = render(ws, 3, 5);
  const prototype = render(ws, 4, 6);
  const checklist = render(ws, 5, 7);
  for (const field of [
    topic('为什么值得研究'), topic('仍需了解什么'), idea('如何回应本轮 HMW'), idea('贴纸照片或草图'),
    prototype('原型用途'), checklist('要请参与者做什么'), checklist('要问的问题'), checklist('现场观察重点'),
  ]) {
    expect(field.getAttribute('contenteditable')).toBe('true');
    expect(field.textContent).toBe('');
  }
  expect(draw).not.toHaveBeenCalled();
  expect(ws).toEqual(before);
});

test('keeps written research notes, idea fit and prototype purpose', () => {
  const ws = workshop();
  ws.steps[0].fields = { 为什么值得研究: '学生经常白跑一趟', 仍需了解什么: '借阅记录如何更新？' };
  ws.steps[3].fields = { '如何回应本轮 HMW': '展示实时库存' };
  ws.steps[4].fields = { 原型用途: '验证能否看懂库存' };
  const topic = render(ws, 0, 0);
  expect(topic('为什么值得研究').textContent).toBe('学生经常白跑一趟');
  expect(topic('仍需了解什么').textContent).toBe('借阅记录如何更新？');
  expect(render(ws, 3, 5)('如何回应本轮 HMW').textContent).toBe('展示实时库存');
  expect(render(ws, 4, 6)('原型用途').textContent).toBe('验证能否看懂库存');
});

test.each([['zh', '建议'], ['en', 'Suggested']] as const)('distinguishes suggested prompts from supplied text in %s', (lang, label) => {
  setLang(lang);
  const ws = workshop();
  ws.steps[3].fields = { 使用过程: '点击查询' };
  ws.steps[5].fields = { 测试目标: '完成借阅' };
  const field = render(ws, 5, 7);
  for (const key of ['要请参与者做什么', '要问的问题', '现场观察重点']) {
    expect(field(key).textContent).toContain(label);
  }
  expect(field('本轮唯一测试目标').textContent).toBe('完成借阅');
  ws.steps[5].testChecklist = { 要问的问题: '上次怎么查的？', 要请参与者做什么: '查询借阅记录' };
  ws.steps[5].fields['现场观察重点'] = '在哪里犹豫';
  const edited = render(ws, 5, 7);
  expect(edited('要问的问题').textContent).toBe('上次怎么查的？');
  expect(edited('要请参与者做什么').textContent).toBe('查询借阅记录');
  expect(edited('现场观察重点').textContent).toBe('在哪里犹豫');
});

test('uses selected version numbers, keeps older singles and respects a manual test version', () => {
  const ws = workshop();
  const gallery = [{ id: 'picked', version: 3 }, { id: 'later', version: 6 }];
  const proto = ws.steps[4];
  Object.assign(proto, {
    prototypeGallery: gallery, selectedPrototypeId: 'picked',
    forma3dGallery: gallery, selectedForma3dId: 'later',
    storyboardGallery: gallery, activeStoryboardId: 'later',
    pptSlides: [{ title: '旧版幻灯片' }],
  });
  const versions = () => render(ws, 5, 7)('使用的原型版本').textContent;
  expect(versions()).toContain('UI V3');
  expect(versions()).toContain('3D V6');
  expect(versions()).toContain('故事板 V6');
  expect(versions()).toContain('PPT');
  proto.selectedPrototypeId = 'missing';
  expect(versions()).not.toContain('UI V');
  ws.steps[5].fields['使用的原型版本'] = '用户自带纸模';
  expect(versions()).toBe('用户自带纸模');
});
