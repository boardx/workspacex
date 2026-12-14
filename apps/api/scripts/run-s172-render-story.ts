import { readFileSync } from "node:fs";
import { renderStoryLines, storyStrengths, type StoryLine } from "../src/application/work-eval/s172-story-render";

try {
  const { lines, format } = JSON.parse(readFileSync(0, "utf8")) as { lines: StoryLine[]; format: string };
  if (!["narrative-md", "slide-outline", "spoken-script"].includes(format) || !Array.isArray(lines)
    || lines.length === 0 || lines.some(line => !line || typeof line.text !== "string" || !line.text.trim()
      || typeof line.ref !== "string" || !line.ref.trim() || !storyStrengths.includes(line.strength))
    || /[\r\n\u2028\u2029]/u.test(lines[0]!.text) || lines[0]!.text.trim() !== lines[0]!.text) {
    throw new Error("Expected a main message and sourced story rows.");
  }
  process.stdout.write(JSON.stringify(renderStoryLines(lines, format)) + "\n");
} catch {
  process.stderr.write("S172 could not render valid story rows.\n");
  process.exitCode = 1;
}
