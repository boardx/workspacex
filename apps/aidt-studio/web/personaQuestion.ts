import { t } from './i18n';
import { showToast } from './ui';
import type { StepState } from './types';

function action(label: string, disabled: boolean, click: () => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.disabled = disabled;
  button.onclick = click;
  return button;
}

function questionFormula(step: StepState, busy: boolean) {
  const people = step.personaCandidates || [];
  const details = document.createElement('details');
  details.open = !step.hmwOriginal;
  const heading = document.createElement('summary');
  heading.textContent = t('选择画像，参考 HMW 公式', 'Choose a persona and review the HMW formula');
  const select = document.createElement('select');
  select.setAttribute('aria-label', t('设计问题面向的画像', 'Persona for this question'));
  select.add(new Option(t('全部画像', 'All personas'), ''));
  people.forEach(person => select.add(new Option(person.name || person.role, person.id)));
  select.hidden = !people.length;
  select.disabled = busy;
  const formula = document.createElement('p');
  const update = () => {
    const selected = people.find(person => person.id === select.value);
    const group = selected ? [selected] : people;
    const values = (key: 'name' | 'coreNeed' | 'scene' | 'barrier' | 'outcome') =>
      [...new Set(group.map(p => p[key]?.trim()).filter(Boolean))].join(t('、', ', '));
    const user = values('name') || step.fields['目标用户'] || '…';
    const scene = values('scene') || step.fields['具体场景'] || '…';
    const barrier = values('barrier') || step.fields['核心阻碍'] || '…';
    const need = values('coreNeed') || step.fields['核心需求'] || '…';
    const outcome = (step.hmwOriginal && step.fields['期望结果']) || values('outcome') || step.fields['期望结果'] || '…';
    formula.textContent = t(
      `围绕【${need}】，我们如何帮助【${user}】在【${scene}】克服【${barrier}】，从而【${outcome}】？`,
      `Given the need [${need}], how might we help [${user}] in [${scene}] overcome [${barrier}] to achieve [${outcome}]?`);
  };
  select.onchange = update;
  update();
  const insert = action(t('引用到原稿', 'Use in draft'), busy, () => {
    const input = document.querySelector<HTMLTextAreaElement>('#chat-input[data-step="2"]');
    if (!input || input.disabled) return;
    if (input.value.trim()) {
      showToast(t('讨论框已有内容，请先发送或清空。', 'Send or clear the current draft first.'), 'warn');
    } else {
      input.value = formula.textContent!;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    input.focus();
  });
  details.append(heading, select, formula, insert);
  return details;
}

export function questionPanel(step: StepState, busy: boolean, choose: (text: string) => void) {
  const box = document.createElement('div');
  box.className = 'card-box question-review';
  const heading = document.createElement('strong');
  heading.textContent = t('定义 2/2 · 设计问题 HMW', 'Define 2/2 · How might we…');
  box.append(heading, questionFormula(step, busy));
  const original = step.hmwOriginal?.trim();
  const choice = step.hmwChoice?.trim();
  const list = [...new Set([original, ...(step.hmwRewrites || [])].map(item => item?.trim()).filter(Boolean))];
  list.forEach((text, index) => {
    if (!text) return;
    const number = original ? index : index + 1;
    const row = document.createElement('div');
    row.className = 'question-row';
    const content = document.createElement('span');
    content.textContent = text;
    const selected = choice === text;
    const actions = document.createElement('div');
    actions.className = 'question-actions';
    const name = number ? t(`改写 ${number}`, `Rewrite ${number}`) : t('原稿', 'draft');
    const label = selected
      ? t('✓ 采用' + name, '✓ Using ' + name)
      : t('选用' + name, 'Use ' + name);
    const pick = action(label, busy || selected, () => choose(text));
    pick.dataset.pickHmw = String(number);
    pick.className = selected ? 'primary' : '';
    pick.setAttribute('aria-pressed', String(selected));
    const editor = document.createElement('textarea');
    editor.rows = 3;
    editor.value = text;
    editor.setAttribute('aria-label', t('修改' + name, 'Edit ' + name));
    const edit = action(number ? t('只改这条', 'Edit only this') : t('修改原稿', 'Edit draft'), busy, () => {
      const use = action(t('选用修改稿', 'Use edit'), false, () => {
        if (editor.value.trim()) choose(editor.value.trim());
      });
      editor.oninput = () => { use.disabled = !editor.value.trim(); };
      const cancel = action(t('取消', 'Cancel'), false, () => {
        editor.value = text;
        editor.replaceWith(content);
        actions.replaceChildren(pick, edit);
        edit.focus();
      });
      actions.replaceChildren(use, cancel);
      content.replaceWith(editor);
      editor.focus();
    });
    edit.setAttribute('aria-label', number ? t('只改这条 · ' + name, 'Edit only ' + name) : edit.textContent!);
    actions.append(pick, edit);
    row.append(content, actions);
    box.append(row);
  });
  if (choice && !list.includes(choice)) {
    const custom = document.createElement('p');
    custom.textContent = t('✓ 采用修改稿 · ', '✓ Using edit · ') + choice;
    box.append(custom);
  }
  return box;
}
