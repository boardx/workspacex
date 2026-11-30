import { createHash } from "node:crypto";
import { canonicalSkillPackageManifest } from "@repo/contracts/skill-package-manifest";
import type { NativeSkillMethodCheck } from "@repo/contracts/run-control";
import type { PinnedSkillContent } from "./ports";

const digest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const manifestPath = "references/native-methods.json";
const methodId = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const scriptPath = /^scripts\/[a-z][a-z0-9_-]{0,79}\.(?:py|mjs)$/;
const sha256 = /^[a-f0-9]{64}$/;
type Package = NonNullable<PinnedSkillContent["package"]>;
type Declaration = { methodId: string; scriptPath: string; scriptSha256: string };

/** A run-bound lookup in the existing trusted grant store. No generic tool grant maps here. */
export function nativeSkillMethodGrantAddress(runId: string, method: NativeSkillMethodCheck): string {
  return "native-skill-method:" + digest(JSON.stringify([
    runId, method.stableName, method.versionId, method.methodId, method.packageSha256, method.scriptSha256,
  ]));
}

function verifiedBytes(file: Package["files"][number] | undefined): Buffer | undefined {
  if (!file) return undefined;
  const bytes = Buffer.from(file.contentBase64, "base64");
  return bytes.toString("base64") === file.contentBase64 && digest(bytes) === file.digest ? bytes : undefined;
}

function isDeclaration(entry: unknown): entry is Declaration {
  if (!entry || typeof entry !== "object" || Array.isArray(entry) || Object.keys(entry).length !== 3) return false;
  const value = entry as Partial<Declaration>;
  return typeof value.methodId === "string" && value.methodId.length <= 64 && methodId.test(value.methodId)
    && typeof value.scriptPath === "string" && scriptPath.test(value.scriptPath)
    && typeof value.scriptSha256 === "string" && sha256.test(value.scriptSha256);
}

/** Recheck the host run's pin and exact declared script independently of worker arguments. */
export function matchesNativeSkillMethod(skill: PinnedSkillContent, method: NativeSkillMethodCheck): boolean {
  const pack = skill.package;
  if (!pack || skill.stableName !== method.stableName || skill.versionId !== method.versionId
    || pack.versionId !== method.versionId) return false;
  try {
    if (digest(canonicalSkillPackageManifest(pack.files)) !== method.packageSha256) return false;
    const bytes = verifiedBytes(pack.files.find(file => file.path === manifestPath));
    if (!bytes || bytes.byteLength > 32 * 1024) return false;
    const declaration = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!declaration || Object.keys(declaration).length !== 2 || declaration.version !== 1
      || !Array.isArray(declaration.methods) || !declaration.methods.length || declaration.methods.length > 32
      || !declaration.methods.every(isDeclaration)) return false;
    const methods = declaration.methods as Declaration[];
    if (new Set(methods.map(entry => entry.methodId)).size !== methods.length) return false;
    const target = methods.find(entry => entry.methodId === method.methodId);
    if (!target || target.scriptSha256 !== method.scriptSha256) return false;
    const file = pack.files.find(entry => entry.path === target.scriptPath);
    return file?.digest === method.scriptSha256 && Boolean(verifiedBytes(file)?.length);
  } catch {
    return false;
  }
}
