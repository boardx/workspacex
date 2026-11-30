import type { SessionMethodAuthorizer } from "./native-method.js";

/** Opt-in trusted verifier transport. The sandbox never receives the gateway signing key. */
export function createHttpNativeMethodAuthorizer(baseUrl: string): SessionMethodAuthorizer {
  const base = new URL(baseUrl);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if ((base.protocol !== "https:" && !(base.protocol === "http:" && local)) || base.username || base.password
    || base.search || base.hash || base.pathname !== "/") throw new Error("INVALID_NATIVE_METHOD_VERIFIER");
  const endpoint = new URL("/internal/native-sessions/method-proof/verify", base);

  return async ({ sessionId, executionId, admissionProof, stableName, versionId, methodId, packageSha256, scriptSha256, inputSha256 }) => {
    try {
      const response = await fetch(endpoint, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(2_500),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ proof: admissionProof, sessionId, executionId,
          method: { stableName, versionId, methodId, packageSha256, scriptSha256, inputSha256 } }),
      });
      if (response.status !== 200 || !response.body) return false;
      const reader = response.body.getReader();
      const bytes: Buffer[] = [];
      let total = 0;
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          total += chunk.value.byteLength;
          if (total > 256) {
            await reader.cancel();
            return false;
          }
          bytes.push(Buffer.from(chunk.value));
        }
      } finally { reader.releaseLock(); }
      const output = JSON.parse(Buffer.concat(bytes).toString("utf8"));
      return output !== null && typeof output === "object" && Object.keys(output).length === 1 && output.allowed === true;
    } catch {
      return false;
    }
  };
}
