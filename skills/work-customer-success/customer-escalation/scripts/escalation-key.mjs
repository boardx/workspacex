import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function escalationKey(orgId, scope, reason, kind) {
  const seed = [orgId, [...scope].sort().join(","), reason, kind].join("|");
  return "esc-" + createHash("sha256").update(seed).digest("hex").slice(0, 16);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { orgId, scope, reason, kind } = JSON.parse(readFileSync(0, "utf8"));
  const isKeyPart = (value) => typeof value === "string" && value.length > 0 && !/[|,]/u.test(value);
  if (!isKeyPart(orgId) || !Array.isArray(scope) || !scope.length || !scope.every(isKeyPart)
      || !isKeyPart(reason) || !["functional", "hierarchical"].includes(kind)) {
    throw new TypeError("Expected a verified organization, non-empty scope, reason and escalation kind.");
  }
  process.stdout.write(JSON.stringify({ escalationKey: escalationKey(orgId, scope, reason, kind) }) + "\n");
}
