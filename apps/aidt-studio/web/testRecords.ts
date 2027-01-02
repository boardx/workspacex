import { t } from './i18n';
import type { testView } from './testWorkflow';
import type { StepState, Workshop } from './types';

export function feedbackLabels(translate: (zh: string, en: string) => string = t) {
  return {
    positive: translate('+ 有效亮点', '+ Worked well'),
    negative: translate('△ 操作卡点', '△ Friction'),
    question: translate('? 用户疑问', '? Questions'),
    newIdea: translate('✦ 新点子', '✦ Ideas'),
  };
}

export function prototypeVersions(step?: StepState) {
  if (!step) return [];
  const labels: string[] = [];
  const add = (kind: string, gallery?: { id: string; version: number }[], id?: string, legacy = false) => {
    const versions = Array.isArray(gallery) ? gallery : [];
    const selected = id ? versions.find(item => item.id === id) : versions.length === 1 ? versions[0] : undefined;
    if (selected && Number.isInteger(selected.version) && selected.version > 0) {
      labels.push(`${kind} V${selected.version}`);
    } else if (versions.length || legacy) {
      // Older projects have a single image or deck but no version metadata.
      labels.push(!id && versions.length <= 1 ? kind : kind + t(' · 版本待确认', ' · Check version'));
    }
  };
  add(t('🎬 故事板', '🎬 Storyboard'), step.storyboardGallery, step.activeStoryboardId, !!step.storyboardFrames?.length);
  add('📊 PPT', step.pptGallery, step.activePptId, !!step.pptSlides?.length);
  const image = step.customPrototypeImage;
  add('📱 UI', step.prototypeGallery, step.selectedPrototypeId,
    !!image && !step.forma3dGallery?.some(model => model.previewDataUrl === image));
  add('🧊 3D', step.forma3dGallery, step.selectedForma3dId);
  return labels;
}

export function checklistFields(ws: Workshop) {
  const step = ws.steps[5];
  const value = (key: string, suggestion?: string) =>
    step.testChecklist?.[key]?.trim() || step.fields[key]?.trim() ||
    (suggestion?.trim() ? t('建议 · ', 'Suggested · ') + suggestion.trim() : '');
  return {
    要请参与者做什么: value('要请参与者做什么', ws.steps[3]?.fields?.['使用过程']),
    要问的问题: value('要问的问题', suggestedQuestions(ws)),
    现场观察重点: value('现场观察重点', step.fields['测试目标']),
  };
}

export function suggestedQuestions(ws: Workshop) {
  const ideas = ws.steps[3];
  const goal = ws.steps[5]?.fields?.['测试目标']?.trim();
  const title = ideas?.top3Cards?.find(item => item.id === ideas.selectedTop3Id)?.title?.trim() || ideas?.fields?.['一句话点子'];
  // Before the first save, the engine may copy a broad hypothesis from Step 04.
  // Use the actual prototype tasks until the facilitator supplies a goal.
  const suggested = !ws.steps[5]?.ready && goal === ideas?.fields?.['最想验证什么']?.trim();
  const source = (suggested && title) || goal || title || ws.steps[2]?.hmwChoice;
  if (!source?.trim()) return '';
  const tasks = source.split(/[。？！?!\n]/)[0].replace(/^.*(?:完成|提供|实现|进行|使用)/u, '')
    .replace(/^.*\b(?:complete|perform|offer)\s+/iu, '').split(/、|和|与|以及|,|\band\b/u)
    .map(item => item.trim()).filter(Boolean).slice(0, 2);
  const questions = tasks.map(task => t(`参与者如何判断「${task}」已成功？`, `How did the participant know “${task}” had succeeded?`));
  if (questions.length) questions.push(t('如果操作失败，参与者如何发现原因并重试？', 'On failure, how did they identify the cause and retry?'));
  questions.push(t('刚才哪一步最难判断？你依据什么决定下一步操作？', 'Which step was hardest to figure out? What guided your next action?'));
  return questions.map((question, index) => `${index + 1}. ${question}`).join('\n');
}

const priorities = ['P0', 'P1', 'P2'];
export function assignmentRows(text = '') {
  const rows = text.split('\n').map(line => line.split('|').map(cell => cell.trim()));
  return priorities.map(priority => {
    const [, action = '', owner = '', review = ''] = rows.find(row => row[0] === priority) || [];
    return [priority, action, owner, review];
  });
}

export function displayAssignments(text?: string) {
  return assignmentRows(text).map(row => row.map(value => value || t('待安排', 'Unassigned')));
}

