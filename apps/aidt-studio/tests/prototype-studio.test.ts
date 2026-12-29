// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { prototypeTasks } from '../web/prototypeRuntime';
import {
  downloadSummary, importedPrototype, labelSyncedPictures, prototypeNextLabel, renderPrototypeGallery,
} from '../web/prototypeStudio';
import type { StepState, Workshop } from '../web/types';

beforeEach(() => setLang('zh'));
afterEach(() => document.body.replaceChildren());

test('selecting a format advances the plan before a version exists and only confirmation finishes the step', () => {
  const step = {} as StepState;
  const progress = () => prototypeTasks(step, false, false).map(task => task.done);
  expect(progress()).toEqual([false, false, false]);
  step.prototypeScenario = 'app';
  expect(progress()).toEqual([true, false, false]);
  Object.assign(step, { prototypeGallery: [{ id: 'v2', version: 2 }], selectedPrototypeId: 'v2' });
  expect(progress()).toEqual([true, true, false]);
  step.confirmed = true;
  expect(progress()).toEqual([true, true, true]);
  expect(prototypeNextLabel(step)).toContain('UI V2');
});

test('model size uses remaining pack bytes and reports an unknown disk separately from low space', () => {
  const model = { id: 'flux2-klein-4b', totalBytes: 6 * 1024 ** 3, downloadedBytes: 1024 ** 3, provider: 'flux2-klein-pack' };
  expect(downloadSummary(model).text).toMatch(/5\.00 GiB.*可用空间未知.*断点续传/u);
  const low = downloadSummary({ ...model, availableDiskBytes: 2 * 1024 ** 3 });
  expect(low.low).toBe(true);
  expect(low.text).toContain('上传现有原型图');
  expect(downloadSummary({ ...model, availableDiskBytes: 7 * 1024 ** 3 }).low).toBe(false);
});

test('imported ideas do not repeat their description and the photo-wall delete action specifies its scope', () => {
  const ws = { steps: [{}, {}, { hmwChoice: '时间有限' }, { fields: { 一句话点子: '参观路线：参观路线' } }] } as unknown as Workshop;
  const details = importedPrototype(ws);
  expect(details.textContent?.match(/参观路线/g)).toHaveLength(1);
  expect(details.textContent).toContain('时间有限');
  const photo = { id: 'photo', dataUrl: 'data:image/png;base64,AA==' };
  const step = { boardPhotos: [photo], prototypeGallery: [{ ...photo, version: 2 }] } as unknown as StepState;
  document.body.innerHTML = '<div><button data-del-board-photo="photo">×</button></div>';
  labelSyncedPictures(document.body, step, photo.dataUrl);
  expect(document.body.textContent).toContain('UI V2 · 已同步');
  expect(document.querySelector('button')?.textContent).toBe('从照片墙移除');
});

test('missing weights promote upload and gallery previews cannot silently replace a confirmed version', async () => {
  const box = document.createElement('div');
  document.body.append(box);
  const step = {
    selectedPrototypeId: 'v1',
    prototypeGallery: [1, 2].map(version => ({ id: 'v' + version, version, dataUrl: 'data:image/png;base64,AA==' })),
  } as unknown as StepState;
  const request = vi.fn();
  const render = (blocked = true) => {
    box.replaceChildren();
    renderPrototypeGallery(box, step, {
      escapeHtml: value => value, busy: false, blocked, weightsMissing: blocked, uploadOnly: false, workspacePrototypes: false,
      curScenario: 'app', curStyle: 'modern-ui', current: () => ({ id: 'w' } as Workshop),
      generate: vi.fn(), compress: vi.fn(), open: vi.fn(), voice: () => document.createElement('button'), request,
    });
  };
  render();
  expect(box.querySelector('.proto-upload-main')?.textContent).toBe('上传现有原型图');
  expect(box.querySelector('button')?.disabled).toBe(true);
  expect(box.textContent).toContain('下载模型后生成');
  expect(box.textContent).toContain('③ 生成或上传原型');
  expect(box.textContent).toContain('当前预览版本');
  expect(box.textContent).not.toContain('已确认版本');
  step.confirmed = true;
  render(false);
  expect(box.textContent).toContain('已确认版本');
  expect(box.querySelector('.accent')).toBeNull();
  box.querySelector<HTMLButtonElement>('.proto-ver-card:last-child button:last-child')!.click();
  document.querySelector<HTMLButtonElement>('[data-cancel]')!.click();
  await Promise.resolve();
  expect(request).not.toHaveBeenCalled();
});

test('cloud gallery shows the selected version and sync receipt without storing a photo or exposing delete', () => {
  const uploaded = { id: 'v1', version: 1, dataUrl: 'data:image/png;base64,AA==' };
  const other = { id: 'v2', version: 2, dataUrl: 'data:image/png;base64,AQ==' };
  const step = {
    prototypeScenario: 'app', selectedPrototypeId: 'v1', prototypeGallery: [uploaded, other], boardPhotos: [],
  } as unknown as StepState;
  document.body.innerHTML = '<div id="step-table-action-card"></div>';
  labelSyncedPictures(document.body, step, uploaded.dataUrl);
  const chip = () => document.querySelector('.board-photo-strip .proto-version-reference');
  expect(chip()?.textContent).toBe('UI V1 · 已同步');
  expect(chip()?.querySelector('img')?.src).toBe(uploaded.dataUrl);
  expect(chip()?.querySelector('button, [data-del-board-photo]')).toBeNull();
  step.selectedPrototypeId = 'v2';
  labelSyncedPictures(document.body, step, uploaded.dataUrl);
  expect(chip()?.textContent).toBe('UI V2 · 待同步');
  expect(document.querySelectorAll('.proto-version-reference')).toHaveLength(1);
  expect(step.boardPhotos).toEqual([]);
  expect(step.prototypeGallery).toEqual([uploaded, other]);
});
