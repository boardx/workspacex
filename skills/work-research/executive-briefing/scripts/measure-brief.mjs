import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function bodyLength(text, unit) {
  if (unit === "cjk-chars") return (text.match(/\p{Script=Han}/gu) ?? []).length;
  if (unit === "words") return text.trim().split(/\s+/u).filter(Boolean).length;
  throw new TypeError("Unsupported briefing length unit.");
}

export function splitSentences(text) {
  return text.split(/(?<=[。！？!?])\s*|(?<=\.)\s+(?=[\p{Lu}\p{Script=Han}])|\n/gu)
    .map(sentence => sentence.trim()).filter(Boolean);
}

export function briefSections(draft) {
  const preliminary = draft.draftKind === "preliminary-draft";
  const lead = preliminary ? draft.provisionalLead.text : draft.bluf.text;
  return {
    [preliminary ? "provisionalLead" : "bluf"]: [lead],
    keyPoints: draft.keyPoints.map(point => point.text),
    conflicts: draft.conflicts.map(conflict => conflict.displayText),
    risks: draft.risks.map(risk => risk.text),
    unknowns: draft.unknowns.map(item => item.displayText),
    caveats: draft.caveats,
    notDecided: [draft.notDecided],
    ...(preliminary ? { draftNotice: [draft.draftNotice] } : {}),
  };
}

export function measureBrief(draft, unit) {
  const sections = briefSections(draft);
  const lead = (sections.bluf ?? sections.provisionalLead)[0];
  const countsBySection = Object.fromEntries(Object.entries(sections).map(([name, parts]) =>
    [name, parts.reduce((total, part) => total + splitSentences(part).length, 0)]));
  return {
    bodyLength: bodyLength(Object.values(sections).flat().join("\n"), unit),
    bodyUnit: unit,
    blufChars: Array.from(lead).length,
    countsBySection,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { draft, bodyUnit } = JSON.parse(readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify(measureBrief(draft, bodyUnit)) + "\n");
}
