import { compressImageFileToDataUrl, escHtml } from './activity';
import { t } from './i18n';
import { resolveApiUrl } from './runtimeConfig';
import './localProjectEditor.css';

export interface EditorValues {
  name: string;
  members: string[];
  tags: string[];
  courseTag?: string;
  localGroupDetails?: { description?: string; task?: string; scenario?: string };
  /** Omitted keeps the saved cover. An empty string explicitly restores the default. */
  coverImage?: string;
}

interface EditorOptions {
  kind: 'project' | 'group';
  existing?: Omit<EditorValues, 'coverImage'> & { coverUrl?: string };
  projectName?: string;
  roster?: string[];
  assignedElsewhere?: ReadonlyMap<string, string>;
  courseTags?: string[];
  suggestions: string[];
  apiWithJobPoll: <T>(url: string, payload: Record<string, unknown>, shouldAbort?: () => boolean) => Promise<T>;
  imageSettings?: { port: number; imageBackend: string; ollamaPort: number; ollamaModel: string };
  defaultCover: (name: string) => string;
  onSave: (values: EditorValues) => Promise<void>;
}

const separator = /[,，、;；\n\r\t]/;

/** Preserve spaces in names and let a roster copied from a spreadsheet keep its row boundaries. */
export function chipField(input: HTMLInputElement, initial: string[], isTag: boolean) {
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
    if (isTag && (pending.some((v) => v.length > 32) || new Set([...values, ...pending]).size > 10)) {
      input.setCustomValidity(t('最多添加 10 个标签，每个不超过 32 个字符。', 'Use up to 10 tags of 32 characters each.'));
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

/** The project members tab and the group editor enforce the same assignments. */
export function rosterChoices(roster: string[], initial: string[], assigned?: ReadonlyMap<string, string>) {
  return roster.map((name, i) => {
    const checked = initial.includes(name);
    const other = !checked && assigned?.get(name);
    return `<label><input type="checkbox" name="member" value="${i}" ${checked ? 'checked' : ''} ${other ? 'disabled' : ''}>
      ${escHtml(name)}${other ? `<small>${escHtml(other)}</small>` : ''}</label>`;
  }).join('');
}

export function selectedMembers(container: HTMLElement, roster: string[]) {
  return [...container.querySelectorAll<HTMLInputElement>('input[name="member"]:checked')].map(el => roster[Number(el.value)]);
}

export function openLocalProjectEditor(options: EditorOptions) {
  const { kind, existing, projectName, defaultCover } = options;
  const group = kind === 'group';
  const roster = [...new Set(options.roster)];
  const heading = group
    ? (existing ? t('编辑小组', 'Edit group') : t('新建小组', 'New group'))
    : (existing ? t('编辑项目', 'Edit project') : t('新建项目', 'New project'));
  const showTags = group || !!existing;
  const details = existing?.localGroupDetails;
  const search = t('搜索成员姓名', 'Search by name');
  const icon = (path: string) => group ? '' :
    `<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="${path}"/></svg>`;
  const nameLabel = group ? t('小组名称', 'Group name') : t('项目名称', 'Project name');
  const dialog = document.createElement('dialog');
  dialog.id = 'project-modal';
  dialog.className = group ? 'pm-dialog' : 'pm-dialog pm-project';
  dialog.setAttribute('aria-labelledby', 'pm-heading');
  dialog.innerHTML = `
    <div class="pm-head">
      <div>
        <h2 id="pm-heading">${heading}</h2>
        ${group && projectName ? `<p class="pm-hint">${escHtml(projectName)}</p>` : ''}
        ${!group && !existing ? `<p class="pm-hint">${t('创建项目后可以添加成员，每个小组独立开展 AIDT 工作坊。', 'Add members after creation. Each group gets its own AIDT workshop.')}</p>` : ''}
      </div>
      <button type="button" class="ghost pm-close" data-pm-close aria-label="${t('关闭', 'Close')}">×</button>
    </div>
    <form>
      <div class="pm-scroll"><fieldset class="pm-body">
        <div class="pm-fields">
          <label class="pm-field">
            <span>${nameLabel}${group ? ' <em>*</em>' : ''}</span>
            <input id="pm-title" autofocus required maxlength="${group ? 120 : Math.max(60, existing?.name.length ?? 0)}" value="${escHtml(existing?.name)}"
              placeholder="${group ? t('例如，第 1 组', 'e.g. Group 1') : t('例如，校园服务设计', 'e.g. Campus service design')}">
            ${group ? '' : '<small id="pm-name-count" aria-live="polite"></small>'}
          </label>
          ${group ? `<div class="pm-field">
            <span id="pm-member-label">${t('小组成员', 'Group members')} <span id="pm-count"></span></span>
            ${roster.length > 8 ? `<input type="search" id="pm-search" placeholder="${search}" aria-label="${search}">` : ''}
            <div class="pm-roster" role="group" aria-labelledby="pm-member-label">
              <p role="status" class="pm-hint" hidden>${t('没有匹配的成员', 'No matching members')}</p>
              ${roster.length ? rosterChoices(roster, existing?.members ?? [], options.assignedElsewhere) :
                `<p class="pm-hint">${t('请先在「项目成员」中添加成员。', 'Add people under Project members first.')}</p>`}
            </div>
          </div>` : `<label class="pm-field">
            <span>${t('课程标签（可选）', 'Course tag (optional)')}</span>
            <input id="pm-course" list="pm-course-tags" maxlength="37" value="${escHtml(existing?.courseTag)}"
              placeholder="${t('选择或输入课程名称', 'Select or enter a course name')}">
            <datalist id="pm-course-tags">${(options.courseTags ?? []).map(tag => `<option value="${escHtml(tag)}"></option>`).join('')}</datalist>
          </label>`}
          ${showTags ? `<div class="pm-field">
            <label for="pm-tag-input">${t('标签', 'Tags')}</label>
            <div class="pm-tags">
              <input id="pm-tag-input" placeholder="${t('输入标签后回车', 'Type a tag and press Enter')}">
            </div>
            <div class="pm-tag-suggest">${options.suggestions.slice(0, 8).map((tag) =>
              `<button type="button" class="pm-tag-sug" data-sug="${escHtml(tag)}">#${escHtml(tag)}</button>`).join('')}</div>
          </div>` : ''}
          ${group ? `<details class="pm-extra">
            <summary>${t('更多信息', 'Additional details')}</summary>
            <label class="pm-field">${t('小组描述', 'Description')}
              <textarea name="description" rows="2" maxlength="500" placeholder="${t('简单介绍小组的目标和分工', 'What will this group work on?')}">${escHtml(details?.description)}</textarea>
            </label>
            <div>
              <label class="pm-field">${t('小组任务', 'Task')}<input name="task" maxlength="500" value="${escHtml(details?.task)}"></label>
              <label class="pm-field">${t('负责场景', 'Scenario')}<input name="scenario" maxlength="500" value="${escHtml(details?.scenario)}"></label>
            </div>
          </details>` : ''}
        </div>
        <div class="pm-cover">
          <div class="pm-cover-frame">
            <img id="pm-cover-img" alt="${t('封面预览', 'Cover preview')}" />
            <div id="pm-cover-loading" role="status" class="pm-cover-loading" hidden>
              <span class="pm-spinner"></span><em id="pm-cover-loading-text"></em>
            </div>
          </div>
          <div class="pm-cover-actions">
            <button type="button" class="primary" id="pm-gen">${icon('M10 3l2.5 7 7 2.5-7 2.5L10 22l-2.5-7L1 12.5 7.5 10ZM19 2v6m-3-3h6')}${t('AI 生成封面', 'Generate with AI')}</button>
            <button type="button" class="${group ? 'ghost' : ''}" id="pm-upload">${icon('M12 3v12m-5-7 5-5 5 5M4 15v5h16v-5')}${t('上传图片', 'Upload image')}</button>
            <button type="button" class="ghost" id="pm-reset">${icon('M3 4v6h6M4 9a8.5 8.5 0 1 1 0 6')}${t('默认封面', 'Use default')}</button>
            <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="${t('封面图片', 'Cover image')}" id="pm-file" hidden />
          </div>
          <p class="pm-hint">${group ? t('AI 将根据名称和标签生成封面。', 'AI uses the name and tags to create a cover.') : t('AI 根据项目名称生成封面。', 'AI uses the project name to create a cover.')}</p>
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
  const tags = showTags ? chipField(tagInput, existing?.tags ?? [], true) : null;
  const selected = () => selectedMembers(dialog, roster);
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
    const filter = find<HTMLInputElement>('#pm-search');
    if (filter) {
      const rows = [...dialog.querySelectorAll<HTMLElement>('.pm-roster label')];
      filter.onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
      filter.oninput = () => {
        const term = filter.value.trim().toLowerCase();
        rows.forEach((row, i) => { row.hidden = !roster[i].toLowerCase().includes(term); });
        find('.pm-roster [role=status]').hidden = rows.some(row => !row.hidden);
      };
    }
  }
  dialog.querySelectorAll<HTMLButtonElement>('[data-sug]').forEach((el) => {
    el.onclick = () => {
      if (!tags?.commit()) return;
      tagInput.value = el.dataset.sug!;
      tags.commit();
    };
  });

  const refreshCover = () => {
    const url = coverImage ?? existing?.coverUrl;
    cover.src = url ? resolveApiUrl(url) : defaultCover(title.value.trim() || heading);
    if (!group) find<HTMLButtonElement>('#pm-reset').disabled = !url;
  };
  const updateName = () => {
    title.setCustomValidity('');
    if (!group) {
      submit.disabled = !title.value.trim();
      find('#pm-name-count').textContent = title.value.length >= 45 ? `${title.value.length} / ${title.maxLength}` : '';
    }
    if (!(coverImage ?? existing?.coverUrl)) refreshCover();
  };
  title.oninput = updateName;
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
      fields.disabled = false;
      submit.disabled = !group && !title.value.trim();
      find('#pm-cover-loading').hidden = true;
    }
  }
  find('#pm-upload').onclick = () => file.click();
  file.onchange = () => {
    const image = file.files?.[0];
    file.value = '';
    if (!image) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(image.type) || !image.size || image.size > 20 * 1024 * 1024) {
      error.textContent = t('请选择不超过 20 MB 的有效 JPG、PNG 或 WebP 图片。', 'Choose a valid JPG, PNG or WebP up to 20 MB.');
      return;
    }
    void changeCover(t('正在读取图片…', 'Reading image…'), () => compressImageFileToDataUrl(image, 1280));
  };
  find('#pm-reset').onclick = () => {
    coverImage = existing ? '' : undefined;
    error.textContent = '';
    refreshCover();
  };
  find('#pm-gen').onclick = () => {
    if (!requireName() || (group && !tags?.commit())) return;
    void changeCover(t('正在生成封面…', 'Generating cover…'), async () => {
      const name = title.value.trim();
      const result = await options.apiWithJobPoll<{ ok: boolean; isBlack?: boolean; dataUrl?: string; message?: string }>(
        '/api/image/test',
        {
          ...options.imageSettings,
          projectName: group && projectName ? `${projectName} · ${name}` : name,
          projectTags: group && tags ? [...tags.values] : [],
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
    if (submit.disabled || !requireName() || (tags && !tags.commit())) return;
    const groupDetails = group ? Object.fromEntries(
      ['description', 'task', 'scenario'].map(key => [key, find<HTMLInputElement>(`[name="${key}"]`).value.trim()]).filter(([, v]) => v),
    ) : {};
    error.textContent = '';
    saving = submit.disabled = fields.disabled = true;
    try {
      await options.onSave({
        name: title.value.trim(),
        members: group ? selected() : existing?.members ?? [],
        tags: tags ? [...tags.values] : [],
        ...((details || Object.keys(groupDetails).length) && { localGroupDetails: groupDetails }),
        ...(!group && { courseTag: find<HTMLInputElement>('#pm-course').value.trim() }),
        ...(coverImage !== undefined && { coverImage }),
      });
      saving = false;
      close();
    } catch (err) {
      error.textContent = err instanceof Error ? err.message : String(err);
      saving = submit.disabled = fields.disabled = false;
    }
  };
  updateName();
  refreshCover();
  if (dialog.showModal) dialog.showModal();
  else dialog.open = true;
  title.focus();
}
