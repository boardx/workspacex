import { createHash } from "node:crypto";
import { sand3DSource, Sand3DUnavailable } from "@repo/contracts/sand3d-source";

async function boundedText(url: URL, limit: number): Promise<{ text: string; digest: string }> {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok || !response.body) throw new Sand3DUnavailable();
  const reader = response.body.getReader();
  const hash = createHash("sha256");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const pieces: string[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) throw new Sand3DUnavailable();
      hash.update(value);
      pieces.push(decoder.decode(value, { stream: true }));
    }
    pieces.push(decoder.decode());
    return { text: pieces.join(""), digest: hash.digest("hex") };
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export const { searchSand3D, loadSand3D } = sand3DSource(boundedText);
