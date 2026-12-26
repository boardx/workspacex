// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { appendSpeech, InlineTranscript } from '../web/inlineTranscript';

test('speech fragments flow together while existing keyboard line breaks survive', () => {
  expect(appendSpeech('第一段\n第二段\n', '  你好。\r\n  Hello.  ')).toBe('第一段\n第二段\n你好。 Hello.');
  expect(appendSpeech('原稿  ', ' ')).toBe('原稿  ');
});

test('interim revisions stay in the same input and only the final turn enters the draft', () => {
  const input = document.createElement('textarea');
  const draft = new InlineTranscript('第一行\n第二行');
  draft.partial('区', input);
  draft.partial('去图书', input);
  expect(input.value).toBe('第一行\n第二行 去图书');
  expect(draft.committed).toBe('第一行\n第二行');
  draft.edit('手改\n第二行 去图书');
  draft.commit('去图书馆。', input);
  draft.partial('这句会撤回', input);
  draft.partial('', input);
  expect(input.value).toBe('手改\n第二行 去图书馆。');
  expect(draft.committed).toBe(input.value);
});

test('deleting all or part of an interim result never removes a matching note or duplicates a prefix', () => {
  const same = new InlineTranscript('上午 计划');
  same.partial('计划');
  expect(same.edit('上午 计划')).toBe('上午 计划');
  same.partial('');
  expect(same.visible).toBe('上午 计划');

  const changed = new InlineTranscript('已有笔记');
  changed.partial('图书');
  expect(changed.edit('已有笔记 图')).toBe('已有笔记');
  expect(changed.commit('图书馆')).toBe('已有笔记 图书馆');
});
