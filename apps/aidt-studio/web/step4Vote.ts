import { t } from './i18n';
import type { TopIdeaCard } from './types';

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
