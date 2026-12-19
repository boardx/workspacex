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
// Hard breaks belong in prose only. Table cells and heading labels stay on one line.
function prose(value: string, quoted = false) {
  const lines = value.trim().split(/\r\n?|\n/).map(plain);
  return lines.map((line, i) => {
    const prefix = quoted ? (line ? "> " : ">") : "";
    // A line of equals signs would turn the previous line into a Setext heading.
    return prefix + line.replace(/^=+$/, "\\$&") + (line && lines[i + 1] ? "  " : "");
  }).join("\n");
}
const row = (cells: string[]) => "| " + cells.map(plain).join(" | ") + " |";
export function manuscript(paper: Paper) {
  const lines = [
    "# " + plain(paper.title),
    [paper.subtitle, paper.audience, paper.scope, paper.date].map(plain).join(" · "),
    prose(paper.summary),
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
        lines.push(prose(block.alt));
      } else {
        lines.push(prose(block.text, block.kind === "callout"));
        continue;
      }
      if (block.source) lines.push(prose(block.source));
    }
  });
  return lines.join("\n\n") + "\n";
}
