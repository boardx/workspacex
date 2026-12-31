import { compressImageFileToDataUrl, escHtml } from './activity';
import { t } from './i18n';
import { icon as projectIcon } from './localProjectIcons';
import { createTitleCover } from './localTitleCover';
import { resolveApiUrl } from './runtimeConfig';
import './localProjectEditor.css';

export interface EditorValues {
  name: string;
  members: string[];
  tags: string[];
  courseTag?: string;
  courseTags?: string[];
  localGroupDetails?: { description?: string; task?: string; scenario?: string };
  /** Omitted keeps the saved cover. An empty string explicitly restores the default. */
  coverImage?: string;
}

export function projectCourses(project: Pick<EditorValues, 'courseTag' | 'courseTags'>): string[] {
  return project.courseTags ?? (project.courseTag ? [project.courseTag] : []);
}

// Web reserves one of 20 slots for the AIDT profile, and the prefix "课程："
// consumes three of the 40 UTF-16 units in each stored tag.
const maxProjectLabels = 19;
const maxCourseLength = 37;

interface EditorOptions {
  kind: 'project' | 'group';
  existing?: Omit<EditorValues, 'coverImage'> & { coverUrl?: string };
  projectName?: string;
  roster?: string[];
  lockedMembers?: ReadonlySet<string>;
  assignedElsewhere?: ReadonlyMap<string, string>;
  courseTags?: string[];
  suggestions: string[];
  apiWithJobPoll: <T>(url: string, payload: Record<string, unknown>, shouldAbort?: () => boolean) => Promise<T>;
  imageSettings?: { port: number; imageBackend: string; ollamaPort: number; ollamaModel: string };
  defaultCover: (name: string) => string;
  onSave: (values: EditorValues) => Promise<void>;
}

const separator = /[,，、;；\n\r\t]/;

function rosterColumn(text: string) {
  const [header, ...rows] = text.split(/\r\n?|\n/);
  const column = header.split('\t').findIndex(label => /^(?:姓名|成员姓名|学生姓名|(?:full |member )?name)$/i.test(label.trim()));
  if (column < 0 || !rows.some(row => row.trim())) return null;
  return rows.map(row => row.split('\t')[column] ?? '').join('\n');
}

