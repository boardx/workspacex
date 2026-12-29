import { t } from './i18n';
import { attachRecordingControl } from './recordingControl';
import { createRecordingInputs } from './recordingInput';
import { appendAssignments, appendTaskTimer, feedbackLabels } from './testRecords';
import { quadrantKeys, type TestGrid, type TestSave, type testView } from './testWorkflow';
import type { StepState } from './types';
import { showConfirmDialog, showToast } from './ui';
import type { createVoiceAction } from './voiceAction';
import './testStudio.css';

type Options = {
  st: StepState;
  view: ReturnType<typeof testView>;
  busy: boolean;
  current: () => boolean;
  save: (payload: TestSave, cards: number[]) => void;
  back: () => void;
  loop: (improvement: string) => void;
  voice: (opts: Omit<Parameters<typeof createVoiceAction>[0], 'isCurrent' | 'beforeStart'>) => HTMLButtonElement;
};

export function appendTestForm(studio: HTMLElement, { st, view, busy, current, save, back, loop, voice }: Options) {
  const locked = busy || st.confirmed;
  const primary = document.createElement('button');
  primary.type = 'button';
  primary.className = 'primary';
  primary.disabled = locked;
  const secondary = document.createElement('button');
  secondary.type = 'button';
  secondary.className = 'ghost';
  secondary.disabled = busy;
  const revert = document.createElement('button');
  revert.id = 'test-revert';
  revert.type = 'button';
  revert.className = 'ghost';
  revert.textContent = t('撤销修改', 'Revert edits');
  revert.disabled = locked;
  const actions = [primary, secondary, revert];
  const recordingInput = createRecordingInputs(current, actions);
  const bar = document.createElement('div');
  bar.className = 'dschool-loop-bar';
  const title = document.createElement('strong');
  studio.append(title);

  type FieldKey = Parameters<typeof view.value>[0];
  const fields = new Map<FieldKey, HTMLTextAreaElement>();
  const draft = document.createElement('small');
  draft.className = 'test-draft-status';
  draft.setAttribute('role', 'status');
  const saved = view.card === 7 ? view.latest > 7 : view.card === 8 ? view.feedback : Boolean(view.improvements);
  let resetExtra: (() => void) | undefined;
  const syncDraft = () => {
    const dirty = view.dirty();
    const message = dirty ? view.card === 8 ? t('反馈未保存 · 右侧显示上次保存内容', 'Unsaved feedback · preview shows last save')
      : t('有未保存的修改', 'Unsaved changes') : saved ? t('已保存', 'Saved') : '';
    const confirm = document.querySelector<HTMLButtonElement>('#btn-confirm-step');
    if (confirm) confirm.disabled = locked || dirty;
    if (view.card === 9) primary.hidden = Boolean(confirm && saved && !dirty && view.complete);
    if (view.card === 8) {
      const header = document.querySelector('[data-artifact="8"] .artifact-head');
      let warning = header?.querySelector('.test-saved-preview');
      if (dirty && header && !warning) {
        warning = document.createElement('small');
        warning.className = 'test-saved-preview';
        warning.textContent = t('仅展示上次保存', 'Last saved version');
        header.append(warning);
      }
      if (!dirty) warning?.remove();
    }
    if (draft.textContent !== message) draft.textContent = message;
    draft.classList.toggle('is-dirty', dirty);
    revert.hidden = !dirty;
  };
  const replaceText = (input: HTMLTextAreaElement, text: string) => {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  revert.onclick = async () => {
    if (!await showConfirmDialog(t('撤销本卡修改？', 'Revert edits to this card?'),
      t('将恢复打开时的内容，未保存的修改会丢失。', 'Restore the original values and discard unsaved edits.'),
      t('撤销修改', 'Revert edits'), true)) return;
    if (!studio.isConnected || !current() || primary.disabled) return;
    const changed = [...fields].find(([key, input]) => input.value !== view.original(key));
    fields.forEach((input, key) => replaceText(input, view.original(key)));
    resetExtra?.();
    changed?.[1].focus();
  };
  primary.setAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter');
  primary.title = t('保存本卡（Ctrl / ⌘ + Enter）', 'Save this card (Ctrl / ⌘ + Enter)');

  function field(key: FieldKey, label: string, placeholder: string) {
    const ta = document.createElement('textarea');
    ta.id = 'test-' + key;
    ta.setAttribute('aria-label', label);
    ta.placeholder = placeholder;
    ta.value = view.value(key);
    ta.disabled = busy;
    ta.readOnly = st.confirmed;
    fields.set(key, ta);
    if (locked) return ta;
    ta.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.isComposing ||
          event.repeat || event.shiftKey || event.altKey || !current()) return;
      event.preventDefault();
      primary.click();
    });
    ta.addEventListener('input', () => {
      view.update(key, ta.value);
      syncDraft();
    });
    return ta;
  }

  const labels = feedbackLabels();
  const definitions = [
    ['q-pos', labels.positive, t('用户觉得顺手或眼前一亮的地方', 'What worked smoothly?')],
    ['q-neg', labels.negative, t('用户在哪一步犹豫、出错或卡住', 'Where did the user struggle?')],
    ['q-ask', labels.question, t('用户主动提出的问题', 'What did the user ask?')],
    ['q-new', labels.newIdea, t('现场想到的新功能或使用场景', 'New ideas sparked by the test')],
  ] as const;
  if (view.card === 8) {
    title.textContent = t('6-2 四格反馈表', '6-2 Feedback Grid');
    const goal = document.createElement('div');
    goal.className = 'test-goal-summary';
    goal.textContent = t('本轮测试目标 · ', 'Testing goal · ') + view.goal;
    studio.append(goal);
    if (!st.confirmed) resetExtra = appendTaskTimer(studio, { view, locked, current, syncDraft });
    if (!view.feedback && st.fields['现场反馈']) {
      const notes = document.createElement('p');
      notes.textContent = t('待归类的现场记录 · ', 'Unclassified notes · ') + st.fields['现场反馈'];
      studio.append(notes);
    }
    const grid = document.createElement('div');
    grid.className = 'dschool-quad-grid';
    const inputs = {} as Record<keyof TestGrid, HTMLTextAreaElement>;
    quadrantKeys.forEach((key, i) => {
      const [cls, label, placeholder] = definitions[i];
      const box = document.createElement('div');
      box.className = 'dschool-quad-box ' + cls;
      const head = document.createElement('div');
      head.className = 'dschool-quad-head';
      head.style.flexWrap = 'wrap';
      const heading = document.createElement('strong');
      heading.id = 'test-heading-' + key;
      heading.textContent = label;
      head.append(heading);
      const ta = inputs[key] = field(key, label, placeholder);
      if (!st.confirmed) {
        const mic = voice({
          input: ta, purpose: 'feedback', lockDuringRecording: actions, disabled: busy,
          onSpoken: () => {
            showToast(t(`已转录至「${label}」`, `Added voice note to "${label}"`), 'ok');
          },
        });
        mic.style.cssText = 'font-size:11.5px;padding:5px 9px;min-height:26px;white-space:nowrap';
        actions.push(mic);
        head.append(mic, recordingInput(ta, label, mic));
        attachRecordingControl(mic);
        mic.id = 'test-record-' + key;
        mic.setAttribute('aria-labelledby', mic.id + ' ' + heading.id);
        mic.setAttribute('aria-controls', ta.id);
      }
      box.append(head, ta);
      if (!st.confirmed) {
        const move = document.createElement('select');
        move.id = 'test-move-' + key;
        move.className = 'test-move';
        move.setAttribute('aria-label', t(`调整「${label}」的归类`, `Reclassify “${label}”`));
        move.title = t('先选中要移动的文字。未选中时移动整格。', 'Moves the selection, or the entire field when nothing is selected.');
        move.add(new Option(t('移动到…', 'Move to…'), ''));
        quadrantKeys.forEach((target, i) => {
          if (target !== key) move.add(new Option(definitions[i][1], target));
        });
        const toggle = () => { move.disabled = locked || !ta.value.trim(); };
        ta.addEventListener('input', toggle);
        toggle();
        move.onchange = () => {
          const target = inputs[move.value as keyof TestGrid];
          move.value = '';
          if (!target || primary.disabled || !current()) return;
          const start = ta.selectionStart, end = ta.selectionEnd;
          const text = (start === end ? ta.value : ta.value.slice(start, end)).trim();
          if (!text) return;
          const left = ta.value.slice(0, start);
          const right = ta.value.slice(end);
          const remaining = start === end ? '' : left + (left.endsWith('\n') ? right.replace(/^\n/, '') : right);
          replaceText(ta, remaining.trim());
          replaceText(target, [target.value.trimEnd(), text].filter(Boolean).join('\n'));
          target.focus();
          target.setSelectionRange(target.value.length - text.length, target.value.length);
        };
        box.append(move);
      }
      grid.append(box);
    });
    const status = document.createElement('small');
    status.className = 'test-grid-status';
    status.id = 'test-grid-status';
    status.setAttribute('role', 'status');
    const updateStatus = (invalid = false) => {
      const n = quadrantKeys.filter(key => inputs[key].value.trim()).length;
      const message = t(`已填写 ${n}/4 格`, `${n}/4 quadrants filled`) +
        (n ? '' : t(' · 请至少填写一项测试反馈。', ' · Enter at least one observation.'));
      if (status.textContent !== message) status.textContent = message;
      status.classList.toggle('is-error', invalid);
    };
    for (const input of Object.values(inputs)) {
      input.setAttribute('aria-describedby', status.id);
      input.addEventListener('input', () => updateStatus());
    }
    updateStatus();
    studio.append(grid, status);
    primary.id = 'save-test-feedback';
    primary.textContent = t('保存四象限反馈', 'Save feedback grid');
    primary.onclick = () => {
      if (view.startedAt) {
        showToast(t('请先标记任务是否完成，或清除计时。', 'Mark the task outcome or clear the timer first.'), 'warn');
        studio.querySelector<HTMLButtonElement>('#test-time-complete')?.focus();
        return;
      }
      const values = Object.fromEntries(quadrantKeys.map(k => [k, inputs[k].value.trim()])) as TestGrid;
      if (!Object.values(values).some(Boolean)) {
        updateStatus(true);
        inputs.positive.focus();
        return;
      }
      save({ action: 'save_feedback_grid', testGoal: view.goal, ...values, ...view.extraFields() }, [8, 9]);
    };
    secondary.textContent = t('查看测试清单', 'Review checklist');
    secondary.onclick = back;
    bar.append(primary, secondary);
  } else {
    const first = view.card === 7;
    const label = first ? t('本轮唯一测试目标', 'Single testing goal') : t('本轮优先改进项', 'Priority improvements');
    title.textContent = (first ? '6-1 ' : '6-3 ') + label;
    if (first && (view.prototype || view.purpose)) {
      const context = document.createElement('details');
      context.className = 'test-prototype-context';
      const summary = document.createElement('summary');
      summary.textContent = t('查看待测原型说明', 'Review prototype details');
      context.append(summary, [view.prototype && t(`待测原型 · ${view.prototype}`, `Prototype · ${view.prototype}`),
        view.purpose && t(`验证方向 · ${view.purpose}`, `Purpose · ${view.purpose}`)].filter(Boolean).join('\n'));
      studio.append(context);
    }
    const ta = field(first ? 'goal' : 'improvements', label, first
      ? view.prototype ? t(`用户能否独立使用「${view.prototype}」完成任务？`, `Can someone complete the task with “${view.prototype}” unaided?`)
        : t('用户能否独立完成关键任务？在哪一步需要提示？', 'Can someone complete the task unaided? Where is help needed?')
      : t('根据反馈列出 1–3 项具体改动。', 'List one to three specific changes based on the feedback.'));
    if (!first && view.feedback) {
      const details = document.createElement('details');
      details.className = 'test-feedback-summary';
      const summary = document.createElement('summary');
      summary.textContent = t('查看已保存的测试反馈', 'Review saved feedback');
      details.append(summary);
      quadrantKeys.forEach((key, index) => {
        const value = st.feedbackGrid?.[key]?.trim();
        if (!value) return;
        const entry = document.createElement('div');
        const heading = document.createElement('strong');
        heading.textContent = definitions[index][1];
        entry.append(heading, ' · ', value);
        if (!st.confirmed) {
          const use = document.createElement('button');
          use.type = 'button';
          use.id = 'test-use-' + key;
          use.className = 'ghost test-use';
          use.textContent = key === 'newIdea' ? t('引用到改进项', 'Use in improvements') : t('引入改进草稿', 'Use in draft');
          use.setAttribute('aria-label', use.textContent + ' · ' + heading.textContent);
          use.disabled = busy;
          use.onclick = () => {
            if (!current() || primary.disabled) return;
            const lines = new Set(ta.value.split('\n').map(line => line.trim()));
            const added = [...new Set(value.split('\n').map(line => line.trim()))].filter(line => line && !lines.has(line));
            if (added.length) replaceText(ta, [ta.value.trimEnd(), ...added].filter(Boolean).join('\n'));
            else showToast(t('这条反馈已在改进草稿中。', 'This feedback is already in the draft.'), 'ok');
            ta.focus();
          };
          entry.append(use);
        }
        if (key === 'newIdea') {
          entry.className = 'test-idea-preview';
          studio.append(entry);
        } else details.append(entry);
      });
      if (details.childElementCount > 1) studio.insertBefore(details, studio.querySelector('.test-idea-preview'));
    }
    ta.style.cssText = `width:100%;min-height:${first ? 56 : 82}px;padding:10px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box;resize:vertical`;
    studio.append(ta);
    if (!st.confirmed && !first) studio.append(recordingInput(ta, label));
    if (!first && (!st.confirmed || view.value('plan'))) resetExtra = appendAssignments(studio, ta, { view, locked, current, syncDraft });
    primary.id = first ? 'save-test-goal' : 'save-test-improvements';
    primary.textContent = first ? t('保存测试目标，填写反馈', 'Save goal and record feedback')
      : t('保存四象限与改进项', 'Save grid and improvements');
    primary.onclick = () => {
      const value = ta.value.trim();
      if (!value) {
        showToast(first ? t('请填写测试目标。', 'Enter a test goal.') : t('请填写本轮改进项。', 'Enter a priority improvement.'), 'warn');
        ta.focus();
        return;
      }
      if (first) save({ action: 'update_field', key: '测试目标', value }, [7]);
      else {
        const grid = Object.fromEntries(quadrantKeys.map(k => [k, view.value(k).trim()])) as TestGrid;
        save({ action: 'save_feedback_grid', testGoal: view.goal, ...grid, improvements: value, ...view.extraFields() }, [9]);
      }
    };
    bar.append(primary);
    if (first && !st.confirmed) bar.append(recordingInput(ta, label));
    if (!first) {
      secondary.textContent = t('带着改进项回到第 05 步', 'Iterate the Step 05 prototype');
      secondary.onclick = () => {
        const carry = ta.value.trim() || st.feedbackGrid?.negative?.trim();
        if (!carry) {
          showToast(t('请先填写要带回原型的改进项。', 'Enter an improvement to take back to the prototype.'), 'warn');
          ta.focus();
          return;
        }
        loop(carry);
      };
      bar.append(secondary);
    }
  }
  if (!st.confirmed) {
    syncDraft();
    const tools = document.createElement('div');
    tools.className = 'test-draft-tools';
    tools.append(draft, revert);
    bar.append(tools);
    studio.append(bar);
  }
}
