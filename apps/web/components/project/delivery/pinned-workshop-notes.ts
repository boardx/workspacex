/** Recognize explicitly authored workshop sections. Leave report prose in the source view. */
export function pinnedWorkshopNotes(source: string, headings: readonly string[]): Map<string, string[]> | null {
  const canvasBlock = /^```canvas[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/m.exec(source);
  const text = canvasBlock?.[1] ?? source;
  const sections = new Map<string, string[]>();
  let current: string[] | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^##\s+(.+)$/.exec(line)?.[1];
    if (heading) {
      if (headings.includes(heading)) {
        if (sections.has(heading)) return null;
        current = [];
        sections.set(heading, current);
      } else {
        current = undefined;
      }
    } else if (line && current) {
      const note = /^(?:[-*]|\d+[.)])\s+(.+)$/.exec(line)?.[1];
      if (!note) return null;
      const statements = note.split(/\s*｜\s*|[；;]\s*|(?<=[。！？])(?![。！？])\s*|(?<=[.!?])\s+/u)
        .map(statement => statement.trim())
        .filter(Boolean);
      if (!statements.length || current.length + statements.length > 6 ||
        statements.some(statement => Array.from(statement).length > 48)) return null;
      current.push(...statements);
    }
  }
  return [...sections.values()].some(notes => notes.length > 0) ? sections : null;
}
