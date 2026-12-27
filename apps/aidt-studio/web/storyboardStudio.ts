import { t, isEn } from './i18n';
import { showConfirmDialog, showToast } from './ui';
import { attachRecordingControl } from './recordingControl';
import type { Workshop, StoryboardFrame as Frame } from './types';
import './storyboardStudio.css';

type Edit = Pick<Frame, 'title' | 'desc' | 'imagePrompt' | 'iterationNote'>;
type Body = Record<string, unknown>;
type Host = {
  current(): Workshop | null;
  replace(next: Workshop): void;
  busy(): boolean;
  refresh(busy: boolean): void;
  uploadOnly(): boolean;
  workspaceImages: boolean;
  localBlocked(): boolean;
  engineName(): string;
  localParams(): Body;
  request(id: string, path: 'action' | 'generate-storyboard-frame', body: Body, abort?: () => boolean): Promise<Workshop>;
  sync(): Promise<void>;
  refreshEngine(): Promise<unknown>;
  cancel(): void;
  drain(): Promise<boolean>;
  promptVoice(input: HTMLTextAreaElement, scope: HTMLElement, disabled: boolean, complete: () => void): HTMLButtonElement;
  iteration(options: {
    draftKey: string; title: string; placeholder: string; buttonLabel: string; disabled: boolean;
    value?: string; onDraft?: (value: string) => void; submitTriggers?: (HTMLButtonElement | null)[];
    onSubmit: (note: string) => void;
  }): HTMLElement;
  resize(file: File, max: number): Promise<string>;
  lightbox(src: string, title: string): void;
  escape(text: string): string;
};

const number = (index: number) => String(index + 1).padStart(2, '0');
function scene(index: number): Frame {
  return { index, title: `${number(index)} · ${t('新场景', 'New scene')}`, desc: '', imagePrompt: '' };
}

function reindex(list: Frame[]) {
  return list.map((frame, index) => {
    // Only a generated prefix matching the frame's old position is a sequence number.
    const oldNumber = number(frame.index);
    const title = frame.title.startsWith(oldNumber + ' · ')
      ? number(index) + frame.title.slice(oldNumber.length) : frame.title;
    return { ...frame, index, title };
  });
}

function key(ws: Workshop) {
  return JSON.stringify([ws.id, ws.steps[4].activeStoryboardId ?? null]);
}

