import { createHash } from "node:crypto";

const sha = /^[a-f0-9]{64}$/;
const slug = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const stableName = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const executionId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const scriptPath = /^scripts\/[a-z][a-z0-9_-]{0,79}\.(?:py|mjs)$/;
const maxInputBytes = 64 * 1024;
export const nativeMethodManifest = "references/native-methods.json";

export type SessionMethodRequest = {
  executionId: string; stableName: string; versionId: string; methodId: string;
  packageSha256: string; scriptSha256: string; inputBase64: string; admissionProof: string;
};
export type SessionMethodIdentity = Omit<SessionMethodRequest, "inputBase64" | "admissionProof"> & { inputSha256: string };
export type SessionMethodAuthorizer = (
  scope: SessionMethodIdentity & { sessionId: string; owner: string; admissionProof: string },
) => Promise<boolean>;

const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
function matches(value: unknown, pattern: RegExp, limit: number): value is string {
  return typeof value === "string" && value.length <= limit && pattern.exec(value)?.[0] === value;
}

export function decodeSessionMethod(value: unknown): { identity: SessionMethodIdentity; stdin: Buffer; admissionProof: string } {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 8) throw new Error("INVALID_SESSION_METHOD");
  const req = value as Partial<SessionMethodRequest>;
  if (!matches(req.executionId, executionId, 36) || !matches(req.stableName, stableName, 160)
    || !matches(req.methodId, slug, 64) || !matches(req.packageSha256, sha, 64)
    || !matches(req.scriptSha256, sha, 64) || !matches(req.versionId, /^[^\x00-\x20\x7f]+$/, 256)
    || !matches(req.admissionProof, /^[A-Za-z0-9._~-]+$/, 4096)
    || typeof req.inputBase64 !== "string" || req.inputBase64.length > 4 * Math.ceil(maxInputBytes / 3)) {
    throw new Error("INVALID_SESSION_METHOD");
  }
  const stdin = Buffer.from(req.inputBase64, "base64");
  if (stdin.length > maxInputBytes || stdin.toString("base64") !== req.inputBase64) throw new Error("INVALID_SESSION_METHOD");
  try {
    const input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(stdin));
    if (!input || Array.isArray(input) || typeof input !== "object") throw new Error();
  } catch {
    throw new Error("INVALID_SESSION_METHOD");
  }
  return {
    identity: {
      executionId: req.executionId, stableName: req.stableName, versionId: req.versionId,
      methodId: req.methodId, packageSha256: req.packageSha256, scriptSha256: req.scriptSha256,
      inputSha256: digest(stdin),
    },
    stdin, admissionProof: req.admissionProof,
  };
}

export function resolveNativeMethod(manifest: Buffer, identity: SessionMethodIdentity): string {
  try {
    if (manifest.length > 32 * 1024) throw new Error();
    const config = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(manifest));
    if (config?.version !== 1 || Object.keys(config).length !== 2 || !Array.isArray(config.methods)
      || config.methods.length > 32) throw new Error();
    const matching = config.methods.filter((entry: { methodId?: string } | null) => entry?.methodId === identity.methodId);
    const [entry] = matching;
    if (matching.length !== 1 || Object.keys(entry).length !== 3
      || !matches(entry.scriptPath, scriptPath, 96) || entry.scriptSha256 !== identity.scriptSha256) throw new Error();
    return `/skills/${identity.stableName}/${entry.scriptPath}`;
  } catch {
    throw new Error("INVALID_SESSION_METHOD");
  }
}

export function exactNativeMethodBytes(script: Buffer, expected: string): boolean {
  return script.length > 0 && digest(script) === expected;
}

/** Same UTF-8/code-point ordered path/digest pairs as the native package binding. */
export function mountedNativePackageDigests(files: readonly { path: string; bytes: Buffer }[]): Map<string, string> {
  const packages = new Map<string, [string, string][]>();
  for (const { path, bytes } of files) {
    const [name, ...rest] = path.slice("/skills/".length).split("/");
    if (!name || !rest.length) continue;
    const relative = rest.join("/");
    if (/[\uD800-\uDFFF]/u.test(relative)) throw new Error("INVALID_SESSION_METHOD");
    const items = packages.get(name) ?? [];
    items.push([relative, digest(bytes)]);
    packages.set(name, items);
  }
  return new Map([...packages].map(([name, items]) => {
    items.sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
    return [name, digest(Buffer.from(JSON.stringify(items)))];
  }));
}

export function nativeMethodArguments(path: string): string[] {
  const parts = /^\/skills\/([^/]+)\/(.+)$/.exec(path);
  if (parts?.[0] !== path || !matches(parts[1], stableName, 160) || !matches(parts[2], scriptPath, 96)) {
    throw new Error("INVALID_SESSION_METHOD");
  }
  if (path.endsWith(".py")) return ["/usr/bin/python3", "-I", "-B", path];
  return ["/usr/local/bin/node", "--permission", `--allow-fs-read=/skills/${parts[1]!}`, path];
}

export function decodeCachedSessionMethod(value: unknown): { identity: SessionMethodIdentity; admissionProof: string } {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 8) throw new Error("INVALID_SESSION_METHOD");
  const req = value as Partial<SessionMethodIdentity & { admissionProof: string }>;
  if (!matches(req.executionId, executionId, 36) || !matches(req.stableName, stableName, 160)
    || !matches(req.methodId, slug, 64) || !matches(req.packageSha256, sha, 64)
    || !matches(req.scriptSha256, sha, 64) || !matches(req.inputSha256, sha, 64)
    || !matches(req.versionId, /^[^\x00-\x20\x7f]+$/, 256)
    || !matches(req.admissionProof, /^[A-Za-z0-9._~-]+$/, 4096)) throw new Error("INVALID_SESSION_METHOD");
  return { identity: {
    executionId: req.executionId, stableName: req.stableName, versionId: req.versionId, methodId: req.methodId,
    packageSha256: req.packageSha256, scriptSha256: req.scriptSha256, inputSha256: req.inputSha256,
  }, admissionProof: req.admissionProof };
}