/** Preserve spaces in names and let a roster copied from a spreadsheet keep its row boundaries. */
export function chipField(input: HTMLInputElement, initial: string[], mode: false | 'tag' | { courseLimit: () => number },
  changed?: (values: Set<string>, skipped?: number) => void, existing?: ReadonlySet<string>) {
  const values = new Set<string>();
  const course = typeof mode === 'object' ? mode : null;
  const box = input.parentElement!;
  const add = (value: string) => {
    if (values.has(value) || existing?.has(value)) return;
    values.add(value);
    const chip = document.createElement('span');
    chip.className = 'pm-tag';
    chip.textContent = (mode === 'tag' ? '#' : '') + value;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', (course ? t('移除标签 ', 'Remove tag ') : t('移除', 'Remove ')) + value);
    remove.onclick = () => {
      values.delete(value);
      chip.remove();
      changed?.(values);
      input.setCustomValidity('');
      input.focus();
    };
    chip.appendChild(remove);
    box.insertBefore(chip, input);
  };
  const commit = () => {
    const pending = input.value.split(separator).map((s) => mode === 'tag' ? s.trim().replace(/^#+/, '').trim() :
      course ? s.trim().replace(/\s+/g, ' ') : s.trim()).filter(Boolean);
    if (!pending.length) {
      input.value = '';
      input.setCustomValidity('');
      return true;
    }
    if (mode === 'tag' && (pending.some((v) => v.length > 32) || new Set([...values, ...pending]).size > 10)) {
      input.setCustomValidity(t('最多添加 10 个标签，每个不超过 32 个字符。', 'Use up to 10 tags of 32 characters each.'));
      input.reportValidity();
      return false;
    }
    const previous = values.size;
    if (course) {
      const key = (v: string) => v.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
      const known = new Set([...values].map(key));
      const fresh = pending.filter(v => {
        const id = key(v);
        if (known.has(id)) return false;
        known.add(id);
        return true;
      });
      const limit = course.courseLimit();
      if (fresh.some(v => v.length > maxCourseLength || /\p{Cc}/u.test(v)) || values.size + fresh.length > limit) {
        input.setCustomValidity(t(`最多添加 ${limit} 个课程标签，每个不超过 ${maxCourseLength} 个字符。`,
          `Use up to ${limit} course tags of ${maxCourseLength} characters each.`));
        input.reportValidity();
        return false;
      }
      fresh.forEach(add);
    } else pending.forEach(add);
    input.value = '';
    changed?.(values, previous + pending.length - values.size);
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
    // A table contains complete names. Don't merge its first or last row with
    // a name the user typed before pasting, even in the middle of the input.
    const column = mode ? null : rosterColumn(text);
    if (column !== null && !column.trim()) return;
    const pasted = column === null ? text : ',' + column + ',';
    input.setRangeText(pasted.replace(/[\r\n\t]+/g, ','), input.selectionStart ?? 0, input.selectionEnd ?? 0, 'end');
    commit();
  };
  input.onblur = commit;
  initial.forEach(add);
  changed?.(values);
  return { values, commit };
}

/** The project members tab and the group editor enforce the same assignments. */
export function rosterChoices(roster: string[], initial: string[], assigned?: ReadonlyMap<string, string>, locked?: ReadonlySet<string>) {
  return roster.map((name, i) => {
    const checked = initial.includes(name);
    const other = !checked && assigned?.get(name);
    return `<label data-initial="${escHtml(Array.from(name)[0] ?? '')}"><input type="checkbox" name="member" value="${i}" ${checked ? 'checked' : ''} ${other || locked?.has(name) ? 'disabled' : ''}>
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
  const showTags = group || !!existing?.tags.length;
  const initialCourses = !group && existing ? projectCourses(existing) : [];
  const details = existing?.localGroupDetails;
  const search = t('搜索成员姓名', 'Search by name');
  const icon = (path: string) => group ? '' :
    `<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="${path}"/></svg>`;
  const nameLabel = group ? t('小组名称', 'Group name') : t('项目名称', 'Project name');
  const dialog = document.createElement('dialog');
  dialog.id = 'project-modal';
  dialog.className = group ? 'pm-dialog' : 'pm-dialog pm-project';
  dialog.setAttribute('aria-labelledby', 'pm-heading');
  const coverPanel = `
    <div class="pm-cover">
      ${group ? '' : `<h3>${t('项目封面', 'Project cover')}</h3>`}
      <div class="pm-cover-frame">
        <img id="pm-cover-img" alt="${t('封面预览', 'Cover preview')}" />
        <div id="pm-cover-loading" role="status" class="pm-cover-loading" hidden>
          <span class="pm-spinner"></span><em id="pm-cover-loading-text"></em>
        </div>
      </div>
      <div class="pm-cover-tools">
        <div class="pm-cover-actions">
          <button type="button" class="primary" id="pm-gen">${icon('M10 3l2.5 7 7 2.5-7 2.5L10 22l-2.5-7L1 12.5 7.5 10ZM19 2v6m-3-3h6')}${t('AI 生成封面', 'Generate with AI')}</button>
          <button type="button" class="${group ? 'ghost' : ''}" id="pm-upload">${icon('M12 3v12m-5-7 5-5 5 5M4 15v5h16v-5')}${t('上传图片', 'Upload image')}</button>
          <button type="button" class="ghost" id="pm-reset">${icon('M3 4v6h6M4 9a8.5 8.5 0 1 1 0 6')}${t('默认封面', 'Use default')}</button>
          <button type="button" class="ghost" id="pm-restore" hidden>${t('恢复原封面', 'Restore original')}</button>
          <button type="button" id="pm-title-cover" aria-describedby="pm-title-cover-hint" hidden>${t('制作文字封面', 'Create title cover')}</button>
          <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="${t('封面图片', 'Cover image')}" id="pm-file" hidden />
        </div>
        <p class="pm-hint" id="pm-title-cover-hint" hidden>${t('文字封面在本机制作，不消耗 AI 额度。', 'Title covers are made on this device and use no AI credits.')}</p>
        <p class="pm-hint">${group ? t('AI 将根据名称和标签生成封面。', 'AI uses the name and tags to create a cover.') : t('AI 根据项目名称生成封面。', 'AI uses the project name to create a cover.')}</p>
        <p class="pm-hint">${t('也可拖入 JPG、PNG 或 WebP 图片，最大 20 MB。', 'Or drop a JPG, PNG or WebP image up to 20 MB.')}</p>
      </div>
    </div>`;
  const directory = group ? `
    <div class="pm-directory">
      <div class="pm-roster-head">
        <span id="pm-member-label">${t('小组成员', 'Group members')}</span>
        <span id="pm-count" aria-live="polite"></span>
      </div>
      ${roster.length ? `<label class="pm-search">${projectIcon('search')}
        <input type="search" id="pm-search" placeholder="${search}" aria-label="${search}">
      </label>` : ''}
      ${roster.length > 1 ? '<button type="button" class="ghost" id="pm-select-visible"></button>' : ''}
      <div class="pm-roster" role="group" aria-labelledby="pm-member-label">
        <p role="status" class="pm-hint" hidden>${t('没有匹配的成员', 'No matching members')}</p>
        ${roster.length ? rosterChoices(roster, existing?.members ?? [], options.assignedElsewhere, options.lockedMembers) :
          `<p class="pm-hint">${t('请先在「项目成员」中添加成员。', 'Add people under Project members first.')}</p>`}
      </div>
      ${roster.length ? `<p class="pm-hint">${t('分组只保存在本机。可在「项目成员」中调整分组。', 'Groups are saved on this device. Change assignments in Project members.')}</p>` : ''}
    </div>` : '';
  dialog.innerHTML = `
    <div class="pm-head">
      <span class="pm-mark">${projectIcon(group ? 'groups' : 'folder', 22)}</span>
      <div>
        <h2 id="pm-heading">${heading}</h2>
        ${group && projectName ? `<p class="pm-hint">${escHtml(projectName)}</p>` : ''}
        ${!group && existing ? `<p class="pm-hint">${escHtml(existing.name)}</p>` : ''}
        ${!group && !existing ? `<p class="pm-hint">${t('创建项目后可以添加成员，每个小组独立开展 AIDT 工作坊。', 'Add members after creation. Each group gets its own AIDT workshop.')}</p>` : ''}
      </div>
      <button type="button" class="ghost pm-close" data-pm-close aria-label="${t('关闭', 'Close')}">×</button>
    </div>
    <form>
      <div class="pm-scroll"><fieldset class="pm-body">
        <div class="pm-info">
          <label class="pm-field">
            <span>${nameLabel} <em aria-hidden="true">*</em></span>
            <input id="pm-title" autofocus required maxlength="${group ? 120 : Math.max(60, existing?.name.length ?? 0)}" value="${escHtml(existing?.name)}"
              placeholder="${group ? t('例如，第 1 组', 'e.g. Group 1') : t('例如，校园服务设计', 'e.g. Campus service design')}">
            <small id="pm-name-count" aria-live="polite"></small>
          </label>
          ${group ? coverPanel : `<div class="pm-field">
            <label for="pm-course">${t('课程标签（可选）', 'Course tag (optional)')}</label>
            ${existing ? `<div class="pm-tags">
              <input id="pm-course" list="pm-course-tags" placeholder="${t('输入课程后回车', 'Type a course and press Enter')}">
            </div>` : `<input id="pm-course" list="pm-course-tags" maxlength="${maxCourseLength}"
              placeholder="${t('选择或输入课程名称', 'Select or enter a course name')}">`}
            <datalist id="pm-course-tags">${(options.courseTags ?? []).map(tag => `<option value="${escHtml(tag)}"></option>`).join('')}</datalist>
          </div>`}
          ${showTags ? `<div class="pm-fields">
            <div class="pm-field">
              <label for="pm-tag-input">${t('标签', 'Tags')}</label>
              <div class="pm-tags">
                <input id="pm-tag-input" placeholder="${t('输入标签后回车', 'Type a tag and press Enter')}">
              </div>
              <div class="pm-tag-suggest">${options.suggestions.slice(0, 8).map((tag) =>
                `<button type="button" class="pm-tag-sug" data-sug="${escHtml(tag)}">#${escHtml(tag)}</button>`).join('')}</div>
            </div>
            ${group ? `<label class="pm-field">${t('小组描述', 'Description')}
              <textarea name="description" rows="2" maxlength="500" placeholder="${t('简单介绍小组的目标和分工', 'What will this group work on?')}">${escHtml(details?.description)}</textarea>
            </label>` : ''}
          </div>` : ''}
        </div>
        ${group ? directory : coverPanel}
      </fieldset></div>
      <div class="pm-foot">
        <span id="pm-error" role="alert"></span>
        <button type="button" data-pm-close>${t('取消', 'Cancel')}</button>
        <button type="submit" class="primary" id="pm-submit">${existing ? t('保存', 'Save') : group ? t('创建小组', 'Create group') : t('创建项目', 'Create project')}</button>
      </div>
      <div class="pm-foot" id="pm-discard" hidden>
        <span role="alert">${t('放弃未保存的更改？', 'Discard unsaved changes?')}</span>
        <button type="button" class="ghost" id="pm-discard-yes">${t('放弃更改', 'Discard')}</button>
        <button type="button" class="primary" id="pm-resume">${t('继续编辑', 'Keep editing')}</button>
      </div>
    </form>`;
  document.body.appendChild(dialog);
  const find = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const title = find<HTMLInputElement>('#pm-title');
  const tagInput = find<HTMLInputElement>('#pm-tag-input');
  const suggestions = dialog.querySelectorAll<HTMLButtonElement>('[data-sug]');
  const course = find<HTMLInputElement>('#pm-course');
  const tags = showTags ? chipField(tagInput, existing?.tags ?? [], 'tag', values => {
    course?.setCustomValidity('');
    suggestions.forEach(el => { el.disabled = values.has(el.dataset.sug!) || values.size >= 10; });
  }) : null;
  const courses = !group && existing ? chipField(course, initialCourses, {
    courseLimit: () => maxProjectLabels - (tags?.values.size ?? 0),
  }) : null;
  const selected = () => selectedMembers(dialog, roster);
  const error = find('#pm-error');
  const submit = find<HTMLButtonElement>('#pm-submit');
  const cover = find<HTMLImageElement>('#pm-cover-img');
  const titleCover = find<HTMLButtonElement>('#pm-title-cover');
  const offerTitleCover = (show: boolean) => {
    titleCover.hidden = find('#pm-title-cover-hint').hidden = !show;
  };
  const file = find<HTMLInputElement>('#pm-file');
  const fields = find<HTMLFieldSetElement>('fieldset');
  let coverImage: string | undefined;
  let saving = false;

  const discard = find('#pm-discard');
  const snapshot = () => JSON.stringify([
    title.value, group ? find<HTMLTextAreaElement>('[name=description]').value : course.value,
    courses && [...courses.values],
    selected(), tags && [...tags.values], tagInput?.value, coverImage,
  ]);
  const initial = snapshot();
  const close = () => {
    dialog.close?.();
    dialog.remove();
  };
  const reviewDiscard = (show: boolean) => {
    discard.hidden = !show;
    find('.pm-foot').hidden = show;
    find('.pm-scroll').inert = show;
    (show ? find('#pm-resume') : title).focus();
  };
  const cancel = () => {
    if (saving) return;
    if (!discard.hidden) return reviewDiscard(false);
    if (snapshot() !== initial) return reviewDiscard(true);
    close();
  };
  find('#pm-discard-yes').onclick = close;
  find('#pm-resume').onclick = () => reviewDiscard(false);
  dialog.oncancel = (e) => { e.preventDefault(); cancel(); };
  dialog.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' && !e.isComposing && !e.defaultPrevented) { e.preventDefault(); cancel(); }
  };
  dialog.onpointerdown = (e) => {
    if (e.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) cancel();
  };
  const closeButtons = dialog.querySelectorAll<HTMLButtonElement>('[data-pm-close]');
  closeButtons.forEach(el => el.onclick = cancel);
  if (group) {
    const bulk = find<HTMLButtonElement>('#pm-select-visible');
    const available = () => [...dialog.querySelectorAll<HTMLInputElement>('.pm-roster label:not([hidden]) input:not(:disabled)')];
    const updateCount = () => {
      find('#pm-count').textContent = `${selected().length} / ${roster.length}`;
      if (!bulk) return;
      const choices = available();
      bulk.disabled = !choices.length;
      bulk.textContent = choices.length && choices.every(el => el.checked)
        ? t('取消选中所示成员', 'Deselect shown') : t('全选所示成员', 'Select shown');
    };
    if (bulk) bulk.onclick = () => {
      const choices = available();
      const select = choices.some(el => !el.checked);
      choices.forEach(el => { el.checked = select; });
      updateCount();
    };
    find('.pm-roster').onchange = updateCount;
    updateCount();
    const filter = find<HTMLInputElement>('#pm-search');
    if (filter) {
      const rows = [...dialog.querySelectorAll<HTMLElement>('.pm-roster label')];
      const filterRows = () => {
        const term = filter.value.trim().toLowerCase();
        rows.forEach((row, i) => { row.hidden = !roster[i].toLowerCase().includes(term); });
        find('.pm-roster [role=status]').hidden = rows.some(row => !row.hidden);
        updateCount();
      };
      filter.oninput = filterRows;
      filter.onkeydown = e => {
        if (e.isComposing) return;
        if (e.key === 'Enter') e.preventDefault();
        if (e.key === 'Escape' && filter.value) {
          e.preventDefault();
          filter.value = '';
          filterRows();
        }
      };
    }
  }
  suggestions.forEach((el) => {
    el.onclick = () => {
      if (!tags?.commit()) return;
      tagInput.value = el.dataset.sug!;
      tags.commit();
    };
  });

  const refreshCover = () => {
    const url = coverImage ?? existing?.coverUrl;
    cover.src = url ? resolveApiUrl(url) : defaultCover(title.value.trim() || heading);
    find<HTMLButtonElement>('#pm-reset').disabled = !url;
    find('#pm-restore').hidden = !existing?.coverUrl || coverImage === undefined;
  };
  const updateName = () => {
    title.setCustomValidity('');
    submit.disabled = !title.value.trim();
    find<HTMLButtonElement>('#pm-gen').disabled = submit.disabled;
    titleCover.disabled = submit.disabled;
    find('#pm-name-count').textContent = title.value.length >= title.maxLength - 15 ? `${title.value.length} / ${title.maxLength}` : '';
    if (!(coverImage ?? existing?.coverUrl)) refreshCover();
  };
  title.oninput = updateName;
  const requireName = () => {
    if (title.value.trim()) return true;
    title.setCustomValidity(t(`请填写${nameLabel}`, `Enter a ${nameLabel.toLowerCase()}`));
    title.reportValidity();
    return false;
  };

  async function changeCover(source: 'ai' | 'upload' | 'title', message: string, run: () => Promise<string>) {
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
      offerTitleCover(false);
      refreshCover();
    } catch (err) {
      if (source === 'ai') offerTitleCover(true);
      error.textContent = source === 'title'
        ? t('文字封面制作失败，请重试或上传图片。', 'Could not create the title cover. Retry or upload an image.')
        : err instanceof Error ? err.message : String(err);
    } finally {
      fields.disabled = false;
      submit.disabled = !title.value.trim();
      find('#pm-cover-loading').hidden = true;
    }
  }
  find('#pm-upload').onclick = () => file.click();
  const upload = (image?: File) => {
    if (!image || fields.disabled) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(image.type) || !image.size || image.size > 20 * 1024 * 1024) {
      error.textContent = t('请选择不超过 20 MB 的有效 JPG、PNG 或 WebP 图片。', 'Choose a valid JPG, PNG or WebP up to 20 MB.');
      return;
    }
    void changeCover('upload', t('正在读取图片…', 'Reading image…'), () => compressImageFileToDataUrl(image, 1280));
  };
  file.onchange = () => {
    upload(file.files?.[0]);
    file.value = '';
  };
  const frame = find('.pm-cover-frame');
  frame.ondragover = e => {
    e.preventDefault();
    if (!fields.disabled) frame.classList.add('pm-dropping');
  };
  frame.ondragleave = () => frame.classList.remove('pm-dropping');
  frame.ondrop = e => {
    e.preventDefault();
    frame.classList.remove('pm-dropping');
    upload(e.dataTransfer?.files[0]);
  };
  find('#pm-restore').onclick = () => {
    offerTitleCover(false);
    coverImage = undefined;
    error.textContent = '';
    refreshCover();
  };
  find('#pm-reset').onclick = () => {
    offerTitleCover(false);
    coverImage = existing?.coverUrl ? '' : undefined;
    error.textContent = '';
    refreshCover();
  };
  titleCover.onclick = () => {
    if (titleCover.hidden || !requireName()) return;
    void changeCover('title', t('正在制作文字封面…', 'Creating title cover…'), async () => createTitleCover(title.value, kind));
  };
  find('#pm-gen').onclick = () => {
    if (!requireName() || (group && !tags?.commit())) return;
    void changeCover('ai', t('正在生成封面…', 'Generating cover…'), async () => {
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
    if (!discard.hidden || submit.disabled || !requireName() || (tags && !tags.commit()) || (courses && !courses.commit())) return;
    if (courses && courses.values.size + (tags?.values.size ?? 0) > maxProjectLabels) {
      error.textContent = t('课程和其他标签合计最多 19 个。', 'Use up to 19 course and other tags in total.');
      course.focus();
      return;
    }
    const coursesChanged = courses && (courses.values.size !== initialCourses.length || initialCourses.some(c => !courses.values.has(c)));
    // PATCH replaces the whole object. Keep legacy task and scenario values when editing.
    const groupDetails = { ...details };
    if (group) {
      groupDetails.description = find<HTMLTextAreaElement>('[name=description]').value.trim();
      if (!groupDetails.description) delete groupDetails.description;
    }
    error.textContent = '';
    saving = submit.disabled = fields.disabled = true;
    const label = submit.textContent;
    submit.textContent = t('正在保存…', 'Saving…');
    closeButtons.forEach(el => { el.disabled = true; });
    try {
      await options.onSave({
        name: title.value.trim(),
        members: group ? selected() : existing?.members ?? [],
        tags: tags ? [...tags.values] : [],
        ...(group && (details || groupDetails.description) && { localGroupDetails: groupDetails }),
        ...(!group && !existing && { courseTag: course.value.trim() }),
        ...(courses && coursesChanged && { courseTags: [...courses.values] }),
        ...(coverImage !== undefined && { coverImage }),
      });
      saving = false;
      close();
    } catch (err) {
      error.textContent = err instanceof Error ? err.message : String(err);
      saving = submit.disabled = fields.disabled = false;
      submit.textContent = label;
      closeButtons.forEach(el => { el.disabled = false; });
    }
  };
  updateName();
  refreshCover();
  if (dialog.showModal) dialog.showModal();
  else dialog.open = true;
  title.focus();
}
