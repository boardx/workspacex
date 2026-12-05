import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const priorities = ["commercial", "support", "relationship", "value", "engagement"];
const validColors = new Set(["green", "amber", "red", "not-visible"]);

export function composeHealth({ dimensions, lifecycleStage }) {
  if (!dimensions || priorities.some(key => !validColors.has(dimensions[key]?.color))) {
    throw new TypeError("All five health dimensions must have a valid color.");
  }
  const visible = priorities.filter(key => dimensions[key].color !== "not-visible");
  if (visible.some(key => !Array.isArray(dimensions[key].evidenceRefs) || dimensions[key].evidenceRefs.length === 0)) {
    throw new TypeError("Each visible health dimension requires a verified evidence reference.");
  }

  const visibleDimensions = visible.length;
  if (lifecycleStage === "churned-notice") {
    return { overall: "red", drivers: ["commercial"], visibleDimensions };
  }

  const red = visible.filter(key => dimensions[key].color === "red").slice(0, 2);
  if (red.length) {
    return { overall: "red", drivers: red, visibleDimensions, ...(visibleDimensions < 3 && { evidenceThin: true }) };
  }
  if (visibleDimensions < 3) {
    return { overall: "insufficient-evidence", drivers: [], visibleDimensions };
  }

  const amber = visible.filter(key => dimensions[key].color === "amber").slice(0, 2);
  return { overall: amber.length ? "amber" : "green", drivers: amber, visibleDimensions };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = JSON.parse(readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify(composeHealth(input)) + "\n");
}
