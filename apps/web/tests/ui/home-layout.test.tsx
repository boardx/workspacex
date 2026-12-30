import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaults } from "@/components/home/spatial/mission";
import { LiveSpaces, Spaces } from "@/components/home/spatial/Spaces";
import { useLiveLayout } from "@/components/home/spatial/use-live-layout";
import { useCollaboration } from "@/components/home/spatial/use-collaboration";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

const coastal = { ...defaults.team, preset: 2, lowPower: true, signals: false, showGame: false };

describe("current user's home views", () => {
  it("restores each mode independently by organization and user, including delimiter-like ids", () => {
    const useAccount = ({ org, user }: { org: string; user: string }) => useLiveLayout(org, user);
    const initialProps = { org: "one:two", user: "three" };
    const hook = renderHook(useAccount, { initialProps });
    act(() => hook.result.current.apply("team", coastal));
    act(() => hook.result.current.apply("personal", { ...defaults.personal, preset: 0 }));
    act(() => hook.result.current.switchMode("team"));
    for (const account of [
      { org: "one", user: "two:three" },
      { org: "one", user: "three" },
      { org: "one:two", user: "four" },
    ]) {
      hook.rerender(account);
      expect(hook.result.current.layouts).toEqual(defaults);
      expect(hook.result.current.mode).toBe("team");
    }
    hook.rerender(initialProps);
    expect(hook.result.current.config).toEqual(coastal);
    act(() => hook.result.current.switchMode("personal"));
    hook.unmount();
    const restored = renderHook(useAccount, { initialProps });
    expect(restored.result.current.mode).toBe("personal");
    expect(restored.result.current.config).toEqual({ ...defaults.personal, preset: 0 });
    expect(restored.result.current.layouts.team).toEqual(coastal);
  });

  it("rejects corrupt, incomplete and unexpected records without losing the other view", () => {
    const useAccount = () => useLiveLayout("org", "member");
    const hook = renderHook(useAccount);
    act(() => hook.result.current.apply("personal", coastal));
    act(() => hook.result.current.apply("team", coastal));
    hook.unmount();
    const teamKey = Object.keys(localStorage).find((k) => k.endsWith(":team"))!;
    expect(teamKey).toBeDefined();
    for (const bad of [
      "{",
      "null",
      JSON.stringify({ preset: 1 }),
      JSON.stringify({ ...coastal, preset: 1.25 }),
      JSON.stringify({ ...coastal, preset: 3 }),
      JSON.stringify({ ...coastal, lowPower: 1 }),
      JSON.stringify({ ...coastal, extra: true }),
    ]) {
      localStorage.setItem(teamKey, bad);
      const next = renderHook(useAccount);
      expect(next.result.current.layouts.team).toEqual(defaults.team);
      expect(next.result.current.layouts.personal).toEqual(coastal);
      next.unmount();
    }
  });

  it("keeps settings in memory if reads or writes fail and avoids anonymous shared storage", () => {
    const first = renderHook((org) => useLiveLayout(org, ""), { initialProps: "org" });
    act(() => first.result.current.apply("team", coastal));
    expect(first.result.current.persistent).toBe(false);
    first.rerender("other-org");
    expect(first.result.current.layouts).toEqual(defaults);
    expect(localStorage.length).toBe(0);
    const fail = () => {
      throw new Error("storage unavailable");
    };
    const blocked = vi.spyOn(Storage.prototype, "getItem").mockImplementation(fail);
    const reader = renderHook(() => useLiveLayout("org", "member"));
    expect(reader.result.current.persistent).toBe(false);
    blocked.mockRestore();
    const writer = renderHook(() => useLiveLayout("org", "member"));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(fail);
    act(() => writer.result.current.apply("team", coastal));
    expect(writer.result.current.config).toEqual(coastal);
    expect(writer.result.current.persistent).toBe(false);
  });

  it("discards in-progress edits across identities and applies only the current local view", () => {
    const close = vi.fn();
    function Panel({ user, zh }: { user: string; zh: boolean }) {
      const layout = useLiveLayout("org", user);
      return <LiveSpaces layout={layout} zh={zh} close={close} />;
    }
    const panel = render(<Panel user="a" zh />);
    const click = (id: string) => fireEvent.click(screen.getByTestId(id));
    expect(screen.queryByText(/免打扰|共用的布局/)).toBeNull();
    click("blueprint-2");
    click("toggle-lowPower");
    panel.rerender(<Panel user="b" zh={false} />);
    expect(screen.getByTestId("blueprint-0")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("toggle-lowPower")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(/on this device/)).toBeVisible();
    click("preset-personal");
    click("blueprint-2");
    click("toggle-signals");
    click("save-space");
    expect(close).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("confirm-space")).toBeNull();
    const owner = renderHook(() => useLiveLayout("org", "b"));
    expect(owner.result.current.config).toEqual({ ...defaults.personal, preset: 2, signals: false });
    expect(owner.result.current.layouts.team).toEqual(defaults.team);
    expect(renderHook(() => useLiveLayout("org", "a")).result.current.layouts).toEqual(defaults);
  });

  it("keeps team confirmation in the example without persisting anything", () => {
    const session = renderHook(() => useCollaboration(0, 0, vi.fn(), vi.fn()));
    render(<Spaces session={session.result.current} />);
    fireEvent.click(screen.getByTestId("blueprint-2"));
    fireEvent.click(screen.getByTestId("save-space"));
    expect(session.result.current.config.preset).toBe(0);
    fireEvent.click(screen.getByTestId("confirm-space"));
    expect(session.result.current.config.preset).toBe(2);
    expect(localStorage.length).toBe(0);
  });
});
