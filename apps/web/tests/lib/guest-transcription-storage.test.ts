import { afterEach, expect, it, vi } from "vitest";
import {
  createGuestProject,
  createGuestTranscription,
  deleteGuestTranscription,
  GUEST_TRANSCRIPTIONS_STORAGE_KEY,
  readGuestTranscription,
  stopGuestTranscription,
  updateGuestTranscriptionContent,
  updateGuestTranscriptionMetadata,
} from "@/lib/guest-workspace-store";

function memoryStore() {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => { data.delete(key); },
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { data.set(key, value); }),
  } satisfies Storage;
}

afterEach(() => { vi.unstubAllGlobals(); });

it("reports unavailable storage for local transcription changes", () => {
  vi.stubGlobal("window", { get localStorage() { throw new DOMException("blocked", "SecurityError"); } });
  expect(() => createGuestTranscription({ name: "Note" })).toThrow();
  expect(() => updateGuestTranscriptionContent("id", "Draft")).toThrow();
  expect(() => deleteGuestTranscription("id")).toThrow();
});

it("reports each failed write and allows a retry without losing the saved transcript", () => {
  const storage = memoryStore();
  const { sessionId } = createGuestTranscription({ name: "Note" }, storage);
  const saved = updateGuestTranscriptionContent(sessionId, "Original", storage);
  const quota = new DOMException("storage full", "QuotaExceededError");
  for (const mutate of [
    () => createGuestTranscription({ name: "New" }, storage),
    () => updateGuestTranscriptionContent(sessionId, "Edited", storage),
    () => updateGuestTranscriptionMetadata(sessionId, { name: "Renamed", tags: ["a"] }, storage),
    () => stopGuestTranscription(sessionId, storage),
    () => deleteGuestTranscription(sessionId, storage),
  ]) {
    storage.setItem.mockImplementationOnce(() => { throw quota; });
    expect(mutate).toThrow(quota);
    expect(readGuestTranscription(sessionId, storage)).toEqual(saved);
  }
  updateGuestTranscriptionContent(sessionId, "Edited", storage);
  expect(readGuestTranscription(sessionId, storage)?.content).toBe("Edited");
});

it("does not overwrite unreadable history with a new note", () => {
  const storage = memoryStore();
  storage.getItem.mockImplementationOnce(() => { throw new Error("blocked"); });
  expect(() => createGuestTranscription({ name: "New" }, storage)).toThrow();
  expect(storage.setItem).not.toHaveBeenCalled();
  storage.setItem(GUEST_TRANSCRIPTIONS_STORAGE_KEY, "{");
  expect(() => createGuestTranscription({ name: "New" }, storage)).toThrow();
  expect(storage.getItem(GUEST_TRANSCRIPTIONS_STORAGE_KEY)).toBe("{");
});

it("preserves best-effort writes in other guest modules", () => {
  const storage = memoryStore();
  storage.setItem.mockImplementationOnce(() => { throw new Error("blocked"); });
  expect(createGuestProject({ name: "Project" }, storage).name).toBe("Project");
});