// A render replaces the entire editor. Keep edits scoped to the deck until the
// exact snapshot has been saved. A late blur cannot restore a previous image.
export function createStoryboardStudio(host: Host) {
  const edits = new Map<string, Map<number, Edit>>();
  const failedSaves = new Set<string>();
  let refreshSaveStatus = () => {};
  let activeThumb: HTMLButtonElement | undefined;
  let focus = 0;
  let count = 6;
  let active = '';
  let chain = false;
  let progress: { index: number; current: number; total: number; stopping: boolean } | undefined;
  let pending: Promise<void> = Promise.resolve();
  let timer: number | undefined;
  let starting = false;
  const limited = () => !host.workspaceImages && host.uploadOnly();
  const blocked = () => !host.workspaceImages && (host.uploadOnly() || host.localBlocked());
  const engine = () => host.workspaceImages ? t('工作区图片服务', 'Workspace image service') : host.engineName();
  const matches = (id: string) => !!host.current() && key(host.current()!) === id;
  const framesOf = (ws: Workshop) => (ws.steps[4].storyboardFrames ?? []).map((frame, index) => ({
    ...frame, index, ...edits.get(key(ws))?.get(index),
  }));

  function adopt(source: Workshop, result: Workshop, sameDeck = true) {
    const prev = source.steps[4].activeStoryboardId;
    if (source !== host.current() || result?.id !== source.id || !result.steps?.[4] ||
        (sameDeck && prev && result.steps[4].activeStoryboardId !== prev)) {
      throw new Error(t('故事板版本已变更，请重新打开后核对。', 'The storyboard changed. Reopen it to check the latest version.'));
    }
    host.replace(result);
  }

  async function save(id: string, replacement?: Frame[]) {
    const source = host.current();
    if (!source || key(source) !== id) return;
    const dirty = edits.get(id);
    if (!dirty?.size && !replacement) return;
    const snapshot = new Map(dirty);
    const list = replacement ?? framesOf(source);
    try {
      const next = await host.request(source.id, 'action', {
        action: 'update_storyboard_frames', versionId: source.steps[4].activeStoryboardId, frames: list,
      });
      if (next?.steps?.[4]?.storyboardFrames?.length !== list.length) throw new Error(t('分镜未完整保存', 'Some frames were not saved.'));
      adopt(source, next);
      // Native snapshots can still carry the HTML from before the edit.
      next.artifacts.saved[6] = next.artifacts.drafts[6] = null;
      for (const [index, edit] of snapshot) if (dirty?.get(index) === edit) dirty.delete(index);
      if (!dirty?.size) edits.delete(id);
      failedSaves.delete(id);
    } catch (error) {
      if (dirty?.size) failedSaves.add(id);
      throw error;
    } finally {
      if (matches(id)) refreshSaveStatus();
    }
  }

  function autosave(id: string, delay: number) {
    if (!matches(id)) return;
    failedSaves.delete(id);
    refreshSaveStatus();
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (!matches(id) || host.busy()) return;
      pending = pending.then(() => save(id)).catch(error => showToast(error.message, 'error'));
    }, delay);
  }

  async function run(id: string, task: () => Promise<void>, confirm?: () => Promise<boolean>) {
    if (starting || host.busy() || !matches(id)) return;
    starting = true;
    try {
      if (!await host.drain() || (confirm && !await confirm()) || host.busy() || !matches(id)) return;
      window.clearTimeout(timer);
      host.refresh(true);
      try {
        await pending;
        if (!matches(id)) return;
        await task();
      } finally {
        progress = undefined;
        host.refresh(false);
      }
    } catch (error) {
      showToast((error as Error).message, 'error', 6000);
    } finally {
      starting = false;
    }
  }

  async function draw(id: string, target: 'all' | 'missing' | number, note?: string) {
    if (!matches(id) || blocked()) return;
    const frames = framesOf(host.current()!);
    const indices = frames.map((_, i) => i).filter(i =>
      target === 'all' || target === i || (target === 'missing' && !frames[i].dataUrl));
    if (!indices.length) return;
    const overwrite = indices.filter(i => frames[i].dataUrl).length;
    const total = indices.length;
    const confirm = async () => {
      const replace = overwrite ? t(`其中 ${overwrite} 张已有画面会被替换。`, `${overwrite} existing image(s) will be replaced.`) : '';
      if (host.workspaceImages) {
        const review = host.current()?.steps[4].confirmed
          ? t('将重新打开第 05 步，后续测试和报告需重新确认。', 'Step 05 will reopen. Review the test and report again afterwards. ')
          : '';
        return showConfirmDialog(t(`生成 ${total} 张分镜图`, `Generate ${total} storyboard image(s)`),
          review + t(`将分镜文字、画面提示词和补充想法发送至工作区图片服务，按张计费。${replace}`,
            `Send frame text, prompts and ideas to the workspace image service, billed per image. ${replace}`),
          t('确认生成', 'Generate'));
      }
      return target !== 'all' || !overwrite || showConfirmDialog(t('重绘全部分镜？', 'Redraw all frames?'), replace, t('全部重绘', 'Redraw all'));
    };
    await run(id, async () => {
      if (blocked()) return;
      if (note !== undefined && typeof target === 'number') {
        const { title, desc, imagePrompt } = framesOf(host.current()!)[target];
        stash(id, target, { title, desc, imagePrompt, iterationNote: note });
      }
      // Legacy boards may have editable frames but no gallery entry. Resolve
      // their version before the first image so all requests use the same deck.
      const before = host.current()!;
      const step = before.steps[4];
      const prepare = !step.activeStoryboardId || (host.workspaceImages && (step.confirmed || step.prototypeScenario !== 'storyboard'));
      await save(id, prepare ? framesOf(before) : undefined);
      const saved = host.current()!;
      const deck = saved.steps[4].activeStoryboardId;
      if (host.workspaceImages && !deck) throw new Error(t('请先保存故事板。', 'Save the storyboard first.'));
      const style = saved.steps[4].prototypeStyle || 'illustration';
      let completed = 0;
      let failure = '';
      try {
        // Every result advances the group revision. Never run writes in parallel
        // or send a partially updated deck back on the next request.
        for (const index of indices) {
          if (progress?.stopping || blocked()) break;
          const source = host.current()!;
          const step = source.steps[4];
          const frame = step.storyboardFrames?.[index];
          if (!frame || source.id !== saved.id || step.activeStoryboardId !== deck) throw new Error(t('故事板已切换。', 'Storyboard changed.'));
          focus = index;
          progress = { index, current: completed + 1, total, stopping: false };
          host.refresh(true);
          const next = await host.request(source.id, 'generate-storyboard-frame', {
            storyboardId: deck, frameIndex: index, totalFrames: frames.length,
            frameTitle: frame.title, frameDesc: frame.desc, style,
            imagePrompt: frame.imagePrompt ?? '', iterationNote: frame.iterationNote ?? '',
            ...(host.workspaceImages ? { explicitImageConsent: true } :
              { storyAnchor: step.storyboardAnchor || '', usePrevRef: chain, ...host.localParams() }),
          }, () => !!progress?.stopping);
          if (!next?.steps?.[4]?.storyboardFrames?.[index]?.dataUrl) throw new Error(t('未收到分镜图。', 'No image returned.'));
          adopt(source, next);
          completed++;
        }
      } catch (err) {
        failure = (err as Error).message;
      }
      if (completed) await host.sync();
      if (!host.workspaceImages) await host.refreshEngine();
      if (progress?.stopping) showToast(t(`已停止，完成 ${completed}/${total} 格`, `Stopped after ${completed}/${total} frames`), 'warn');
      else if (failure || completed !== total) throw new Error(t(`已完成 ${completed}/${total} 格。${failure}`, `Completed ${completed}/${total} frames. ${failure}`));
      else showToast(typeof target === 'number' ? t(`已生成第 ${target + 1} 格画面`, `Frame ${target + 1} drawn`)
        : t(`已生成 ${completed} 张分镜图`, `Generated ${completed} storyboard images`));
    }, confirm);
  }

  function stash(id: string, index: number, edit: Edit) {
    if (!edits.has(id)) edits.set(id, new Map());
    edits.get(id)!.set(index, edit);
  }
