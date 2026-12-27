import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AidtStudioFrame } from "@/features/aidt/components/aidt-studio-frame";
import {
  createDefaultPolicyForPreset,
  writeCachedModelRoutingPolicy,
} from "@/lib/model-routing-policy";

const nav = vi.hoisted(() => ({ search: "" }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
}));

vi.mock("@/components/shell/model-routing-policy-panel", () => ({
  ModelRoutingPolicyPanel: () => (
    <div data-testid="mock-unified-model-routing-policy-panel">Unified Model Manager</div>
  ),
}));

describe("AidtStudioFrame", () => {
  beforeEach(() => {
    nav.search = "";
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it("renders default iframe src /_aidt/index.html and back link to /chat?guest=1 in guest mode", () => {
    render(<AidtStudioFrame />);

    const iframe = screen.getByTestId("aidt-studio-iframe");
    expect(iframe).toHaveAttribute("src", "/_aidt/index.html");
    expect(iframe).toHaveAttribute(
      "allow",
      "microphone; clipboard-read; clipboard-write; fullscreen",
    );

    const backLink = screen.getByTestId("aidt-studio-back");
    expect(backLink).toHaveAttribute("href", "/chat?guest=1");
    expect(screen.queryByTestId("aidt-studio-model-policy-toggle")).toBeNull();
    expect(screen.queryByTestId("aidt-host-language-toggle")).toBeNull();
    expect(screen.queryByTestId("aidt-studio-model-policy-panel")).toBeNull();
    expect(screen.queryByTestId("aidt-studio-tab-models")).toBeNull();
  });

  it("forwards ?view=academy to the studio iframe URL", () => {
    nav.search = "view=academy";
    render(<AidtStudioFrame />);

    expect(screen.getByTestId("aidt-studio-iframe")).toHaveAttribute(
      "src",
      "/_aidt/index.html?view=academy",
    );
    expect(screen.getByTestId("aidt-studio-tab-academy")).toHaveAttribute("aria-pressed", "true");
  });

  it("switches quick views between workshop and academy", () => {
    render(<AidtStudioFrame />);

    const iframe = screen.getByTestId("aidt-studio-iframe");
    expect(iframe).toHaveAttribute("src", "/_aidt/index.html");

    fireEvent.click(screen.getByTestId("aidt-studio-tab-academy"));
    expect(iframe).toHaveAttribute("src", "/_aidt/index.html?view=academy");
    expect(screen.getByTestId("aidt-studio-tab-academy")).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByTestId("aidt-studio-tab-workshop"));
    expect(iframe).toHaveAttribute("src", "/_aidt/index.html?view=workshop");
    expect(screen.getByTestId("aidt-studio-tab-workshop")).toHaveAttribute("aria-pressed", "true");
  });

  it("respects NEXT_PUBLIC_AIDT_STUDIO_URL override while preserving view", () => {
    vi.stubEnv("NEXT_PUBLIC_AIDT_STUDIO_URL", "https://studio.example.test/index.html");
    nav.search = "view=models";
    render(<AidtStudioFrame />);

    expect(screen.getByTestId("aidt-studio-iframe")).toHaveAttribute(
      "src",
      "https://studio.example.test/index.html?view=models",
    );
  });

  it("opens unified WorkspaceX ModelRoutingPolicyPanel on wsx:open-model-manager postMessage and syncs wsx:model-policy-sync to iframe", () => {
    writeCachedModelRoutingPolicy(createDefaultPolicyForPreset("local-only"));
    render(<AidtStudioFrame />);

    const iframe = screen.getByTestId("aidt-studio-iframe") as HTMLIFrameElement;
    const postMessageMock = vi.fn();
    Object.defineProperty(iframe, "contentWindow", {
      value: { postMessage: postMessageMock },
      configurable: true,
    });

    fireEvent.load(iframe);
    expect(postMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "wsx:model-policy-sync",
        preset: "local-only",
        label: "A",
        model: "qwen3.5:4b",
      }),
      expect.any(String),
    );

    act(() => {
      writeCachedModelRoutingPolicy(createDefaultPolicyForPreset("hybrid-cn"));
    });
    expect(postMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "wsx:model-policy-sync",
        preset: "hybrid-cn",
        label: "B",
      }),
      expect.any(String),
    );

    expect(screen.queryByTestId("aidt-wsx-model-manager-dialog")).toBeNull();
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: window.location.origin,
          source: iframe.contentWindow,
          data: { type: "wsx:open-model-manager" },
        }),
      );
    });

    expect(screen.getByTestId("aidt-wsx-model-manager-dialog")).toBeInTheDocument();
    expect(screen.getByTestId("mock-unified-model-routing-policy-panel")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("aidt-wsx-model-manager-close"));
    expect(screen.queryByTestId("aidt-wsx-model-manager-dialog")).toBeNull();
  });
});
