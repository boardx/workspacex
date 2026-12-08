import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Transfer = "downloading" | "paused" | "failed";

interface ModelSettings {
  selected: string | null;
  transfers: Record<string, Transfer>;
}

export function isLocalModelReference(value: unknown): value is string {
  return typeof value === "string"
    && value.length <= 160
    && /^[a-z0-9][a-z0-9_.-]*(?:\/[a-z0-9][a-z0-9_.-]*)*(?::[a-z0-9][a-z0-9_.-]*)?$/i.test(value)
    && !value.includes("..")
    && !/[:-]cloud$/i.test(value);
}

export function readModelSettings(dataDir: string): ModelSettings {
  const transfers: ModelSettings["transfers"] = Object.create(null);
  try {
    const raw = JSON.parse(readFileSync(join(dataDir, "model-settings.json"), "utf8")) as Partial<ModelSettings>;
    for (const [ref, state] of Object.entries(raw.transfers ?? {})) {
      if (!isLocalModelReference(ref)) continue;
      if (state === "downloading" || state === "paused") transfers[ref] = "paused";
      if (state === "failed") transfers[ref] = state;
    }
    return { selected: isLocalModelReference(raw.selected) ? raw.selected : null, transfers };
  } catch {
    return { selected: null, transfers };
  }
}

export function saveModelSettings(dataDir: string, settings: ModelSettings): void {
  const filename = join(dataDir, "model-settings.json");
  writeFileSync(filename + ".part", JSON.stringify(settings), { mode: 0o600 });
  renameSync(filename + ".part", filename);
}
