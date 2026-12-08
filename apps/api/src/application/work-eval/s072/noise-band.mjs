import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export const noiseBandScriptVersion = "1.0.1";

export function noiseBand(values, k) {
  if (values.length < 6 || !values.every(Number.isFinite)) return undefined;
  const center = median(values);
  const mad = median(values.map(value => Math.abs(value - center)));
  const radius = k * mad * 1.4826;
  return { low: center - radius, high: center + radius, periods: values.length, k };
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value).sort().map(key => [key, canonicalize(value[key])]),
  );
}

export function canonicalDigest(value) {
  return createHash("sha256").update(JSON.stringify(canonicalize(value))).digest("hex");
}

if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  const [mode, inputPath] = process.argv.slice(2);
  try {
    if (!inputPath || !["band", "digest"].includes(mode)) {
      throw new Error("Expected band or digest and a JSON input file.");
    }
    const input = JSON.parse(readFileSync(inputPath, "utf8"));
    if (mode === "band") {
      if (!Array.isArray(input?.values) || !input.values.every(Number.isFinite)
        || !Number.isFinite(input?.k) || input.k <= 0) {
        throw new Error("Band input requires finite values and a positive k.");
      }
      const band = noiseBand(input.values, input.k) ?? null;
      process.stdout.write(JSON.stringify({ scriptVersion: noiseBandScriptVersion, band }) + "\n");
    } else {
      process.stdout.write(JSON.stringify({ sha256: canonicalDigest(input) }) + "\n");
    }
  } catch (error) {
    process.stderr.write(`S072 compute failed: ${error instanceof SyntaxError ? "Invalid JSON." : error.message}\n`);
    process.exitCode = 1;
  }
}
