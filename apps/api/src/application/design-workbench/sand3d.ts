import { createHash } from "node:crypto";
import { designWorkbench as C } from "@repo/contracts";

const datasets = ["sand3d-objaverse", "sand3d-articraft"] as const;
type Dataset = typeof datasets[number];
const maxGeometryBytes = 1_500_000;
const datasetPath = (dataset: Dataset) => `Sandflow/${dataset}`;

type RecordValue = Record<string, unknown>;
function object(value: unknown): RecordValue {
  return value && typeof value === "object" ? value as RecordValue : {};
}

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

async function viewer(dataset: Dataset, mode: "search" | "rows", params: Record<string, string>) {
  const url = new URL(`https://datasets-server.huggingface.co/${mode}`);
  url.search = new URLSearchParams({ dataset: datasetPath(dataset), config: "default", split: "train", ...params }).toString();
  const { text } = await boundedText(url, 2_500_000);
  const rows = object(JSON.parse(text)).rows;
  if (!Array.isArray(rows)) throw new Sand3DUnavailable();
  return rows;
}

function describe(dataset: Dataset, input: unknown) {
  const hit = object(input);
  const row = object(hit.row);
  if (row.license_status !== "ok" || row.license !== "CC-BY-4.0") return;
  const { attribution, usda_path: path, usda_bytes: bytes, usda_sha256: sha } = row;
  if (typeof attribution !== "string" || typeof path !== "string" || typeof sha !== "string"
      || !/^[a-f0-9]{64}$/.test(sha) || typeof bytes !== "number" || bytes <= 0 || bytes > maxGeometryBytes
      || !/^usda\/[0-9]+\/[a-z0-9_-]+\.usda$/i.test(path)) return;
  const parsed = C.Sand3DResult.safeParse({
    dataset, row: hit.row_idx, assetId: row.asset_id, sourceLicense: row.source_license,
    title: (attribution.match(/^"([^"]+)"/)?.[1] ?? row.subject ?? row.asset_id)?.toString().slice(0, 160),
    attribution: attribution.slice(0, 500),
    datasetUrl: `https://huggingface.co/datasets/${datasetPath(dataset)}/viewer/default/train?row=${hit.row_idx}`,
  });
  if (parsed.success) return { public: parsed.data, path, sha };
}

export async function searchSand3D(query: string): Promise<C.Sand3DResult[]> {
  const results = await Promise.allSettled(datasets.map(async (dataset) => ({
    dataset, rows: await viewer(dataset, "search", { query, length: "18" }),
  })));
  if (results.every((result) => result.status === "rejected")) throw new Sand3DUnavailable();
  const words = query.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const score = (title: string) =>
    words.filter((word) => title.toLowerCase().split(/[^a-z0-9]+/).includes(word)).length;
  return results.flatMap((result) => result.status === "fulfilled"
    ? result.value.rows.flatMap((row) => {
      const item = describe(result.value.dataset, row);
      return item ? [item.public] : [];
    }) : [])
    .sort((a, b) => score(b.title) - score(a.title))
    .slice(0, 12);
}

export async function loadSand3D(locator: C.Sand3DLocator) {
  const [row] = await viewer(locator.dataset, "rows", { offset: String(locator.row), length: "1" });
  const item = describe(locator.dataset, row);
  if (!item || item.public.assetId !== locator.assetId || item.public.row !== locator.row) throw new Sand3DUnavailable();
  const url = new URL(`https://huggingface.co/datasets/${datasetPath(locator.dataset)}/resolve/main/${item.path}`);
  const data = await boundedText(url, maxGeometryBytes);
  if (data.digest !== item.sha || !data.text.startsWith("#usda 1.0")) throw new Sand3DUnavailable();
  return { usda: data.text };
}

export class Sand3DUnavailable extends Error {}
