const cardSelector = "[data-survey-question-id]";

export function revealQuestion(canvas: HTMLElement | null, id: string, focus = true) {
  if (!canvas) return;
  const target = Array.from(canvas.querySelectorAll<HTMLElement>(cardSelector))
    .find(card => card.dataset.surveyQuestionId === id);
  if (!target) return;
  if (getComputedStyle(canvas).overflowY === "auto") {
    // scrollIntoView also scrolls overflow:hidden ancestors, including the app shell.
    const rect = target.getBoundingClientRect();
    const offset = Math.max(0, (canvas.clientHeight - rect.height) / 2);
    canvas.scrollTop += rect.top - canvas.getBoundingClientRect().top - offset;
  } else {
    // On narrow screens the whole workspace scrolls, including the canvas.
    target.scrollIntoView?.({ block: "start" });
  }
  if (focus) target.focus({ preventScroll: true });
  return target;
}

/** Preserve an explicit selection until it leaves the viewport. A long question
 * may fill the whole viewport even when its heading has already scrolled away. */
export function visibleQuestion(canvas: HTMLElement) {
  const viewport = canvas.getBoundingClientRect();
  const active = canvas.querySelector<HTMLElement>(cardSelector + '[aria-current="true"]');
  const rect = active?.getBoundingClientRect();
  if (!viewport.height || (rect && rect.bottom > viewport.top && rect.top < viewport.bottom)) return;

  const cards = canvas.querySelectorAll<HTMLElement>(cardSelector);
  if (canvas.scrollTop <= 1) return cards[0]?.dataset.surveyQuestionId;
  if (canvas.scrollTop + canvas.clientHeight >= canvas.scrollHeight - 1) {
    return cards[cards.length - 1]?.dataset.surveyQuestionId;
  }
  const line = viewport.top + viewport.height / 3;
  // Cards are in document order. Avoid measuring the whole form on each scroll.
  let start = 0, end = cards.length - 1;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (cards[middle]!.getBoundingClientRect().bottom < line) start = middle + 1;
    else end = middle;
  }
  const card = cards[start];
  if (!card) return;
  const bounds = card.getBoundingClientRect();
  if (bounds.top < viewport.bottom && bounds.bottom > viewport.top) return card.dataset.surveyQuestionId;
}
