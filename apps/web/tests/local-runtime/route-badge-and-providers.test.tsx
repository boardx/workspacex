import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { ChatRuntimeRouteBadge } from "../../components/chat/chat-runtime-route-badge";
import {
  applyPolicyUpdateLocally,
  createDefaultPolicyForPreset,
  saveModelRoutingPolicy,
} from "../../lib/model-routing-policy";
import { GUEST_MODE_STORAGE_KEY } from "../../lib/onboarding/user-journey";
import { CopilotKitV2AgentSelectionProvider } from "../../lib/copilotkit-v2-agent-selection";

const capturedCopilotKitProps: Array<{ headers?: Record<string, string> }> = [];

vi.mock("next/navigation", () => ({
  usePathname: () => "/chat",
}));

vi.mock("@copilotkit/react-core/v2", () => ({
  CopilotKit: ({
    children,
    headers,
  }: {
    children: React.ReactNode;
    headers?: Record<string, string>;
  }) => {
    capturedCopilotKitProps.push({ headers });
    return (
      <div data-testid="mock-copilotkit" data-auth={headers?.Authorization ?? ""}>
        {children}
      </div>
    );
  },
  useAgentContext: () => undefined,
}));

import {
  CopilotKitV2Providers,
  GUEST_LOCAL_OFFLINE_TOKEN,
  resolveCopilotKitAuthToken,
} from "../../app/chat/copilotkit-v2/copilotkit-v2-providers";

describe("ChatRuntimeRouteBadge & CopilotKitV2Providers repairs (M5)", () => {
  afterEach(() => {
    delete document.documentElement.dataset.edition;
    delete document.documentElement.dataset.guestPreview;
  });

  beforeEach(() => {
    window.localStorage.clear();
    capturedCopilotKitProps.length = 0;
    window.history.replaceState({}, "", "/chat");
    vi.restoreAllMocks();
  });

  it("ChatRuntimeRouteBadge runs dynamic local probe and reacts to effectivePolicy changes", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/v1/capabilities/catalog")) {
        return new Response(
          JSON.stringify({
            capabilities: [
              { id: "text.generate", available: true, models: ["qwen3.5:9b"] },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    // Pre-seed cached policy with hybrid-flagship and exhausted budget -> effectivePolicy should auto-downgrade
    const flagshipPolicy = createDefaultPolicyForPreset("hybrid-flagship");
    const exhaustedBudget = applyPolicyUpdateLocally(flagshipPolicy, {
      budget: {
        limitTokens: 1000,
        usedTokens: 1500,
        autoDowngradeToLocal: true,
      },
    });
    await saveModelRoutingPolicy(exhaustedBudget, {
      fetchImpl: vi.fn(async () => new Response("offline", { status: 503 })) as unknown as typeof fetch,
      storage: window.localStorage,
    });

    render(
      <ChatRuntimeRouteBadge
        securityMode="hybrid-ai"
        hasAuthenticatedSession={true}
        cloudAuthorized={true}
        preferCloud={true}
      />,
    );

    // Dynamic probe should have called /v1/capabilities/catalog and effectivePolicy should downgrade to local
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:17420/v1/capabilities/catalog",
        expect.objectContaining({ method: "GET" }),
      );
      const badge = screen.getByTestId("chat-runtime-route-badge");
      expect(badge.getAttribute("data-policy-preset")).toBe("hybrid-flagship");
      expect(badge.getAttribute("data-target")).toBe("local-runtime");
      expect(badge.textContent).toContain("qwen3.5:9b");
      expect(screen.getByTestId("chat-runtime-policy-pill").textContent).toBe("C · 本地 qwen3.5:9b");
    });

    // Now update policy via saveModelRoutingPolicy -> badge should react via MODEL_POLICY_CHANGED_EVENT
    await act(async () => {
      await saveModelRoutingPolicy(createDefaultPolicyForPreset("local-only"), {
        fetchImpl: vi.fn(async () => new Response("offline", { status: 503 })) as unknown as typeof fetch,
        storage: window.localStorage,
      });
    });

    await waitFor(() => {
      const badge = screen.getByTestId("chat-runtime-route-badge");
      expect(badge.getAttribute("data-policy-preset")).toBe("local-only");
      expect(screen.getByTestId("chat-runtime-policy-pill").textContent).toContain("A · 本地");
    });
  });

  it.each(["cloud", "local"])("does not send a guest token for a stale visitor URL or marker in %s", edition => {
    document.documentElement.dataset.edition = edition;
    window.history.replaceState({}, "", "/chat?guest=1");
    window.localStorage.setItem(GUEST_MODE_STORAGE_KEY, "1");
    expect(resolveCopilotKitAuthToken()).toBeNull();
    window.localStorage.setItem("wsx.sessionToken", GUEST_LOCAL_OFFLINE_TOKEN);
    expect(resolveCopilotKitAuthToken()).toBeNull();
    window.localStorage.setItem("wsx.sessionToken", "real-session");
    expect(resolveCopilotKitAuthToken()).toBe("real-session");
  });

  it("CopilotKitV2Providers permits guest credentials in isolated preview only", () => {
    document.documentElement.dataset.edition = "local";
    document.documentElement.dataset.guestPreview = "1";
    expect(resolveCopilotKitAuthToken()).toBeNull();

    window.history.replaceState({}, "", "/chat?guest=1");
    expect(resolveCopilotKitAuthToken()).toBe(GUEST_LOCAL_OFFLINE_TOKEN);

    render(
      <CopilotKitV2AgentSelectionProvider>
        <CopilotKitV2Providers>
          <span>guest child</span>
        </CopilotKitV2Providers>
      </CopilotKitV2AgentSelectionProvider>,
    );

    expect(screen.getByTestId("mock-copilotkit").getAttribute("data-auth")).toBe(
      `Bearer ${GUEST_LOCAL_OFFLINE_TOKEN}`,
    );
    expect(window.localStorage.getItem(GUEST_MODE_STORAGE_KEY)).toBe("1");
  });

  it("CopilotKitV2Providers omits Authorization when neither session token nor guest mode is active", () => {
    render(
      <CopilotKitV2AgentSelectionProvider>
        <CopilotKitV2Providers>
          <span>anon child</span>
        </CopilotKitV2Providers>
      </CopilotKitV2AgentSelectionProvider>,
    );

    expect(screen.getByTestId("mock-copilotkit").getAttribute("data-auth")).toBe("");
  });
});
