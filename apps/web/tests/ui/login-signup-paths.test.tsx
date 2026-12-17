import * as React from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { LoginForm } from "@/components/entry/login-form";
import { SessionProvider } from "@/components/session/session-provider";

/**
 * #547 -- Login page must present both new-user paths (create org + invited user instruction).
 */
beforeEach(() => {
  window.localStorage.clear();
  push.mockReset();
});

function renderLogin() {
  render(
    <SessionProvider>
      <LoginForm state="default" />
    </SessionProvider>,
  );
}

describe("login page shows both new-user paths (#547)", () => {
  it("keeps the existing create-org entry untouched", () => {
    renderLogin();
    const createOrg = screen.getByTestId("login-create-org");
    expect(createOrg).toBeInTheDocument();
    expect(createOrg).toHaveTextContent("创建组织");
  });

  it("renders a second path for people invited into an existing org", () => {
    renderLogin();
    const hint = screen.getByTestId("login-invited-hint");
    expect(hint).toBeInTheDocument();
    expect(hint).toHaveTextContent("收到邀请");
    expect(hint).toHaveTextContent("邀请链接");
  });

  it("does not invent a self-serve join flow for invited users", () => {
    renderLogin();
    const hint = screen.getByTestId("login-invited-hint");
    expect(hint.querySelectorAll("button, a")).toHaveLength(0);
    expect(hint).toHaveTextContent("激活账号");
  });

  it("presents the two paths as one labelled choice, not a single default", () => {
    renderLogin();
    const paths = screen.getByTestId("login-signup-paths");
    expect(paths).toHaveTextContent("新建组织");
    expect(paths).toHaveTextContent("收到邀请");
    expect(paths).toContainElement(screen.getByTestId("login-create-org"));
    expect(paths).toContainElement(screen.getByTestId("login-invited-hint"));
  });
});
