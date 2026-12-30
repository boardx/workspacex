/** Open the existing task board at a card. An empty selection opens the board normally. */
export function taskFocusHref(id: string): string {
  return id.trim() ? `/tasks?task=${encodeURIComponent(id)}` : "/tasks";
}
