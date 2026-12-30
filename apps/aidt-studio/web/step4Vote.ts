import { t } from './i18n';
import { showConfirmDialog } from './ui';
import type { StepState, TopIdeaCard } from './types';

export function voteNoteKey(workshopId: string, rank: number) {
  return `s4-idea-${workshopId}-${rank}`;
}

export function editedVoteRank(workshopId: string, cards: TopIdeaCard[], drafts: Record<string, string>) {
  return cards.find(card => {
    const draft = drafts[voteNoteKey(workshopId, card.rank)];
    return draft !== undefined && draft.trim() !== (card.rawInput || card.title || '').trim();
  })?.rank;
}

// A single, visible focus target for each photo, including after a replacement.
export function bindVotePhoto(zone: HTMLElement, input: HTMLInputElement, label: string, disabled: boolean) {
  input.tabIndex = -1;
  input.disabled = disabled;
  input.setAttribute('aria-label', label);
  zone.setAttribute('role', 'button');
  zone.setAttribute('aria-label', label);
  zone.setAttribute('aria-disabled', String(disabled));
  if (disabled) return;
  zone.tabIndex = 0;
  zone.addEventListener('click', event => {
    if (event.target !== input) input.click();
  });
  zone.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (!event.repeat) input.click();
  });
}

// Web voting needs three distinct notes. Local workshops can also use a photo or transcript.
export function bindRequiredVoteNotes(grid: HTMLElement, inputs: HTMLInputElement[]) {
  const status = document.createElement('p');
  status.id = 'vote-note-status';
  status.setAttribute('role', 'status');
  grid.before(status);
  let submitted = false;

  function validate() {
    const seen = new Map<string, number>();
    let problem = '';
    let first: HTMLInputElement | undefined;
    for (const [i, input] of inputs.entries()) {
      const text = input.value.trim();
      const other = seen.get(text);
      const rank = i + 1;
      const invalid = !text || !!other;
      if (invalid && !first) {
        first = input;
        problem = other
          ? t(`第 ${rank} 名与第 ${other} 名重复，请换一个点子。`, `Idea #${rank} repeats #${other}. Enter a different idea.`)
          : t(`请填写第 ${rank} 名的点子。`, `Enter idea #${rank}.`);
      }
      if (!invalid) seen.set(text, rank);
      input.setAttribute('aria-invalid', String(submitted && invalid));
      input.style.borderColor = submitted && invalid ? 'var(--warn)' : '';
    }
    status.textContent = t(`已填写 ${seen.size}/3 条不同的点子`, `${seen.size}/3 distinct ideas entered`);
    if (submitted && problem) status.textContent += ' · ' + problem;
    status.style.color = submitted && problem ? 'var(--warn)' : seen.size === 3 ? 'var(--ok)' : 'var(--muted)';
    return first;
  }

  for (const input of inputs) {
    input.required = true;
    input.setAttribute('aria-describedby', status.id);
    input.addEventListener('input', validate);
  }
  validate();
  return () => {
    submitted = true;
    const invalid = validate();
    invalid?.focus();
    return !invalid;
  };
}

// Scope the edit decision to the current snapshot so a later workshop cannot inherit it.
export const voteUi = {
  selecting: '',
  generating: undefined as StepState | undefined,
  reopened: undefined as StepState | undefined,
  locked(step: StepState) {
    return Boolean(step.confirmed && this.reopened !== step);
  },
  revision(step: StepState) {
    return step.confirmed && this.reopened === step ? { reopen: true } : {};
  },
  hint(step: StepState) {
    if (this.locked(step)) return t('已选定创意，可进入第 05 步。', 'Idea selected. Continue to Step 05.');
    return step.ideas.requiresVoteNotes
      ? t('按投票排名填写三条点子。照片仅作记录。', 'Enter three ideas in vote order. Photos are optional.')
      : t('请在排名栏填写三条点子或上传照片。', 'Enter three ranked ideas or upload a photo.');
  },
  pending(id: string, rank: number) {
    return this.selecting && this.selecting === id ? t(`正在选定第 ${rank} 名…`, `Selecting #${rank}…`) : '';
  },
  focus(app: HTMLElement) {
    const target = app.querySelector<HTMLElement>('.top3-raw-input:not(:disabled), .s4-proto-card.is-selected button');
    target?.focus();
    target?.scrollIntoView?.({ block: 'center' });
  },
  bind(box: HTMLElement, step: StepState, busy: boolean, current: () => boolean, render: () => void) {
    const status = box.querySelector('p')!;
    status.setAttribute('role', 'status');
    if (this.generating === step) {
      status.textContent = t('正在整理 3 张点子卡片…', 'Creating three idea cards…');
    } else if (this.locked(step)) {
      status.textContent = this.hint(step);
      const reopen = document.createElement('button');
      reopen.type = 'button';
      reopen.className = 'ghost';
      reopen.dataset.reopenVote = '';
      reopen.textContent = t('重新打开创意', 'Reopen ideas');
      reopen.disabled = busy;
      reopen.onclick = async () => {
        const confirmed = await showConfirmDialog(reopen.textContent!,
          t('重新生成会替换当前三个候选。更换选定的创意后，请重新核对原型、测试与报告。', 'Regenerating replaces all three candidates. After changing the selection, review your prototype, test and report.'),
          t('继续修改', 'Continue editing'));
        if (!confirmed || !current() || !box.isConnected) return;
        this.reopened = step;
        render();
      };
      status.append(' ', reopen);
    } else if (step.confirmed && step.ideas.requiresVoteNotes) {
      status.textContent = t('可直接改选，或修改点子后重新生成。重新生成后可以更换照片。', 'Pick another card or edit and regenerate the notes. You can change photos after regenerating.');
    } else if (step.top3Cards?.length === 3 && step.top3Cards.every(c => c.title)) {
      status.textContent = t('3 张点子卡片已就绪，选定一张进入原型制作。', 'Three idea cards are ready. Pick one to prototype.');
    }
  },
};
