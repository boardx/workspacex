import { t } from './i18n';
import { attachRecordingControl } from './recordingControl';
import { createRecordingInputs } from './recordingInput';
import { quadrantKeys, type TestGrid, type TestSave, type testView } from './testWorkflow';
import type { StepState } from './types';
import { showToast } from './ui';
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
  const actions = [primary, secondary];
  const recordingInput = createRecordingInputs(current, actions);
  const bar = document.createElement('div');
  bar.className = 'dschool-loop-bar';
  const title = document.createElement('strong');
  studio.append(title);

  function field(key: Parameters<typeof view.value>[0], label: string, placeholder: string) {
    const ta = document.createElement('textarea');
    ta.id = 'test-' + key;
    ta.setAttribute('aria-label', label);
    ta.placeholder = placeholder;
    ta.value = view.value(key);
    ta.disabled = locked;
    ta.addEventListener('input', () => {
      view.update(key, ta.value);
      const confirm = document.querySelector<HTMLButtonElement>('#btn-confirm-step');
      if (confirm) confirm.disabled = locked || view.dirty();
    });
    return ta;
  }

  const definitions = [
    ['q-pos', t('+ 有效亮点', '+ Worked well'), t('用户觉得顺手或眼前一亮的地方', 'What worked smoothly?')],
    ['q-neg', t('△ 痛点卡点', '△ Friction'), t('用户在哪一步犹豫、出错或卡住', 'Where did the user struggle?')],
    ['q-ask', t('? 用户疑问', '? Questions'), t('用户主动提出的问题', 'What did the user ask?')],
    ['q-new', t('✦ 新点子', '✦ Ideas'), t('现场想到的新功能或使用场景', 'New ideas sparked by the test')],
  ] as const;
  if (view.card === 8) {
    title.textContent = t('6-2 四格反馈表', '6-2 Feedback Grid');
    const goal = document.createElement('div');
    goal.className = 'test-goal-summary';
    goal.textContent = t('本轮测试目标 · ', 'Testing goal · ') + view.goal;
    studio.append(goal);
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
      }
      box.append(head, ta);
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
      const values = Object.fromEntries(quadrantKeys.map(k => [k, inputs[k].value.trim()])) as TestGrid;
      if (!Object.values(values).some(Boolean)) {
        updateStatus(true);
        inputs.positive.focus();
        return;
      }
      save({ action: 'save_feedback_grid', testGoal: view.goal, ...values }, [8, 9]);
    };
    secondary.textContent = t('查看测试清单', 'Review checklist');
    secondary.onclick = back;
    bar.append(primary, secondary);
  } else {
    const first = view.card === 7;
    const label = first ? t('本轮唯一测试目标', 'Single testing goal') : t('本轮优先改进项', 'Priority improvements');
    title.textContent = (first ? '6-1 ' : '6-3 ') + label;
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
        details.append(entry);
      });
      studio.append(details);
    }
    const ta = field(first ? 'goal' : 'improvements', label, first
      ? t('例如，新生能否独立找到并预约空闲教室？', 'Can a new student find and reserve a room unaided?')
      : t('根据反馈列出 1–3 项具体改动。', 'List one to three specific changes based on the feedback.'));
    ta.style.cssText = 'width:100%;min-height:82px;padding:10px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box;resize:vertical';
    studio.append(ta);
    if (!st.confirmed) studio.append(recordingInput(ta, label));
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
        save({ action: 'save_feedback_grid', testGoal: view.goal, ...grid, improvements: value }, [9]);
      }
    };
    bar.append(primary);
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
  if (!st.confirmed) studio.append(bar);
}
