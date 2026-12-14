import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow } from "electron";
import {
  createWorkspaceModeController,
  ONLINE_BAR_HEIGHT,
  ONLINE_MODE_ACTION_ORIGIN,
  ONLINE_SESSION_PARTITION,
} from "../src/workspace-mode-controller";
import { parseOnlineWorkspaceUrl } from "../src/workspace-model-navigation";

interface MockViewInstance {
  options: { webPreferences?: Record<string, unknown> };
  bounds: { x: number; y: number; width: number; height: number } | null;
  loadedUrls: string[];
  listeners: Map<string, ((...args: unknown[]) => void)[]>;
  webContents: {
    loadURL: ReturnType<typeof vi.fn>;
    setWindowOpenHandler: ReturnType<typeof vi.fn>;
    on: (event: string, listener: (...args: unknown[]) => void) => void;
    emit: (event: string, ...args: unknown[]) => void;
  };
  setBounds: ReturnType<typeof vi.fn>;
}

const mockElectron = vi.hoisted(() => ({
  views: [] as MockViewInstance[],
  nextLoadFailure: null as Error | null,
  openExternal: vi.fn(),
}));

vi.mock("electron", () => ({
  shell: { openExternal: mockElectron.openExternal },
  WebContentsView: class {
    options: { webPreferences?: Record<string, unknown> };
    bounds: { x: number; y: number; width: number; height: number } | null = null;
    loadedUrls: string[] = [];
    listeners = new Map<string, ((...args: unknown[]) => void)[]>();
    webContents: MockViewInstance["webContents"];
    setBounds = vi.fn((rect: { x: number; y: number; width: number; height: number }) => {
      this.bounds = rect;
    });

    constructor(options: { webPreferences?: Record<string, unknown> } = {}) {
      this.options = options;
      const listeners = this.listeners;
      const loadedUrls = this.loadedUrls;
      this.webContents = {
        loadURL: vi.fn(async (url: string) => {
          loadedUrls.push(url);
          if (!url.startsWith("data:") && mockElectron.nextLoadFailure) {
            const err = mockElectron.nextLoadFailure;
            mockElectron.nextLoadFailure = null;
            throw err;
          }
        }),
        setWindowOpenHandler: vi.fn(),
        on: (event: string, listener: (...args: unknown[]) => void) => {
          const list = listeners.get(event) ?? [];
          list.push(listener);
          listeners.set(event, list);
        },
        emit: (event: string, ...args: unknown[]) => {
          for (const listener of listeners.get(event) ?? []) {
            listener(...args);
          }
        },
      };
      mockElectron.views.push(this as unknown as MockViewInstance);
    }
  },
}));

function createMockWindow() {
  const attached: unknown[] = [];
  const resizeListeners = new Set<() => void>();
  const bounds = { x: 0, y: 0, width: 1280, height: 860 };
  const localLoadURL = vi.fn();

  const win = {
    isDestroyed: () => false,
    getContentBounds: () => ({ ...bounds }),
    setSizeForTest: (width: number, height: number) => {
      bounds.width = width;
      bounds.height = height;
      for (const listener of resizeListeners) listener();
    },
    on: (event: string, listener: () => void) => {
      if (event === "resize") resizeListeners.add(listener);
    },
    removeListener: (event: string, listener: () => void) => {
      if (event === "resize") resizeListeners.delete(listener);
    },
    contentView: {
      addChildView: vi.fn((view: unknown) => {
        if (!attached.includes(view)) attached.push(view);
      }),
      removeChildView: vi.fn((view: unknown) => {
        const idx = attached.indexOf(view);
        if (idx >= 0) attached.splice(idx, 1);
      }),
    },
    webContents: {
      loadURL: localLoadURL,
    },
  };

  return { win: win as unknown as BrowserWindow, attached, localLoadURL, setSizeForTest: win.setSizeForTest };
}

beforeEach(() => {
  mockElectron.views.length = 0;
  mockElectron.nextLoadFailure = null;
  mockElectron.openExternal.mockReset();
});

describe("parseOnlineWorkspaceUrl", () => {
  it("accepts http/https URLs without credentials and rejects unsafe or malformed values", () => {
    expect(parseOnlineWorkspaceUrl("https://app.workspacex.us/projects")).toBe("https://app.workspacex.us/projects");
    expect(parseOnlineWorkspaceUrl("http://127.0.0.1:4100/home")).toBe("http://127.0.0.1:4100/home");
    for (const invalid of ["", "   ", "javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi", "https://user:pass@example.com/", null, undefined, 42]) {
      expect(parseOnlineWorkspaceUrl(invalid)).toBeNull();
    }
  });
});

