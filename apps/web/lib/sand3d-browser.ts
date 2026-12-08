import { sand3DSource, Sand3DUnavailable } from "@repo/contracts/sand3d-source";

async function readPublicText(url: URL, limit: number) {
  const response = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok || !response.body) throw new Sand3DUnavailable();
  const reader = response.body.getReader();
  const bytes = new Uint8Array(limit);
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.byteLength > bytes.byteLength) throw new Sand3DUnavailable();
      bytes.set(value, length);
      length += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const data = bytes.subarray(0, length);
  const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return { text, digest: Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("") };
}

export const { searchSand3D, loadSand3D } = sand3DSource(readPublicText);
