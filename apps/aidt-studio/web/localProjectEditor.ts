import { compressImageFileToDataUrl, escHtml } from './activity';
import { t } from './i18n';
import { resolveApiUrl } from './runtimeConfig';
import './localProjectEditor.css';

export interface EditorValues {
  name: string;
  members: string[];
  tags: string[];
  /** Omitted keeps the saved cover. An empty string explicitly restores the default. */
  coverImage?: string;
}

interface EditorOptions {
  kind: 'project' | 'group';
  existing?: Omit<EditorValues, 'coverImage'> & { coverUrl?: string };
  projectName?: string;
  roster?: string[];
  suggestions: string[];
  apiWithJobPoll: <T>(url: string, payload: Record<string, unknown>, shouldAbort?: () => boolean) => Promise<T>;
  imageSettings?: { port: number; imageBackend: string; ollamaPort: number; ollamaModel: string };
  defaultCover: (name: string) => string;
  onSave: (values: EditorValues) => Promise<void>;
}

const separator = /[,，、;；\n\r\t]/;

/** Preserve spaces in names and let a roster copied from a spreadsheet keep its row boundaries. */
function chipField(input: HTMLInputElement, initial: string[], isTag: boolean) {
  const values = new Set<string>();
  const box = input.parentElement!;
  const add = (value: string) => {
    if (values.has(value)) return;
    values.add(value);
    const chip = document.createElement('span');
    chip.className = 'pm-tag';
    chip.textContent = (isTag ? '#' : '') + value;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', t('移除', 'Remove ') + value);
    remove.onclick = () => {
      values.delete(value);
      chip.remove();
      input.setCustomValidity('');
      input.focus();
    };
    chip.appendChild(remove);
    box.insertBefore(chip, input);
  };
  const commit = () => {
    const pending = input.value.split(separator).map((s) => isTag ? s.trim().replace(/^#+/, '').trim() : s.trim()).filter(Boolean);
    if (!pending.length) {
      input.value = '';
      input.setCustomValidity('');
      return true;
    }
    if (isTag && (pending.some((v) => Array.from(v).length > 16) || new Set([...values, ...pending]).size > 8)) {
      input.setCustomValidity(t('最多添加 8 个标签，每个不超过 16 个字符。', 'Use up to 8 tags of 16 characters each.'));
      input.reportValidity();
      return false;
    }
    pending.forEach(add);
    input.value = '';
    input.setCustomValidity('');
    return true;
  };
  input.oninput = () => input.setCustomValidity('');
  input.onkeydown = (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter' || separator.test(event.key)) {
      event.preventDefault();
      commit();
    } else if (event.key === 'Backspace' && !input.value && values.size) {
      input.previousElementSibling?.querySelector('button')?.click();
    }
  };
  input.onpaste = (event) => {
    const text = event.clipboardData?.getData('text/plain') || '';
    if (!separator.test(text)) return;
    event.preventDefault();
    input.setRangeText(text.replace(/[\r\n\t]+/g, ','), input.selectionStart ?? 0, input.selectionEnd ?? 0, 'end');
    commit();
  };
  input.onblur = commit;
  initial.forEach(add);
  return { values, commit };
}

export function openLocalProjectEditor(options: EditorOptions) {
  const { kind, existing, projectName, defaultCover } = options;
  const group = kind === 'group';
  const roster = [...new Set(options.roster)];
  const heading = group
    ? (existing ? t('编辑小组', 'Edit group') : t('新建小组', 'New group'))
    : (existing ? t('编辑项目', 'Edit project') : t('新建项目', 'New project'));
  const memberLabel = group ? t('小组成员', 'Group members') : t('项目成员', 'Project members');
  const nameLabel = group ? t('小组名称', 'Group name') : t('项目名称', 'Project name');
  const dialog = document.createElement('dialog');
  dialog.id = 'project-modal';
  dialog.className = 'pm-dialog';
  dialog.setAttribute('aria-labelledby', 'pm-heading');
  dialog.innerHTML = `
    <div class="pm-head">
      <div>
        <h2 id="pm-heading">${heading}</h2>
        ${group && projectName ? `<p class="pm-hint">${escHtml(projectName)}</p>` : ''}
      </div>
      <button type="button" class="ghost pm-close" data-pm-close aria-label="${t('关闭', 'Close')}">×</button>
    </div>
    <form>
      <div class="pm-scroll"><fieldset class="pm-body">
        <div class="pm-cover">
          <div class="pm-cover-frame">
            <img id="pm-cover-img" alt="${t('封面预览', 'Cover preview')}" />
            <div id="pm-cover-loading" role="status" class="pm-cover-loading" hidden>
              <span class="pm-spinner"></span><em id="pm-cover-loading-text"></em>
            </div>
          </div>
          <div class="pm-cover-actions">
            <button type="button" class="primary" id="pm-gen">${t('AI 生成封面', 'Generate with AI')}</button>
            <button type="button" class="ghost" id="pm-upload">${t('上传图片', 'Upload image')}</button>
            <button type="button" class="ghost" id="pm-reset">${t('默认封面', 'Use default')}</button>
            <input type="file" accept="image/*" id="pm-file" hidden />
          </div>
          <p class="pm-hint">${t('AI 将根据名称和标签生成封面。', 'AI uses the name and tags to create a cover.')}</p>
        </div>
        <div class="pm-fields">
          <label class="pm-field">
            <span>${nameLabel} <em>*</em></span>
            <input id="pm-title" autofocus required maxlength="80" value="${escHtml(existing?.name)}"
              placeholder="${group ? t('例如，第 1 组', 'e.g. Group 1') : t('例如，校园自习空间', 'e.g. Campus study spaces')}">
          </label>
          <div class="pm-field">
            ${group
              ? `<span id="pm-member-label">${memberLabel} <span id="pm-count"></span></span>
                <div class="pm-roster" role="group" aria-labelledby="pm-member-label">
                  ${roster.length ? roster.map((name, i) =>
                    `<label><input type="checkbox" name="member" value="${i}" ${existing?.members.includes(name) ? 'checked' : ''}>${escHtml(name)}</label>`
                  ).join('') : `<p class="pm-hint">${t('项目暂无成员。请在“编辑项目”中添加成员后再分组。', 'Add members under Edit project before assigning them to groups.')}</p>`}
                </div>`
              : `<label for="pm-members">${memberLabel}</label>
                <div class="pm-tags">
                  <input id="pm-members" placeholder="${t('输入姓名后回车，或用逗号分隔', 'Press Enter or separate names with commas')}">
                </div>`}
          </div>
          <div class="pm-field">
            <label for="pm-tag-input">${t('标签', 'Tags')}</label>
            <div class="pm-tags">
              <input id="pm-tag-input" placeholder="${t('输入标签后回车', 'Type a tag and press Enter')}">
            </div>
            <div class="pm-tag-suggest">${options.suggestions.slice(0, 8).map((tag) =>
              `<button type="button" class="pm-tag-sug" data-sug="${escHtml(tag)}">#${escHtml(tag)}</button>`).join('')}</div>
          </div>
        </div>
      </fieldset></div>
      <div class="pm-foot">
        <span id="pm-error" role="alert"></span>
        <button type="button" class="ghost" data-pm-close>${t('取消', 'Cancel')}</button>
        <button type="submit" class="primary" id="pm-submit">${existing ? t('保存', 'Save') : group ? t('创建小组', 'Create group') : t('创建项目', 'Create project')}</button>
      </div>
    </form>`;
  document.body.appendChild(dialog);
  const find = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const title = find<HTMLInputElement>('#pm-title');
  const tagInput = find<HTMLInputElement>('#pm-tag-input');
  const tags = chipField(tagInput, existing?.tags ?? [], true);
  const members = group ? null : chipField(find<HTMLInputElement>('#pm-members'), existing?.members ?? [], false);
  const selected = () => [...dialog.querySelectorAll<HTMLInputElement>('input[name="member"]:checked')].map((el) => roster[Number(el.value)]);
  const error = find('#pm-error');
  const submit = find<HTMLButtonElement>('#pm-submit');
  const cover = find<HTMLImageElement>('#pm-cover-img');
  const file = find<HTMLInputElement>('#pm-file');
  const fields = find<HTMLFieldSetElement>('fieldset');
  let coverImage: string | undefined;
  let saving = false;

  const close = () => {
    if (saving) return;
    dialog.close?.();
    dialog.remove();
  };
  dialog.oncancel = (e) => { e.preventDefault(); close(); };
  dialog.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close(); }
  };
  dialog.onpointerdown = (e) => {
    if (e.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) close();
  };
  dialog.querySelectorAll<HTMLButtonElement>('[data-pm-close]').forEach((el) => el.onclick = close);
  if (group) {
    const updateCount = () => { find('#pm-count').textContent = `${selected().length} / ${roster.length}`; };
    find('.pm-roster').onchange = updateCount;
    updateCount();
  }
  dialog.querySelectorAll<HTMLButtonElement>('[data-sug]').forEach((el) => {
    el.onclick = () => {
      if (!tags.commit()) return;
      tagInput.value = el.dataset.sug!;
      tags.commit();
    };
  });

  const refreshCover = () => {
    const url = coverImage ?? existing?.coverUrl;
    cover.src = url ? resolveApiUrl(url) : defaultCover(title.value.trim() || heading);
  };
  title.oninput = () => {
    title.setCustomValidity('');
    if (!(coverImage ?? existing?.coverUrl)) refreshCover();
  };
  const requireName = () => {
    if (title.value.trim()) return true;
    title.setCustomValidity(t(`请填写${nameLabel}`, `Enter a ${nameLabel.toLowerCase()}`));
    title.reportValidity();
    return false;
  };

  async function changeCover(message: string, run: () => Promise<string>) {
    error.textContent = '';
    submit.disabled = fields.disabled = true;
    find('#pm-cover-loading-text').textContent = message;
    find('#pm-cover-loading').hidden = false;
    try {
      const result = await run();
      if (!dialog.isConnected) return;
      if (!/^data:image\/(png|jpe?g|webp);base64,.+/i.test(result)) {
        throw new Error(t('没有收到可用的封面图片。请重试或上传图片。', 'No usable cover image returned. Retry or upload an image.'));
      }
      // The shared upload helper falls back to the original bytes if compression failed.
      const preview = new Image();
      preview.src = result;
      try {
        await preview.decode?.();
      } catch {
        throw new Error(t('无法读取封面，请重试或上传其他图片。', 'Cannot read the cover. Retry or upload another image.'));
      }
      if (!dialog.isConnected) return;
      coverImage = result;
      refreshCover();
    } catch (err) {
      error.textContent = err instanceof Error ? err.message : String(err);
    } finally {
      submit.disabled = fields.disabled = false;
      find('#pm-cover-loading').hidden = true;
    }
  }
  find('#pm-upload').onclick = () => file.click();
  file.onchange = () => {
    const image = file.files?.[0];
    file.value = '';
    if (image) void changeCover(t('正在读取图片…', 'Reading image…'), () => compressImageFileToDataUrl(image, 1280));
  };
  find('#pm-reset').onclick = () => {
    coverImage = existing ? '' : undefined;
    error.textContent = '';
    refreshCover();
  };
  find('#pm-gen').onclick = () => {
    if (!requireName() || !tags.commit()) return;
    void changeCover(t('正在生成封面…', 'Generating cover…'), async () => {
      const name = title.value.trim();
      const result = await options.apiWithJobPoll<{ ok: boolean; isBlack?: boolean; dataUrl?: string; message?: string }>(
        '/api/image/test',
        {
          ...options.imageSettings,
          projectName: group && projectName ? `${projectName} · ${name}` : name,
          projectTags: [...tags.values],
          steps: 4,
          width: 512,
          height: 320,
        },
        () => !dialog.isConnected,
      );
      if (!result.ok || result.isBlack || !result.dataUrl) {
        throw new Error(result.message || t('未生成封面，请在模型管理中检查图片模型。', 'Check the image model in Model Manager and retry.'));
      }
      return result.dataUrl;
    });
  };
  find<HTMLFormElement>('form').onsubmit = async (e) => {
    e.preventDefault();
    if (submit.disabled || !requireName() || !tags.commit() || (members && !members.commit())) return;
    error.textContent = '';
    saving = submit.disabled = fields.disabled = true;
    try {
      await options.onSave({
        name: title.value.trim(),
        members: members ? [...members.values] : selected(),
        tags: [...tags.values],
        ...(coverImage !== undefined && { coverImage }),
      });
      saving = false;
      close();
    } catch (err) {
      error.textContent = err instanceof Error ? err.message : String(err);
      saving = submit.disabled = fields.disabled = false;
    }
  };
  refreshCover();
  if (dialog.showModal) dialog.showModal();
  else dialog.open = true;
  title.focus();
}
