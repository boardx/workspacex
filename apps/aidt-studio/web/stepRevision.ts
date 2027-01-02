import { t, tField } from './i18n';
import { templateAttributes, templateStyles } from './artifactRules';
import { materializeCard, STEP_META } from './templates';
import { iterationMatches, quadrantKeys, testProgress, verifyIteration } from './testWorkflow';
import type { StepState, Workshop } from './types';
import { showToast } from './ui';

export function insertDraft(input: HTMLTextAreaElement | null, value: string, start: number, end = start) {
  if (!input?.isConnected || input.disabled || input.readOnly) return;
  if (input.value.trim()) {
    showToast(t('讨论框已有内容，请先发送或清空。', 'Send or clear your current draft first.'), 'warn');
  } else {
    input.value = value;
    input.setSelectionRange(start, end);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  input.focus();
}

// Only offer structured values from this step. A transcript or a help question
// can mention another person, idea or goal without having changed that field.
function revisionOptions(index: number, step: StepState) {
  const options: { label: string; prefix: string; value: string }[] = [];
  if (step.confirmed || !step.notes.length) return options;
  const add = (label: string, value?: string | null, prefix = label + t('：', ': ')) => {
    if (value?.trim()) options.push({ label, prefix, value: value.trim() });
  };
  const field = (key: string) => add(tField(key), step.fields[key]);
  switch (index) {
    case 0:
      // Once the three options are visible their comparison panel edits the whole brief.
      if (!step.chosen && !step.ready && !step.candidates?.length) STEP_META[0].required.forEach(field);
      break;
    case 1:
      if (step.ready) {
        const rows = step.interviews ?? [];
        const participant = step.activeInterviewId ? rows.find(row => row.id === step.activeInterviewId)
          : rows.length === 1 ? rows[0] : undefined;
        add(tField('一句原话'), participant?.selectedQuote);
        add(tField('观察到的行为'), participant?.behavior?.trim() || participant?.context);
        break;
      }
      field('访谈对象');
      add(t('访谈目标', tField('想了解什么')), step.fields['想了解什么']);
      add(t('学生拟题', 'Student question'), step.studentQuestion || step.fields['想问的问题']);
      break;
    case 2:
      if (step.personaConfirmed) {
        add(t('设计问题', 'design question'), step.hmwChoice || step.hmwOriginal, t('设计问题改为', 'Change the design question to '));
      } else if (step.personaCandidates?.length) {
        const active = step.personaCandidates.find(person => person.id && person.id === step.activePersonaId);
        add(tField('核心需求'), active?.coreNeed);
      } else if (!step.personaChosen) field('核心需求');
      break;
    case 3: {
      const ideas = step.ideas;
      if (step.selectedTop3Id || step.top3Cards?.length || Object.keys(ideas.votes ?? {}).length) break;
      const last = ideas.phase === 'sketch' ? ideas.sketches?.at(-1)
        : ideas.phase === 'scamper' ? ideas.variants?.at(-1)?.detail : null;
      add(t('上一个点子', 'last idea'), last, t('上一个点子改为', 'Change the last idea to '));
      break;
    }
    case 4:
      field('原型用途');
      field('展示图说明');
      break;
    case 5: {
      const { goal, feedback, improvements } = testProgress(step);
      add(tField('测试目标'), goal);
      // A saved grid is edited per quadrant. Its joined text cannot be safely split back.
      if (!feedback) field('现场反馈');
      add(tField('本轮改进'), improvements);
      break;
    }
  }
  return options;
}

export function appendStepRevisions(slot: HTMLElement, input: HTMLTextAreaElement, index: number, step: StepState, canEdit: () => boolean) {
  if (input.disabled || input.readOnly) return;
  const actions = document.createElement('div');
  actions.className = 'actions';
  for (const { label, prefix, value } of revisionOptions(index, step)) {
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'ghost';
    edit.textContent = t('修改', 'Edit ') + label;
    edit.onclick = () => {
      if (!edit.isConnected || !canEdit()) return;
      insertDraft(input, prefix + value, prefix.length, prefix.length + value.length);
    };
    actions.append(edit);
  }
  if (!actions.childElementCount) return;
  if (index === 2 && step.hmwChoice) {
    const reminder = document.createElement('small');
    reminder.textContent = t('发送修改后需重新选择设计问题。', 'Choose a design question again after sending your changes.');
    actions.append(reminder);
  }
  // Keep the actions accessible when earlier discussion has been folded away.
  (slot.querySelector(':scope > .turn:last-child') ?? slot).append(actions);
}

// Model only what group storage removes from our own freshly rendered template.
// Compare the complete stored DOM without removing attributes, text or images
// from it. Anything unexpected in a participant's card prevents replacement.
function storedTemplate(html: string) {
  const expected = document.createElement('template');
  expected.innerHTML = html;
  for (const el of expected.content.querySelectorAll('*')) {
    for (const name of el.getAttributeNames()) {
      if (!templateAttributes['*'].includes(name) && !templateAttributes[el.localName]?.includes(name)) el.removeAttribute(name);
    }
    const style = el.getAttribute('style');
    if (!style) continue;
    const kept = style.split(';').flatMap(declaration => {
      const [name, value] = declaration.split(':').map(part => part.trim());
      return value && templateStyles[name]?.some(rule => rule.test(value)) ? [name + ':' + value] : [];
    });
    if (kept.length) el.setAttribute('style', kept.join(';'));
    else el.removeAttribute('style');
  }
  return expected.content;
}

// Chat updates structured fields, while a saved board or checklist may still
// contain the previous field. Never replace an edited card or a newer draft.
export async function syncRevisionCards(
  before: Workshop, current: Workshop, index: number,
  sync: (ws: Workshop, index: number, cards: number[]) => Promise<Workshop>,
  generateDiscoveryCard = false,
) {
  const step = current.steps[index];
  if (before.id !== current.id || step.confirmed || step.notes.at(-1)?.guideOnly) return current;
  const prior = before.steps[index];
  const { saved, drafts } = current.artifacts;
  const generated = (card: number, allowFirst = false) => {
    const cached = [saved[card], drafts[card], before.artifacts.saved[card], before.artifacts.drafts[card]];
    if (!cached.some(Boolean)) return allowFirst;
    if (!allowFirst && !saved[card] && !drafts[card]) return false;
    const previous = materializeCard(before, index, card);
    let expected: DocumentFragment | undefined;
    for (const html of new Set(cached)) {
      if (!html || html === previous) continue;
      const stored = document.createElement('template');
      stored.innerHTML = html;
      expected ??= storedTemplate(previous);
      if (!stored.content.isEqualNode(expected)) return false;
    }
    return true;
  };
  const cards: number[] = [];
  if (index === 1 && generateDiscoveryCard && generated(2, true)) cards.push(2);
  if (index === 2 && !step.personaConfirmed && Object.keys(step.fields).some(key => prior.fields[key] !== step.fields[key]) && generated(3)) cards.push(3);
  if (index === 4 && prior.fields['原型用途'] !== step.fields['原型用途'] && generated(6)) cards.push(6);
  if (index === 5) {
    if (prior.fields['测试目标'] !== step.fields['测试目标'] && generated(7)) cards.push(7);
    const gridChanged = quadrantKeys.some(key => (prior.feedbackGrid?.[key] ?? '') !== (step.feedbackGrid?.[key] ?? ''));
    if (gridChanged && generated(8, true)) cards.push(8);
    if (testProgress(step).complete && !iterationMatches(step, saved[9]) && generated(9, true)) cards.push(9);
  }
  if (!cards.length) return current;
  // The message was already saved. Keep its receipt intact if the card sync fails.
  const synced = await sync({ ...current, artifacts: { drafts: [...drafts], saved: [...saved] } }, index, cards);
  if (cards.includes(9)) {
    verifyIteration(step, synced.artifacts.saved[9]);
    verifyIteration(synced.steps[5], synced.artifacts.saved[9]);
  }
  return synced;
}
