import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EditionProvider,
  useConnectionMode,
  useHostKind,
  useIsDesktopSuperset,
} from "@/lib/edition";

function Probe({ authenticated }: { readonly authenticated: boolean }) {
  const hostKind = useHostKind();
  const mode = useConnectionMode(authenticated);
  const superset = useIsDesktopSuperset(authenticated);
  return (
    <div>
      <span data-testid="host-kind">{hostKind}</span>
      <span data-testid="connection-mode">{mode}</span>
      <span data-testid="desktop-superset">{String(superset)}</span>
    </div>
  );
}

function setNavigatorOnLine(value: boolean): void {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value,
  });
}

describe("Edition connection mode & Desktop Superset resolution", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setNavigatorOnLine(true);
  });

  it("resolves web cloud authenticated online to cloud-online with browser host (not desktop superset)", () => {
    setNavigatorOnLine(true);
    render(
      <EditionProvider edition="cloud">
        <Probe authenticated={true} />
      </EditionProvider>,
    );
    expect(screen.getByTestId("host-kind").textContent).toBe("browser");
    expect(screen.getByTestId("connection-mode").textContent).toBe("cloud-online");
    expect(screen.getByTestId("desktop-superset").textContent).toBe("false");
  });

  it("keeps unauthenticated local edition in guest-offline and not desktop superset", () => {
    setNavigatorOnLine(true);
    render(
      <EditionProvider edition="local">
        <Probe authenticated={false} />
      </EditionProvider>,
    );
    expect(screen.getByTestId("host-kind").textContent).toBe("desktop");
    expect(screen.getByTestId("connection-mode").textContent).toBe("guest-offline");
    expect(screen.getByTestId("desktop-superset").textContent).toBe("false");
  });

  it("keeps authenticated offline local edition in cloud-offline and not desktop superset", () => {
    setNavigatorOnLine(false);
    render(
      <EditionProvider edition="local">
        <Probe authenticated={true} />
      </EditionProvider>,
    );
    expect(screen.getByTestId("host-kind").textContent).toBe("desktop");
    expect(screen.getByTestId("connection-mode").textContent).toBe("cloud-offline");
    expect(screen.getByTestId("desktop-superset").textContent).toBe("false");
  });

  it("resolves authenticated online local desktop session to cloud-online and desktop superset", () => {
    setNavigatorOnLine(true);
    render(
      <EditionProvider edition="local" cloudUrl="https://app.workspacex.cn">
        <Probe authenticated={true} />
      </EditionProvider>,
    );
    expect(screen.getByTestId("host-kind").textContent).toBe("desktop");
    expect(screen.getByTestId("connection-mode").textContent).toBe("cloud-online");
    expect(screen.getByTestId("desktop-superset").textContent).toBe("true");
  });

  it("reacts to browser offline/online events on desktop sessions", () => {
    setNavigatorOnLine(true);
    render(
      <EditionProvider edition="local">
        <Probe authenticated={true} />
      </EditionProvider>,
    );
    expect(screen.getByTestId("connection-mode").textContent).toBe("cloud-online");
    expect(screen.getByTestId("desktop-superset").textContent).toBe("true");

    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByTestId("connection-mode").textContent).toBe("cloud-offline");
    expect(screen.getByTestId("desktop-superset").textContent).toBe("false");

    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.getByTestId("connection-mode").textContent).toBe("cloud-online");
    expect(screen.getByTestId("desktop-superset").textContent).toBe("true");
  });

  it("resolves Tauri desktop shell on cloud edition to desktop superset when authenticated online", () => {
    setNavigatorOnLine(true);
    vi.stubGlobal("__TAURI__", { core: {} });
    render(
      <EditionProvider edition="cloud">
        <Probe authenticated={true} />
      </EditionProvider>,
    );
    expect(screen.getByTestId("host-kind").textContent).toBe("desktop");
    expect(screen.getByTestId("connection-mode").textContent).toBe("cloud-online");
    expect(screen.getByTestId("desktop-superset").textContent).toBe("true");
  });
});
