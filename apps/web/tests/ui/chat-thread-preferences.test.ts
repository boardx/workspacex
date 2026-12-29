// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { threadAudienceKey, useFiledThreads } from "@/components/chat/thread-preferences";

it.each([
  ["private", "privateScope"],
  ["member-private", "memberScope"],
  ["group-shared", "groupScope"],
  ["team-visible", "teamScope"],
  ["plenary", "allScope"],
  ["unknown", "scopePending"],
])("reports the actual audience for %s without carrying it across threads", (visibilityScope, expected) => {
  const thread = { id: "A", visibilityScope };
  expect(threadAudienceKey("A", thread)).toBe("chatEntry." + expected);
  expect(threadAudienceKey("B", thread)).toBe("chatEntry.scopePending");
  expect(threadAudienceKey("A", null)).toBe("chatEntry.scopePending");
});

it("shows ordinary history when another tab restores the final archived thread", () => {
  const key = "wsx:chat:filed:cross-tab";
  localStorage.setItem(key, JSON.stringify(["A"]));
  const { result, unmount } = renderHook(() => useFiledThreads("cross-tab"));
  try {
    act(() => result.current.setShow(true));
    expect(result.current.accept({ id: "B" })).toBe(false);
    act(() => {
      localStorage.removeItem(key);
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });
    expect(result.current.show).toBe(false);
    expect(result.current.accept({ id: "B" })).toBe(true);
  } finally {
    unmount();
    localStorage.removeItem(key);
  }
});
