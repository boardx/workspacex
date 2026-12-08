import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function frameId({ input, previousFrame }) {
  if (!input || typeof input.rawInput !== "string" || !input.rawInput.trim() || typeof input.locale !== "string") {
    throw new TypeError("The original request and locale are required.");
  }
  if (input.previousFrameId !== previousFrame?.frameId) {
    throw new TypeError("A revision requires the matching, authorized prior frame.");
  }

  const selected = input.chosenProblemIndex;
  let rawInput = input.rawInput;
  if (selected !== undefined) {
    const stripped = previousFrame?.strippedSolution;
    if (previousFrame?.status !== "needs-choice" || !Number.isInteger(selected) || selected < 0 ||
        !stripped?.impliedProblems?.[selected] || typeof stripped.original !== "string") {
      throw new TypeError("The chosen index must refer to a candidate in the prior unresolved frame.");
    }
    rawInput = stripped.original;
  }

  const identity = [rawInput, input.locale, input.market, previousFrame?.frameId, selected,
    input.constraints, input.synthesisRefs, input.metricContext];
  return `frame-${createHash("sha256").update(JSON.stringify(identity)).digest("hex").slice(0, 20)}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const payload = JSON.parse(readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify({ frameId: frameId(payload) }) + "\n");
}
