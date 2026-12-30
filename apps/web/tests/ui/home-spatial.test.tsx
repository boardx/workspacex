import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { matches, draftUrl } from "@/components/home/spatial/home-model";
import { SpatialHome } from "@/components/home/spatial/SpatialHome";
import Page from "@/app/home/page";

vi.mock("@/components/shell/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/shell/language-switcher", () => ({ LanguageSwitcher: () => null }));
vi.mock("@/components/home/home-screen", () => ({ HomeScreen: () => <div data-testid="original-home" /> }));
vi.mock("@/components/home/spatial/render", () => ({
  renderCampus: () => {
    throw Error("no WebGL");
  },
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw Error("404");
  },
}));
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});
describe("spatial home preview", () => {
  it("retains the configured home unless the preview is explicitly requested", () => {
    render(<Page searchParams={{}} />);
    expect(screen.getByTestId("original-home")).toBeVisible();
    expect(screen.queryByTestId("spatial-home")).toBeNull();
  });
  it("respects the production preview gate", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("WORKSPACEX_ALLOW_PREVIEW", undefined);
    expect(() => Page({ searchParams: { experience: "spatial" } })).toThrow("404");
  });
  it("searches members and content, with scoped results before ranking", () => {
    expect(matches(" 苏晴 ", -1, [])).toEqual([0]);
    expect(matches("", 0, [1, 2])).toEqual([2, 0]);
    expect(matches("路线图", 2, [])).toEqual([]);
    expect(matches("03:20", -1, [])).toEqual([2]);
  });
  it("prepares a scoped draft without sending or assigning any real project", () => {
    expect(draftUrl(" ", 0)).toBeNull();
    const url = new URL(draftUrl(" 比较 A&B ", 0)!, "http://localhost");
    expect(url.pathname).toBe("/chat");
    expect([...url.searchParams]).toEqual([["prefill", "在「AIDT 工作坊」中，比较 A&B"]]);
  });
  it("switches rooms without WebGL and syncs queue, materials, context and product destination", async () => {
    const go = vi.fn();
    render(<SpatialHome onRoute={go} />);
    const el = screen.getByTestId;
    fireEvent.click(await screen.findByTestId("room-list-1"));
    expect(el("tasks").querySelector("b")).toHaveTextContent("1");
    expect(el("task-1")).toBeVisible();
    expect(el("context")).toHaveTextContent("AI 转型项目");
    expect(screen.queryByTestId("recent-0")).toBeNull();
    expect(el("recent-1")).toBeVisible();
    fireEvent.click(el("open-room"));
    expect(go).toHaveBeenCalledWith("/consulting", "AI 转型咨询工作台");
    fireEvent.click(el("clear-room"));
    expect(el("tasks").querySelector("b")).toHaveTextContent("3");
    expect(el("recent-0")).toBeVisible();
  });
});
