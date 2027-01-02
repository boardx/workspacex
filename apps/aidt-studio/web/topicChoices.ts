import { t, tField } from './i18n';
import { insertDraft } from './stepRevision';
import { STEP_META } from './templates';
import { showConfirmDialog, showToast } from './ui';
import type { StepState } from './types';
import './topicChoices.css';

export const topicFeedbackKey = (id: string) => 'step0-cand-' + id;

// The choices below the chat can fill more than one screen. Keep the question
// above its answer in view without moving the embedding WorkspaceX page.
export function revealTopicAnswer(conversation: HTMLElement, turn: Element, firstChoice?: Element | null) {
  const viewport = conversation.getBoundingClientRect();
  const answer = turn.getBoundingClientRect();
  const alignAnswer = answer.top - viewport.top - 12;
  // On generation, show the answer followed by a usable first choice. On
  // follow-up questions, leave the candidate list below the conversation.
  conversation.scrollTop += firstChoice
    ? Math.max(alignAnswer, firstChoice.getBoundingClientRect().bottom - viewport.bottom + 16)
    : Math.min(alignAnswer, answer.bottom - viewport.bottom + 16);
}

type TopicPanel = {
  draftKey: string;
  title: string;
  placeholder: string;
  buttonLabel: string;
  disabled: boolean;
  onSubmit: (feedback: string) => Promise<void>;
};