describe("createWorkspaceModeController", () => {
  it("switches to online in the same window with isolated session partition and zero local preload API", async () => {
    const { win, attached, localLoadURL, setSizeForTest } = createMockWindow();
    const controller = createWorkspaceModeController(win, { defaultOnlineUrl: "https://app.example.com/" });

    const switched = await controller.switchToOnline();
    expect(switched).toEqual({ ok: true, mode: "online", onlineUrl: "https://app.example.com/" });
    expect(controller.getState()).toMatchObject({ mode: "online", onlineStatus: "ready", lastError: null });
    expect(attached).toHaveLength(2);
    // Local BrowserWindow webContents is never reloaded or navigated away.
    expect(localLoadURL).not.toHaveBeenCalled();

    const [barView, onlineView] = mockElectron.views;
    expect(barView.options.webPreferences?.preload).toBeUndefined();
    expect(onlineView.options.webPreferences?.preload).toBeUndefined();
    expect(onlineView.options.webPreferences?.partition).toBe(ONLINE_SESSION_PARTITION);
    expect(onlineView.options.webPreferences?.contextIsolation).toBe(true);
    expect(onlineView.options.webPreferences?.sandbox).toBe(true);
    expect(onlineView.options.webPreferences?.nodeIntegration).toBe(false);

    expect(barView.bounds).toEqual({ x: 0, y: 0, width: 1280, height: ONLINE_BAR_HEIGHT });
    expect(onlineView.bounds).toEqual({ x: 0, y: ONLINE_BAR_HEIGHT, width: 1280, height: 860 - ONLINE_BAR_HEIGHT });

    setSizeForTest(1440, 900);
    expect(barView.bounds).toEqual({ x: 0, y: 0, width: 1440, height: ONLINE_BAR_HEIGHT });
    expect(onlineView.bounds).toEqual({ x: 0, y: ONLINE_BAR_HEIGHT, width: 1440, height: 900 - ONLINE_BAR_HEIGHT });

    // Switching back to local detaches online views and preserves local state.
    const back = controller.switchToLocal();
    expect(back).toEqual({ ok: true, mode: "local", onlineUrl: "https://app.example.com/" });
    expect(attached).toHaveLength(0);
    expect(localLoadURL).not.toHaveBeenCalled();

    // Switching back to online reuses the loaded online view without reloading it.
    const loadCallsBefore = onlineView.webContents.loadURL.mock.calls.length;
    const secondOnline = await controller.switchToOnline();
    expect(secondOnline.ok).toBe(true);
    expect(attached).toHaveLength(2);
    expect(onlineView.webContents.loadURL.mock.calls.length).toBe(loadCallsBefore);

    controller.dispose();
  });

  it("shows an offline fallback with a working local return entry when online is unreachable", async () => {
    const { win, attached } = createMockWindow();
    const controller = createWorkspaceModeController(win, { defaultOnlineUrl: "https://offline.example.com/" });

    mockElectron.nextLoadFailure = new Error("ERR_INTERNET_DISCONNECTED");
    const result = await controller.switchToOnline();

    expect(result.ok).toBe(false);
    expect(result.error).toContain("ERR_INTERNET_DISCONNECTED");
    expect(controller.getState()).toMatchObject({ mode: "online", onlineStatus: "offline" });

    const [barView, onlineView] = mockElectron.views;
    const lastBarUrl = decodeURIComponent(barView.loadedUrls.at(-1) ?? "");
    const lastContentUrl = decodeURIComponent(onlineView.loadedUrls.at(-1) ?? "");
    expect(lastBarUrl).toContain(`${ONLINE_MODE_ACTION_ORIGIN}/local`);
    expect(lastBarUrl).toContain("返回本机工作区");
    expect(lastContentUrl).toContain(`${ONLINE_MODE_ACTION_ORIGIN}/local`);
    expect(lastContentUrl).toContain("返回本机工作区");
    expect(lastContentUrl).toContain(`${ONLINE_MODE_ACTION_ORIGIN}/retry`);

    // Clicking the local return link from the offline page restores local workspace cleanly.
    const preventDefault = vi.fn();
    onlineView.webContents.emit("will-navigate", { preventDefault }, `${ONLINE_MODE_ACTION_ORIGIN}/local`);
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(controller.getState().mode).toBe("local");
    expect(attached).toHaveLength(0);

    controller.dispose();
  });

  it("handles runtime did-fail-load outages and supports retrying back to online", async () => {
    const { win } = createMockWindow();
    const controller = createWorkspaceModeController(win, { defaultOnlineUrl: "https://app.example.com/" });

    await controller.switchToOnline();
    const [, onlineView] = mockElectron.views;

    onlineView.webContents.emit("did-fail-load", {}, -106, "ERR_INTERNET_DISCONNECTED", "https://app.example.com/", true);
    expect(controller.getState().onlineStatus).toBe("offline");
    expect(decodeURIComponent(onlineView.loadedUrls.at(-1) ?? "")).toContain("返回本机工作区");

    // Retrying once connectivity returns restores ready state.
    const retried = await controller.retryOnline();
    expect(retried.ok).toBe(true);
    expect(controller.getState().onlineStatus).toBe("ready");

    controller.dispose();
  });

  it("rejects invalid online URLs without leaving local mode", async () => {
    const { win, attached } = createMockWindow();
    const controller = createWorkspaceModeController(win);

    const res = await controller.switchToOnline("javascript:alert(1)");
    expect(res.ok).toBe(false);
    expect(res.mode).toBe("local");
    expect(attached).toHaveLength(0);
    expect(mockElectron.views).toHaveLength(0);

    controller.dispose();
  });
});
