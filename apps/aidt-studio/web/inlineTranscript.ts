/** As in Chat, keep the user's line breaks. Only speech fragments become a single paragraph. */
export function appendSpeech(base: string, segment: string) {
  const speech = segment.trim().replace(/\s*[\r\n]+\s*/g, ' ');
  if (!speech) return base;
  return base + (base && !/\s$/.test(base) ? ' ' : '') + speech;
}

/**
 * A recognizer can revise its interim hypothesis on every frame. Only confirmed words and
 * keyboard edits belong to the draft. A field may be replaced while the interview continues.
 */
export class InlineTranscript {
  private provisional: [number, number][] = [];
  visible: string;

  constructor(public committed: string) {
    this.visible = committed;
  }

  edit(value: string) {
    const previous = this.visible;
    this.visible = value;
    if (!this.provisional.length) return this.committed = value;

    // Map the actual edit onto the provisional range. Searching for a matching phrase
    // would erase an earlier note if the same words were spoken twice.
    let from = 0;
    while (from < value.length && value[from] === previous[from]) from++;
    const delta = value.length - previous.length;
    let to = previous.length;
    while (to > from && to + delta > from && previous[to - 1] === value[to + delta - 1]) to--;
    const remaining: [number, number][] = [];
    for (const [start, end] of this.provisional) {
      if (start < from) remaining.push([start, Math.min(end, from)]);
      if (end > to) remaining.push([Math.max(start, to) + delta, end + delta]);
    }
    this.provisional = remaining;
    this.committed = remaining.reduceRight((text, [start, end]) => text.slice(0, start) + text.slice(end), value);
    return this.committed;
  }

  partial(text: string, field?: HTMLTextAreaElement | null) {
    this.visible = appendSpeech(this.committed, text);
    this.provisional = this.visible.length > this.committed.length ? [[this.committed.length, this.visible.length]] : [];
    this.render(field);
  }

  commit(text: string, field?: HTMLTextAreaElement | null) {
    this.committed = appendSpeech(this.committed, text);
    this.partial('', field);
    return this.committed;
  }

  private render(field?: HTMLTextAreaElement | null) {
    if (!field || field.value === this.visible) return;
    const { selectionStart, selectionEnd, selectionDirection } = field;
    const editing = document.activeElement === field && selectionStart < field.value.length;
    field.value = this.visible;
    if (editing) field.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
    else field.scrollTop = field.scrollHeight;
  }
}