function text<K extends keyof HTMLElementTagNameMap>(tag: K, value: string) {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

export function topicChoices(step: StepState, options: {
  id: string;
  busy: boolean;
  group: boolean;
  description?: string;
  offline?: boolean;
  panel: (options: TopicPanel) => HTMLElement;
  act: (body: Record<string, unknown>, indexes: number[]) => Promise<boolean | undefined>;
  current: () => StepState | undefined;
}) {
  const box = document.createElement('div');
  box.className = 'card-box topic-choices';
  const draft = (value: string, start: number, end = start) => {
    if (!box.isConnected || options.current() !== step) return;
    insertDraft(document.querySelector('#chat-input[data-step="0"]'), value, start, end);
  };
  const button = (label: string, run: () => void, style = 'ghost') => {
    const action = text('button', label);
    action.type = 'button';
    action.className = style;
    action.disabled = options.busy;
    action.onclick = run;
    return action;
  };
  const copy = (value: string, source: HTMLElement) => button(t('复制', 'Copy'), async () => {
    try {
      await navigator.clipboard.writeText(value);
      showToast(t('已复制命题。', 'Proposition copied.'), 'ok');
    } catch {
      if (!source.isConnected) return;
      window.getSelection()?.selectAllChildren(source);
      showToast(t('已选中命题，请手动复制。', 'Text selected. Copy it manually.'), 'warn');
    }
  });
  const choices = step.candidates ?? [];
  if (step.chosen && step.ready) {
    box.classList.add('topic-chosen');
    const chosen = text('p', step.chosen);
    box.append(text('strong', t('✓ 已选定本轮命题', '✓ Chosen proposition')), chosen, copy(step.chosen, chosen));
    if (choices.length) {
      const change = button(t('重新选择', 'Choose again'), async () => {
        if (step.confirmed && !await showConfirmDialog(
          t('重新选择命题？', 'Reopen this proposition?'),
          t('现有成果会保留，后续步骤需要复核。', 'Your work will be retained. Review downstream steps after changing the topic.'),
          t('重新选择', 'Choose again'))) return;
        if (box.isConnected && options.current() === step) await options.act({ action: 'rechoose_topic' }, []);
      });
      change.dataset.rechooseTopic = '';
      box.append(change);
    }
    return box;
  }
  if (step.confirmed || step.ready) return null;
  const topicFields = STEP_META[0].required;
  if (!choices.length) {
    const fields = topicFields.filter(key => !step.fields[key]?.trim());
    if (!fields.length) return null;
    const labels = fields.map(tField);
    box.append(text('strong', t('可以边聊边补充', 'Details to explore together')), text('p', labels.join(' · ')));
    if (options.offline) box.append(text('p', t(
      '离线也能提问。了解这些情况后，我会按模板整理三个候选命题。',
      'You can ask questions offline. Once we have these details, I’ll draft three options from a template.'
    )));
    box.append(button(t('将待填项放入讨论框', 'Insert missing fields'), () => {
      const lines = labels.map(label => label + t('：', ': '));
      draft(lines.join('\n'), lines[0].length);
    }));
    const description = options.description?.trim();
    if (description && fields.includes('遇到的问题')) {
      const cite = button(t('引用为问题', 'Use as the problem'), () => {
        const lines = fields.map(key => tField(key) + t('：', ': ') + (key === '遇到的问题' ? description : ''));
        draft(lines.join('\n'), fields.length === 1 ? lines[0].length : labels[0].length + t('：', ': ').length);
      });
      cite.dataset.citeDescription = '';
      box.append(text('p', t('小组描述 · ', 'Group description · ') + description), cite);
    }
    return box;
  }

  const heading = text('strong', t('比较候选命题', 'Compare propositions'));
  heading.tabIndex = -1;
  heading.dataset.topicHeading = '';
  const summary = text('small', '');
  summary.setAttribute('role', 'status');
  const pending = () => !!box.querySelector<HTMLTextAreaElement>('.iter-textarea')?.value.trim();
  const listed = choices.map((value, index) => {
    const row = document.createElement('section');
    const n = index + 1;
    const name = index === 3 ? t('小组自拟', 'Custom') : t('命题 ' + n, 'Option ' + n);
    const focus = topicFields.reduce(
      (text, key) => step.fields[key] ? text.replaceAll(step.fields[key], '') : text, value);
    const perspective = /替代办法|替代方式|替代方案|alternatives?|workarounds?/i.test(focus) ? t('替代办法', 'Alternatives')
      : /协作|合作|配合|协同|协调|先后|collaborat|coordinat/i.test(focus) ? t('协作顺序', 'Coordination')
      : /信息|判断|决定|线索|information|decide/i.test(focus) ? t('信息判断', 'Decisions')
        : /应对|解决|克服|deal with|overcome|navigate/i.test(focus) ? t('应对方式', 'Response') : '';
    const label = text('strong', perspective ? name + ' · ' + perspective : name);
    const content = text('p', value);
    const actions = document.createElement('div');
    actions.className = 'actions';
    const choose = button(options.group ? t('选用命题 ' + n, 'Choose option ' + n)
      : t('选用并确认命题 ' + n, 'Choose & confirm option ' + n), async () => {
      if (box.querySelector('.iter-mic-btn.is-recording, .iter-textarea[aria-busy="true"]')) {
        showToast(t('请先结束录音并等待转写完成。', 'Stop recording and wait for transcription first.'), 'warn');
        return;
      }
      if (pending() && !await showConfirmDialog(t('还有未提交的修改意见', 'Unsent feedback'),
        t('现在选用将跳过这次调整。继续选用吗？', 'Choosing this option skips your pending revision. Continue?'),
        t('继续选用', 'Choose anyway'))) return;
      if (box.isConnected && options.current() === step) await options.act({ action: 'choose_topic', index }, [0]);
    }, 'primary');
    choose.dataset.pickCandidate = String(index);
    const adapt = button(t('以此自拟', 'Adapt'), () => {
      // The group and local stores accept different English prefixes.
      const prefix = t('自拟命题：', options.group ? 'Custom topic: ' : 'Custom proposition: ');
      const message = prefix + value.replace(/[\r\n]+/g, ' ');
      draft(message, prefix.length, message.length);
    });
    const copyButton = copy(value, content);
    for (const control of [copyButton, adapt]) control.setAttribute('aria-label', control.textContent + ' · ' + name);
    const mark = button(t('加入对比', 'Compare'), () => {
      const marked = mark.getAttribute('aria-pressed') !== 'true';
      mark.setAttribute('aria-pressed', String(marked));
      mark.textContent = marked ? t('已加入对比', 'Comparing') : t('加入对比', 'Compare');
      update();
      if (row.hidden) filter.focus();
    });
    mark.setAttribute('aria-pressed', 'false');
    mark.setAttribute('aria-label', t('对比', 'Compare') + ' · ' + name);
    actions.append(choose, adapt, copyButton, mark);
    row.append(label, content, actions);
    return { row, mark };
  });
  const filter = button('', () => {
    filter.setAttribute('aria-pressed', String(filter.getAttribute('aria-pressed') !== 'true'));
    update();
  });
  function update() {
    const selected = listed.filter(item => item.mark.getAttribute('aria-pressed') === 'true');
    const active = !!selected.length && filter.getAttribute('aria-pressed') === 'true';
    filter.setAttribute('aria-pressed', String(active));
    filter.disabled = !selected.length || options.busy;
    filter.textContent = active ? t('显示全部', 'Show all') : t('只看对比项', 'Show shortlist');
    summary.textContent = t('已选 ' + selected.length + '/' + choices.length + ' 项对比', selected.length + '/' + choices.length + ' shortlisted');
    for (const item of listed) {
      item.row.hidden = active && !selected.includes(item);
      item.row.classList.toggle('is-marked', selected.includes(item));
    }
  }
  update();
  const header = document.createElement('div');
  header.className = 'topic-summary';
  header.append(heading, summary, filter);
  const brief = document.createElement('div');
  brief.className = 'topic-brief';
  const details = document.createElement('dl');
  const separator = t('：', ': ');
  const lines = topicFields.map(key => {
    const label = tField(key);
    const value = step.fields[key]?.trim() ?? '';
    details.append(text('dt', label), text('dd', value || t('未填写', 'Not specified')));
    return label + separator + value;
  });
  const edit = button(t('修改研究信息', 'Edit research details'), () => {
    draft(lines.join('\n'), tField(topicFields[0]).length + separator.length, lines[0].length);
  });
  brief.append(details);
  if (topicFields.some(key => step.fields[key]?.trim())) brief.append(edit);
  box.append(header, brief, ...listed.map(item => item.row));
  if (choices.length > 3) {
    box.append(text('small', t('再次自拟会替换小组自拟命题。', 'Submitting another custom proposition replaces the current one.')));
  }
  const key = topicFeedbackKey(options.id);
  box.append(options.panel({
    draftKey: key,
    title: t('调整候选命题', 'Refine propositions'),
    placeholder: t('补充限制条件或观察。留空沿用讨论材料，不含引导问答。', 'Add constraints or observations. Leave blank to use discussion notes, excluding guidance questions.'),
    buttonLabel: t('🔄 重新生成三个候选命题', '🔄 Regenerate 3 Options'),
    disabled: options.busy,
    onSubmit: async (feedback) => {
      if (choices.length > 3 && !await showConfirmDialog(t('重新生成候选命题？', 'Regenerate options?'),
        t('将替换所有候选，包括小组自拟的命题。可取消后先复制保留。', 'This replaces all options including your custom one. Cancel to copy it first.'),
        t('重新生成', 'Regenerate'), true)) return;
      if (!box.isConnected || options.current() !== step) return;
      const success = await options.act({ action: 'regenerate_candidates', feedback }, []);
      const latest = options.current();
      if (!latest) return;
      const focus = document.querySelector<HTMLElement>(success ? '[data-topic-heading]' : '.topic-choices .iter-textarea');
      focus?.focus({ preventScroll: true });
      focus?.scrollIntoView({ block: 'nearest' });
      if (success && latest.candidates?.length === choices.length && choices.every((v, i) => latest.candidates?.[i] === v)) {
        showToast(t('候选命题没有变化，试着补充具体场景或限制条件。', 'The options are unchanged. Add a specific context or constraint.'), 'warn');
      }
    },
  }));
  return box;
}
