import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import semver from "semver";

export type EvalSuiteSelection =
  | { state: "ok"; directory: string }
  | { state: "missing" }
  | { state: "invalid"; issues: string[] };

/** Shared suites apply to their declared range. Exact suites may cover disjoint versions. */
export function selectEvalSuite(root: string, kind: string, version?: string): EvalSuiteSelection {
  const shared = existsSync(join(root, "suite.json"));
  if (kind !== "skill") return shared ? { state: "ok", directory: root } : { state: "missing" };

  const exactVersion = version && /^[0-9][0-9A-Za-z.+-]*$/.test(version) && semver.valid(version) ? version : null;
  const exact = exactVersion ? join(root, "versions", exactVersion) : null;
  const hasExact = exact !== null && existsSync(exact);
  if (!shared && !hasExact) return { state: "missing" };
  if (!exactVersion) return { state: "invalid", issues: ["Skill semantic version is unavailable or invalid"] };

  try {
    const readRange = (directory: string): string => {
      const range = JSON.parse(readFileSync(join(directory, "suite.json"), "utf8")).targetVersionRange;
      if (typeof range !== "string" || !range.trim() || !semver.validRange(range)) {
        throw new Error("suite targetVersionRange is invalid");
      }
      return range;
    };
    const sharedApplies = shared && semver.satisfies(exactVersion, readRange(root));
    if (hasExact) {
      if (readRange(exact) !== `=${exactVersion}`) {
        return { state: "invalid", issues: ["Version directory suite must target its exact version"] };
      }
      if (sharedApplies) {
        return { state: "invalid", issues: ["Shared and exact suites overlap for this version"] };
      }
      return { state: "ok", directory: exact };
    }
    if (sharedApplies) return { state: "ok", directory: root };
    return { state: "invalid", issues: [`No evaluation suite targets Skill version ${exactVersion}`] };
  } catch {
    return { state: "invalid", issues: ["Cannot read a valid suite targetVersionRange"] };
  }
}
