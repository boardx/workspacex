import type { Chapter, Paper } from "./types";

export function matchesChapter(chapter: Chapter, term: string) {
  const query = term.trim().toLowerCase();
  return (
    !query ||
    [
      chapter.label,
      chapter.title,
      ...chapter.blocks.flatMap((b) => {
        if (b.kind === "table") return [b.title, b.source, ...b.headers, ...b.rows.flat()];
        if (b.kind === "graphic") return [b.title, b.source, b.alt];
        return [b.text];
      }),
    ].some((text) => text.toLowerCase().includes(query))
  );
}

// User-entered prose and table labels must remain text, including in HTML-enabled readers.
function plain(value: string) {
  return value
    .trim()
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/([\\`*_{}[\]()#+.!|~$-])/g, "\\$1")
    .replace(/[\r\n]+/g, " ");
}
const row = (cells: string[]) => "| " + cells.map(plain).join(" | ") + " |";
export function manuscript(paper: Paper) {
  const lines = [
    "# " + plain(paper.title),
    [paper.subtitle, paper.audience, paper.scope, paper.date].map(plain).join(" · "),
    plain(paper.summary),
  ];
  paper.chapters.forEach((chapter, i) => {
    lines.push("## " + (i + 1) + " · " + plain(chapter.label) + " — " + plain(chapter.title));
    for (const block of chapter.blocks) {
      if (block.kind === "table") {
        lines.push(
          "### " + plain(block.title),
          [
            row(block.headers),
            "|" + block.headers.map(() => "---").join("|") + "|",
            ...block.rows.map(row),
          ].join("\n"),
        );
      } else if (block.kind === "graphic") {
        if (block.title) lines.push("### " + plain(block.title));
        lines.push(plain(block.alt));
      } else {
        lines.push((block.kind === "callout" ? "> " : "") + plain(block.text));
        continue;
      }
      if (block.source) lines.push(plain(block.source));
    }
  });
  return lines.join("\n\n") + "\n";
}
