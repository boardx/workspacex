import { readFileSync } from "node:fs";
import { scoreTier } from "./tier.mjs";

try {
  const { share, pricingChange, breaking, regulated, changes } = JSON.parse(readFileSync(0, "utf8"));
  if (!Number.isFinite(share) || share < 0 || share > 100
    || typeof pricingChange !== "boolean" || typeof breaking !== "boolean"
    || !Array.isArray(regulated) || !regulated.every(value => typeof value === "string")
    || !Array.isArray(changes) || changes.length === 0
    || !changes.every(change => change !== null && typeof change === "object" && !Array.isArray(change))) {
    throw new Error("Invalid tier input");
  }
  process.stdout.write(JSON.stringify(scoreTier({ share, pricingChange, breaking, regulated, changes })) + "\n");
} catch {
  process.stderr.write("S073 could not score the supplied launch evidence.\n");
  process.exitCode = 1;
}
