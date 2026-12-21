import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parse } from "../../.harness/scripts/vendor/yaml-2.9.0/parser.mjs";

const workflow = new URL("../workflows/desktop-tauri.yml", import.meta.url);

// merge_group has no paths filter. Reuse the PR paths, comparing the whole group
// against its base. An unavailable base or unsupported pattern means run both jobs.
export function needsNativeChecks(base, cwd = process.cwd()) {
  if (!/^[0-9a-f]{40}$/.test(base ?? "")) return true;
  const paths = parse(readFileSync(workflow, "utf8")).on.pull_request.paths;
  if (!paths?.length || !paths.every((p) => /^[\w./-]+(?:\/\*\*)?$/.test(p))) return true;
  const diff = spawnSync("git", ["diff", "--no-renames", "--quiet", base, "HEAD", "--", ...paths], {
    cwd,
    encoding: "utf8",
  });
  if (diff.status !== 0 && diff.status !== 1) {
    console.warn("Cannot verify the merge-group diff. Running native checks.", diff.stderr);
  }
  return diff.status !== 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`native=${needsNativeChecks(process.env.MERGE_BASE)}`);
}
