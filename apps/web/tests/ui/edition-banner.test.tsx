// Verification for the simplified single-line local-edition status bar.
import { render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EditionProvider } from "@/lib/edition";
import { EditionBanner } from "@/components/shell/edition-banner";

afterEach(() => vi.unstubAllGlobals());

it("renders nothing in the cloud edition", () => {
  vi.stubGlobal("workspaceXDesktop", { openLocalModels: vi.fn() });
  render(<EditionProvider edition="cloud"><EditionBanner /></EditionProvider>);
  expect(screen.queryByTestId("edition-banner")).toBeNull();
});

it("is always present in the local edition with only the 4 crisp status items and no duplicate controls", () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  render(<EditionProvider edition="local"><EditionBanner /></EditionProvider>);
  const banner = screen.getByTestId("edition-banner");
  expect(within(banner).getByTestId("edition-banner-label").textContent).toBe("本地版");
  expect(banner.className).not.toMatch(/\bhidden\b/);
  expect(within(banner).getByTestId("egress-ledger")).toBeTruthy();
  expect(within(banner).getByTestId("edition-switch-open").textContent).toContain("云端/网页版");

  // Duplicate controls removed from the slim top status bar.
  expect(screen.queryByTestId("edition-banner-toggle")).toBeNull();
  expect(screen.queryByTestId("edition-banner-language-toggle")).toBeNull();
  expect(screen.queryByRole("button", { name: /模型管理/ })).toBeNull();
  expect(screen.queryByTestId("topbar-version-badge")).toBeNull();

  const updateCalls = fetchMock.mock.calls.filter(([u]) =>
    String(u).includes("/_core/update-") || String(u).includes("latest.json"),
  );
  expect(updateCalls).toHaveLength(0);
});

it("never claims that requests do not leave the machine", () => {
  render(<EditionProvider edition="local"><EditionBanner /></EditionProvider>);
  const banner = screen.getByTestId("edition-banner").textContent ?? "";
  expect(banner).not.toContain("请求不出网");
});