function render() {
    const ws = host.current()!;
    const st = ws.steps[4];
    const id = key(ws);
    if (active !== id) {
      active = id;
      focus = 0;
      count = 6;
    }
    const busy = host.busy();
    const uploadOnly = limited();
    const frames = framesOf(ws);
    const gallery = st.storyboardGallery ?? [];
    const length = frames.length;
    const size = length || count;
    const style = st.prototypeStyle === 'photorealistic' ? 'photorealistic' : 'illustration';
    const escapeHtml = host.escape;
    const disabled = busy ? 'disabled' : '';
    const studio = document.createElement('div');
    studio.className = 'sb2';
    const button = (sel: string) => studio.querySelector<HTMLButtonElement>(sel);
    const navigate = async (index: number) => {
      if (!await host.drain() || !studio.isConnected || !matches(id)) return;
      focus = Math.max(0, Math.min(length - 1, index));
      host.refresh(host.busy());
      activeThumb?.focus({ preventScroll: true });
    };
    // Draining speech can append a final segment, and pending autosaves can
    // replace the workshop. Only transform the latest frames after both finish.
    const commit = (update: (frames: Frame[]) => Frame[] | undefined, next: number) => run(id, async () => {
      const list = update(framesOf(host.current()!));
      if (!list) return;
      await save(id, list);
      focus = next;
      await host.sync();
    });
    const action = (name: string, body: Body | ((frames: Frame[]) => Body) = {}, newVersion = false) => run(id, async () => {
      await save(id);
      const source = host.current()!;
      const next = await host.request(source.id, 'action', {
        action: name, storyboardId: source.steps[4].activeStoryboardId,
        ...(name === 'infer_storyboard_frame' ? {versionId: source.steps[4].activeStoryboardId} : {}),
        ...(typeof body === 'function' ? body(framesOf(source)) : body),
      });
      adopt(source, next, !newVersion);
      await host.sync();
    });
    const newStory = (feedback: string) => action('regenerate_storyboard_frames',
      { count: size, feedback, lang: isEn() ? 'en' : 'zh' }, true);
    const changeCount = async (n: number) => {
      if (n === size || busy) return;
      if (!length) {
        if (!await host.drain() || !studio.isConnected || !matches(id) || host.busy()) return;
        count = n;
        host.refresh(false);
        return;
      }
      if (n < length && !await showConfirmDialog(t(`缩减为 ${n} 格？`, `Reduce to ${n} frames?`),
        t(`将删除最后 ${length - n} 格的文字、提示词和画面。`, `The last ${length - n} frames and their contents will be removed.`),
        t('缩减', 'Reduce'), true)) return;
      if (!studio.isConnected || !matches(id)) return;
      await commit(list => Array.from({length: n}, (_, i) => list[i] ?? scene(i)), Math.min(n - 1, focus));
    };
    const drawn = frames.filter(f => f.dataUrl).length;
    const missing = length - drawn;
    focus = Math.max(0, Math.min(length - 1, focus));
    const index = focus;
    const frame = frames[index];
    const drawDisabled = busy || blocked() ? 'disabled' : '';
    const engineName = escapeHtml(engine());
    studio.innerHTML = `
      <div class="sb2-toolbar">
        ${uploadOnly ? '' : `<div class="sb2-seg" role="group" aria-label="${t('画面风格', 'Style')}">
          ${['illustration', 'photorealistic'].map(s => `<button type="button" class="${s === style ? 'is-on' : ''}" aria-pressed="${s === style}" data-sb-style="${s}" ${disabled}>${s === 'illustration' ? t('钢笔画', 'Pen ink') : t('电影感', 'Cinematic')}</button>`).join('')}
        </div>`}
        <div class="sb2-seg" role="group" aria-label="${t('格数', 'Frame count')}">
          ${[6, 9].map(n => `<button type="button" class="${size === n ? 'is-on' : ''}" aria-pressed="${size === n}" data-sb-count="${n}" ${disabled}>${n} ${t('格', 'frames')}</button>`).join('')}
        </div>
        ${gallery.length > 1 ? `<select id="sb2-version" class="sb2-version" aria-label="${t('切换故事板版本', 'Switch storyboard')}" ${disabled}>
          ${gallery.map(d => `<option value="${escapeHtml(d.id)}" ${(st.activeStoryboardId ?? gallery.at(-1)?.id) === d.id ? 'selected' : ''}>V${Number(d.version)} · ${d.frames.length}${t('格','f')}</option>`).join('')}
        </select>` : ''}
        <span class="sb2-spacer"></span>
        ${length ? `<button type="button" class="ghost sb2-newver" id="sb2-newver" ${disabled}>${t('＋ 新版本', '＋ New version')}</button>` : ''}
      </div>
      <div class="sb2-actionbar" aria-live="polite"></div>`;
    studio.querySelectorAll<HTMLButtonElement>('[data-sb-count]').forEach(b => {
      b.onclick = () => void changeCount(Number(b.dataset.sbCount));
    });
    studio.querySelectorAll<HTMLButtonElement>('[data-sb-style]').forEach(b => {
      b.onclick = () => void action('set_prototype_config', { scenario: 'storyboard', style: b.dataset.sbStyle });
    });
    const version = studio.querySelector<HTMLSelectElement>('#sb2-version');
    if (version) version.onchange = () => void action('select_storyboard_version', { versionId: version.value }, true);
    const bar = studio.querySelector<HTMLElement>('.sb2-actionbar')!;
    if (progress) {
      const {current, total, stopping, index: drawing} = progress;
      bar.innerHTML = `<div class="sb2-progress">
        <span class="sb-spinner sb2-spin-sm"></span>
        <div class="sb2-progress-text"><strong>${t(`正在生成第 ${drawing + 1} 格`, `Drawing frame ${drawing + 1}`)}</strong>
        <small>${current} / ${total} · ${engineName}</small></div>
        <div class="sb2-progress-track"><i style="width:${Math.max(4, (current - 1) / total * 100)}%"></i></div></div>
        <button type="button" class="sb2-stop" id="sb2-stop" ${stopping ? 'disabled' : ''}>${stopping ? t('正在停止…','Stopping…') :
          host.workspaceImages ? t('本格完成后停止','Stop after this frame') : t('停止','Stop')}</button>`;
      button('#sb2-stop')!.onclick = () => {
        if (!progress) return;
        progress.stopping = true;
        if (!host.workspaceImages) host.cancel();
        host.refresh(true);
      };
    } else if (!length) {
      bar.innerHTML = `<button type="button" class="accent sb2-primary" id="sb2-gen-story" ${disabled}>${busy ? t('正在编写故事线…', 'Writing storyline…') : t(`生成 ${size} 格故事线`, `Generate ${size}-frame storyline`)}</button>`;
    } else {
      if (!uploadOnly) {
        bar.innerHTML = `
          <button type="button" class="primary sb2-primary" id="sb2-gen-frame" ${drawDisabled}>${frame.dataUrl ? t('AI 重绘本格', 'AI redraw frame') : t('AI 生成本格', 'AI draw frame')}</button>
          <button type="button" id="sb2-gen-all" class="sb2-secondary" ${drawDisabled}>${t(`AI 生成全部 ${length} 格`, `AI draw all ${length} frames`)}</button>
          ${missing && drawn ? `<button type="button" class="ghost sb2-secondary" id="sb2-gen-missing" ${drawDisabled}>${t(`补齐 ${missing} 格`, `Fill ${missing} missing`)}</button>` : ''}`;
        button('#sb2-gen-frame')!.onclick = () => void draw(id, index);
        button('#sb2-gen-all')!.onclick = () => void draw(id, 'all');
        const fill = button('#sb2-gen-missing');
        if (fill) fill.onclick = () => void draw(id, 'missing');
      }
      const status = document.createElement('span');
      status.className = 'sb2-count tabular-nums';
      status.textContent = (!uploadOnly && blocked() ? t('请先启用本地绘图 · ', 'Enable local drawing · ') : '') +
        t(`已有画面 ${drawn}/${length}`, `${drawn}/${length} illustrated`);
      bar.append(status);
      if (drawn && missing && (missing > 1 || frame.dataUrl)) {
        const find = document.createElement('button');
        find.type = 'button';
        find.className = 'ghost sb2-find-missing';
        find.disabled = busy;
        find.textContent = t('定位下一空格', 'Next missing image');
        find.onclick = () => {
          const next = frames.findIndex((f, i) => i > index && !f.dataUrl);
          void navigate(next === -1 ? frames.findIndex(f => !f.dataUrl) : next);
        };
        bar.append(find);
      }
    }
    if (!length) {
      studio.insertAdjacentHTML('beforeend', `<div class="sb2-empty">
        <div class="sb2-empty-strip">${Array.from({length: size}, (_, i) => `<span>${number(i)}</span>`).join('')}</div>
        <strong>${t('先写故事，再画画面', 'Story first, then pictures')}</strong>
        <p>${uploadOnly ? t('生成故事线后可逐格上传草图。', 'Create an outline, then upload sketches.') :
          t('生成故事线后，可以逐格编辑、上传草图或用 AI 生成单格和整套画面。', 'Create an outline to edit frames, upload sketches or generate one or all images.')}</p></div>`);
      studio.append(host.iteration({
        draftKey: 'outline-' + id, title: t('故事线想法', 'Story ideas'),
        placeholder: t('描述主人公、场景和要解决的问题…', 'Describe the main character, setting and problem…'),
        buttonLabel: t('按想法生成故事线', 'Create from ideas'), disabled: busy,
        submitTriggers: [button('#sb2-gen-story')], onSubmit: newStory,
      }));
      return studio;
    }
    button('#sb2-newver')!.onclick = () => void newStory('');
    const strip = document.createElement('div');
    strip.className = 'sb2-strip';
    let drag: number | undefined;
    function move(from: number, to: number) {
      if (busy || from === to || to < 0 || to >= length) return;
      void commit(list => {
        list.splice(to, 0, list.splice(from, 1)[0]);
        return reindex(list);
      }, to);
    }
    frames.forEach((f, i) => {
      const thumb = document.createElement('button');
      if (index === i) activeThumb = thumb;
      thumb.type = 'button';
      thumb.className = `sb2-thumb ${index === i ? 'is-focus' : ''} ${progress?.index === i ? 'is-gen' : ''}`;
      thumb.title = f.title;
      thumb.setAttribute('aria-label', t(`第 ${i + 1} 格，${f.title}，${f.dataUrl ? '已有画面' : '缺少画面'}`,
        `Frame ${i + 1}, ${f.title}, ${f.dataUrl ? 'illustrated' : 'missing image'}`));
      thumb.setAttribute('aria-pressed', String(index === i));
      thumb.draggable = !busy;
      thumb.innerHTML = `${f.dataUrl ? `<img alt="" src="${escapeHtml(f.dataUrl)}" />` : '<span class="sb2-thumb-empty"></span>'}
        <em class="sb2-thumb-no">${number(i)}</em>`;
      thumb.onclick = () => void navigate(i);
      thumb.ondragstart = e => { drag = i; e.dataTransfer?.setData('text/plain', String(i)); };
      thumb.ondragend = () => { drag = undefined; };
      thumb.ondragover = e => { if (drag !== undefined) e.preventDefault(); };
      thumb.ondrop = e => { e.preventDefault(); if (drag !== undefined) move(drag, i); };
      strip.append(thumb);
    });
    if (length < 12) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'sb2-thumb sb2-thumb-add';
      add.disabled = busy;
      add.title = t('在末尾添加一格', 'Add frame');
      add.textContent = '＋';
      add.onclick = () => void commit(list => [...list, scene(list.length)], length);
      strip.append(add);
    }
    studio.append(strip);
    window.requestAnimationFrame?.(() => {
      const selected = strip.querySelector<HTMLElement>('.is-focus');
      if (!selected || !strip.isConnected) return;
      const offset = selected.getBoundingClientRect().left - strip.getBoundingClientRect().left;
      if (offset + selected.offsetWidth > strip.clientWidth) strip.scrollLeft += offset + selected.offsetWidth - strip.clientWidth + 8;
    });

    const editor = document.createElement('div');
    editor.className = 'sb2-editor';
    const num = number(index);
    const generating = progress?.index === index;
    editor.innerHTML = `
      <div class="sb2-visual">
        <div class="sb2-stage">
          <button type="button" class="sb2-nav sb2-prev" ${index ? '' : 'disabled'} aria-label="${t('上一格','Previous')}">‹</button>
          <div class="sb2-canvas">
            ${generating ? `<div class="sb2-loading"><div class="sb2-shimmer"></div><span class="sb-spinner"></span>
              <strong>${t(`正在生成第 ${num} 格…`, `Drawing frame ${num}…`)}</strong><small>${engineName}</small></div>` :
              frame.dataUrl ? `<img src="${escapeHtml(frame.dataUrl)}" alt="${escapeHtml(frame.title)}" class="sb2-img" />` :
                `<div class="sb2-placeholder"><strong>${t('这一格还没有画面','No image yet')}</strong>
                <small>${uploadOnly || blocked() ? t('可上传手绘草图','Upload a sketch') : t('点击「AI 生成本格」或上传草图','Use AI draw frame or upload a sketch')}</small></div>`}
            <span class="sb2-badge">${num} / ${number(length - 1)}</span>
          </div>
          <button type="button" class="sb2-nav sb2-next" ${index + 1 < length ? '' : 'disabled'} aria-label="${t('下一格','Next')}">›</button>
        </div>
        <div class="sb2-ed-actions">
          <button type="button" class="ghost sb2-upload" ${disabled}>${t('上传草图', 'Upload sketch')}</button>
          <input type="file" accept="image/*" hidden />
          ${frame.elapsedMs ? `<small class="sb2-meta">${escapeHtml(frame.model || engine())} · ${(frame.elapsedMs / 1000).toFixed(1)}s</small>` : ''}
        </div>
      </div>
      <div class="sb2-fields">
        <div class="sb2-title-row">
          <label for="sb-ed-title">${t(`第 ${num} 格 · 标题`, `Frame ${num} · Title`)}</label>
          <span class="sb2-save-status" role="status"></span>
          <button type="button" class="ghost sb2-retry" hidden ${disabled}>${t('重试保存', 'Retry save')}</button>
        </div>
        <input id="sb-ed-title" maxlength="500" class="sb2-title" type="text" value="${escapeHtml(frame.title)}" ${disabled} />
        <label for="sb-ed-desc">${t('故事描述','Story description')}</label>
        <textarea id="sb-ed-desc" maxlength="4000" class="sb2-desc" rows="2" placeholder="${t('这一格发生了什么？','What happens here?')}" ${disabled}>${escapeHtml(frame.desc)}</textarea>
        <label for="sb-ed-prompt">${t('画面提示词','Image prompt')}</label>
        <textarea id="sb-ed-prompt" maxlength="4000" class="sb2-desc" rows="2" placeholder="${t('补充构图、人物、光线和风格…','Composition, characters, lighting and style…')}" ${disabled}>${escapeHtml(frame.imagePrompt ?? frame.englishPrompt ?? '')}</textarea>
      </div>
      <div class="sb2-ed-foot">
        <button type="button" class="ghost sb2-move" data-move="-1" ${index === 0 || busy ? 'disabled' : ''}>${t('← 前移','← Earlier')}</button>
        <button type="button" class="ghost sb2-move" data-move="1" ${index + 1 === length || busy ? 'disabled' : ''}>${t('后移 →','Later →')}</button>
        ${length < 12 ? `<button type="button" class="ghost sb2-copy" ${disabled}>${t('复制文字到新格','Copy text to new frame')}</button>` : ''}
        <span class="sb2-spacer"></span>
        ${length > 1 ? `<button type="button" class="ghost sb2-del" ${disabled}>${t('删除本格','Delete frame')}</button>` : ''}
      </div>`;
    studio.append(editor);
    const indicator = editor.querySelector<HTMLElement>('.sb2-save-status')!;
    const retry = button('.sb2-retry')!;
    retry.onclick = () => autosave(id, 0);
    refreshSaveStatus = () => {
      const failed = failedSaves.has(id);
      const message = failed ? t('文字未保存', 'Text not saved') : edits.has(id)
        ? t('正在保存文字…', 'Saving text…') : t('文字已保存', 'Text saved');
      if (indicator.textContent !== message) indicator.textContent = message;
      indicator.classList.toggle('is-error', failed);
      retry.hidden = !failed;
    };
    refreshSaveStatus();
    const title = editor.querySelector<HTMLInputElement>('#sb-ed-title')!;
    const desc = editor.querySelector<HTMLTextAreaElement>('#sb-ed-desc')!;
    const prompt = editor.querySelector<HTMLTextAreaElement>('#sb-ed-prompt')!;
    let idea = frame.iterationNote ?? '';
    const edit = () => {
      if (busy || !studio.isConnected || !matches(id)) return;
      stash(id, index, { title: title.value, desc: desc.value, imagePrompt: prompt.value, iterationNote: idea });
      autosave(id, 450);
    };
    [title, desc, prompt].forEach(el => {
      el.addEventListener('input', edit);
      el.addEventListener('change', () => { edit(); autosave(id, 0); });
    });
    const ideas = host.iteration({
      draftKey: `frame-${id}-${index}`, title: t('本格补充想法', 'Ideas for this frame'),
      placeholder: t('例如，把场景改成雨夜，主人公撑着一把红伞…','For example, set this scene on a rainy night with a red umbrella…'),
      value: idea, onDraft: text => { idea = text; edit(); },
      disabled: busy,
      buttonLabel: t('更新本格故事', 'Update this story'),
      onSubmit: note => {
        if (!matches(id) || !studio.isConnected) return;
        const submitted = idea;
        const feedback = () => idea === submitted ? note : idea.trim();
        if (limited()) {
          void commit(list => {
            const text = feedback();
            if (!text) return;
            list[index].desc = [list[index].desc, text].filter(Boolean).join(' ');
            list[index].iterationNote = '';
            return list;
          }, index);
        } else {
          void action('infer_storyboard_frame', frames => ({ frameIndex: index, frames, iterationNote: feedback() }));
        }
      },
    });
    editor.querySelector('.sb2-fields')!.append(ideas);
    if (!uploadOnly) {
      const voice = host.promptVoice(prompt, studio, busy || blocked(), () => {
        edit();
        void draw(id, index);
      });
      const row = document.createElement('div');
      row.className = 'sb2-prompt-label';
      const label = editor.querySelector<HTMLElement>('label[for="sb-ed-prompt"]')!;
      label.before(row);
      row.append(label, voice);
      attachRecordingControl(voice);
    }
    button('.sb2-prev')!.onclick = () => void navigate(index - 1);
    button('.sb2-next')!.onclick = () => void navigate(index + 1);
    editor.querySelector('.sb2-img')?.addEventListener('click', () => host.lightbox(frame.dataUrl!, `${frame.title} · ${frame.desc}`));
    const file = editor.querySelector<HTMLInputElement>('input[type=file]')!;
    button('.sb2-upload')!.onclick = () => file.click();
    file.onchange = async () => {
      const upload = file.files?.[0];
      file.value = '';
      if (!upload) return;
      try {
        if (frame.dataUrl && !await showConfirmDialog(t('替换当前画面？', 'Replace this image?'),
          t(`上传将覆盖第 ${num} 格的原图，保留分镜文字。`, `Uploading replaces the image in frame ${num} and keeps its text.`),
          t('替换画面', 'Replace image'), true)) return;
        const dataUrl = await host.resize(upload, 1024);
        if (!matches(id) || !studio.isConnected) return;
        await commit(list => {
          list[index] = { ...list[index], dataUrl, model: undefined, elapsedMs: undefined };
          return list;
        }, index);
      } catch (err) { showToast((err as Error).message, 'error'); }
    };
    editor.querySelectorAll<HTMLButtonElement>('.sb2-move').forEach(b => {
      b.onclick = () => move(index, index + Number(b.dataset.move));
    });
    button('.sb2-copy')?.addEventListener('click', () => void commit(list => {
      const source = list[index];
      list.splice(index + 1, 0, {
        index: source.index, title: source.title, desc: source.desc,
        imagePrompt: source.imagePrompt ?? source.englishPrompt ?? '', iterationNote: source.iterationNote,
      });
      return reindex(list);
    }, index + 1));
    button('.sb2-del')?.addEventListener('click', async () => {
      if (!await showConfirmDialog(t('删除这一格？', 'Delete this frame?'), t(`第 ${num} 格的文字和画面将被删除。`, `Frame ${num} will be removed.`), t('删除','Delete'), true)) return;
      if (matches(id) && studio.isConnected) await commit(list => reindex(list.filter((_, i) => i !== index)), Math.max(0, index - 1));
    });
    studio.addEventListener('keydown', e => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey ||
          !(e.target as Element)?.matches('.sb2-thumb:not(.sb2-thumb-add),.sb2-nav')) return;
      const targets: Record<string, number> = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: length - 1 };
      const target = targets[e.key];
      if (target === undefined) return;
      e.preventDefault();
      if (target >= 0 && target < length && target !== index) void navigate(target);
    });
    const local = !uploadOnly && !host.workspaceImages;
    if (local || gallery.length > 1 || st.storyboardAnchor) {
      studio.insertAdjacentHTML('beforeend', `<details class="sb2-adv"><summary>${t('故事板设置','Storyboard settings')}</summary>
        <div class="sb2-adv-body">
          ${st.storyboardAnchor ? `<p class="sb2-anchor">${t('角色与场景设定','Character & setting')} · ${escapeHtml(st.storyboardAnchor)}</p>` : ''}
          <div class="sb2-adv-row">
            ${local ? `<button type="button" class="ghost sb2-opt" ${disabled}>${t('优化全部画面提示词','Optimize all prompts')}</button>
            <label class="sb2-check"><input type="checkbox" ${chain ? 'checked' : ''} ${disabled} />${t('延续上一格画面','Chain previous frame')}</label>` : ''}
            ${gallery.length > 1 ? `<button type="button" class="ghost sb2-delete-version" ${disabled}>${t('删除当前版本','Delete current version')}</button>` : ''}
          </div>
        </div></details>`);
      button('.sb2-opt')?.addEventListener('click', () => void action('translate_storyboard_prompts', frames => ({frames, style, lang: isEn() ? 'en' : 'zh'})));
      studio.querySelector<HTMLInputElement>('.sb2-check input')?.addEventListener('change', e => { chain = (e.target as HTMLInputElement).checked; });
      button('.sb2-delete-version')?.addEventListener('click', async () => {
        const versionId = st.activeStoryboardId ?? gallery.at(-1)?.id;
        const current = gallery.find(item => item.id === versionId);
        if (!current || !await showConfirmDialog(t(`删除故事板 V${current.version}？`, `Delete storyboard V${current.version}?`),
          t(`本版本的 ${length} 格文字和画面将全部删除，无法撤销。`, `All ${length} frames in this version will be permanently deleted.`),
          t('删除版本', 'Delete version'), true)) return;
        if (studio.isConnected && matches(id)) await action('delete_storyboard_version', { versionId }, true);
      });
    }
    return studio;
  }
  async function flush() {
    const source = host.current();
    if (!source || !await host.drain()) return false;
    window.clearTimeout(timer);
    await pending;
    if (!matches(key(source))) return false;
    await save(key(source));
    return true;
  }
  return { render, flush, redraw(index: number, note: string) { return draw(key(host.current()!), index, note); } };
}