type Options = {
  view: ReturnType<typeof testView>;
  locked: boolean;
  current(): boolean;
  syncDraft(): void;
};

// The task clock is deliberately independent of the microphone and recording timeout.
export function appendTaskTimer(studio: HTMLElement, { view, locked, current, syncDraft }: Options) {
  const clock = document.createElement('div');
  clock.className = 'test-task-clock';
  const reading = document.createElement('strong');
  const button = (id: string, label: string) => {
    const el = document.createElement('button');
    el.id = 'test-time-' + id;
    el.type = 'button';
    el.className = 'ghost';
    el.disabled = locked;
    el.textContent = label;
    return el;
  };
  const start = button('start', t('开始任务计时', 'Start task timer'));
  const complete = button('complete', t('已完成', 'Completed'));
  const incomplete = button('incomplete', t('未完成', 'Incomplete'));
  const reset = button('reset', t('清除计时', 'Clear timer'));
  const elapsed = () => {
    const seconds = Math.max(0, Math.floor((Date.now() - view.startedAt) / 1000));
    return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
  };
  let interval = 0;
  const tick = () => {
    reading.textContent = t('任务计时 · ', 'Task time · ') + (view.startedAt ? elapsed() : view.value('timing') || '00:00');
  };
  const refresh = () => {
    const running = !!view.startedAt;
    start.hidden = running;
    start.textContent = view.value('timing') ? t('重新计时', 'Time again') : t('开始任务计时', 'Start task timer');
    complete.hidden = incomplete.hidden = !running;
    reset.hidden = !running && !view.value('timing');
    tick();
    window.clearInterval(interval);
    if (running) interval = window.setInterval(() => {
      if (!clock.isConnected || !view.startedAt) window.clearInterval(interval);
      else tick();
    }, 500);
  };
  const change = (value: string, running = false) => {
    if (!current() || locked) return;
    view.startedAt = running ? Date.now() : 0;
    view.update('timing', value);
    refresh();
    syncDraft();
  };
  start.onclick = () => change(view.value('timing'), true);
  complete.onclick = () => change(elapsed() + ' · ' + complete.textContent);
  incomplete.onclick = () => change(elapsed() + ' · ' + incomplete.textContent);
  reset.onclick = () => change('');
  clock.append(reading, start, complete, incomplete, reset);
  studio.append(clock);
  refresh();
  return () => change(view.original('timing'));
}

export function appendAssignments(studio: HTMLElement, improvements: HTMLTextAreaElement, { view, locked, current, syncDraft }: Options) {
  const plan = document.createElement('details');
  plan.className = 'test-assignments';
  const title = document.createElement('summary');
  title.textContent = t('安排下一轮改进 · 优先级、负责人和复测节点', 'Plan follow-up · priority, owner and retest milestone');
  plan.append(title);
  const options = document.createElement('datalist');
  options.id = 'test-action-options';
  const syncOptions = () => {
    options.replaceChildren(...improvements.value.split('\n').map(text => text.trim()).filter(Boolean).map(text => new Option(text, text)));
  };
  improvements.addEventListener('input', syncOptions);
  syncOptions();
  plan.append(options);
  const placeholders = [t('选择或输入改进项', 'Select or type a change'), t('负责人', 'Owner'), t('复测节点', 'Retest milestone')];
  const controls = priorities.map(priority => {
    const row = document.createElement('div');
    const label = document.createElement('strong');
    label.textContent = priority;
    row.append(label);
    plan.append(row);
    return placeholders.map((placeholder, col) => {
      const input = document.createElement('input');
      input.id = `test-${priority}-${col}`;
      input.type = 'text';
      input.placeholder = placeholder;
      input.setAttribute('aria-label', priority + ' ' + placeholder);
      input.disabled = locked;
      if (!col) input.setAttribute('list', options.id);
      input.oninput = () => {
        if (locked || !current()) return;
        const rows = controls.map((fields, i) => {
          const values = fields.map(field => field.value.replaceAll('|', '｜').trim());
          return values.some(Boolean) ? [priorities[i], ...values].join(' | ').trim() : '';
        });
        view.update('plan', rows.filter(Boolean).join('\n'));
        syncDraft();
      };
      row.append(input);
      return input;
    });
  });
  const fill = (text: string) => assignmentRows(text).forEach((row, i) => {
    controls[i].forEach((field, j) => { field.value = row[j + 1]; });
  });
  fill(view.value('plan'));
  plan.open = Boolean(view.value('plan'));
  studio.append(plan);
  return () => {
    fill(view.original('plan'));
    view.update('plan', view.original('plan'));
    syncDraft();
  };
}
