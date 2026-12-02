import { expect, it, vi } from "vitest";
import { listMessages } from "@/lib/live-chat";
import { apiRequest } from "@/lib/api-client";
import { chatPrivacyEpoch } from "@/lib/chat/history-privacy";
import { readAllPersistedMessages } from "@/lib/copilotkit-v2-persisted-messages";

vi.mock("@/lib/api-client", async original => ({ ...await original<typeof import("@/lib/api-client")>(), apiRequest: vi.fn() }));

it("rejects an older network response returning after the authorized projection advanced", async () => {
  const thread = "privacy-late";
  let oldPage!: (page: unknown) => void;
  vi.mocked(apiRequest).mockImplementationOnce(() => new Promise(resolve => { oldPage = resolve; }));
  const stale = listMessages(thread, {}, "actor");
  vi.mocked(apiRequest).mockResolvedValueOnce({ privacyEpoch: 2, messages: [], nextCursor: null });
  await listMessages(thread, {}, "actor");
  oldPage({ privacyEpoch: 1, messages: [{ text: "must not be rendered" }], nextCursor: null });
  await expect(stale).rejects.toThrow("可见范围已更新");
  expect(chatPrivacyEpoch(thread, "actor")).toBe(2);
  expect(chatPrivacyEpoch(thread, "another-actor")).toBeUndefined();
});

it("never merges pages spanning a revocation", async () => {
  vi.mocked(apiRequest).mockResolvedValueOnce({ privacyEpoch: 0, messages: [{ id: "old", text: "早期引语", authorKind: "human" }], nextCursor: "2" })
    .mockResolvedValueOnce({ privacyEpoch: 1, messages: [], nextCursor: null });
  await expect(readAllPersistedMessages("privacy-pages", "actor")).rejects.toThrow("可见范围已更新");
});
