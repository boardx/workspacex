import { useContext } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LoginDocumentNavigation, LoginSessionGate } from "@/components/entry/login-session-gate";
import { LocalSessionHandoff } from "@/components/entry/local-session-handoff";
import { encodeLocalSessionHash } from "@/lib/local-session-handoff";
import { EditionProvider } from "@/lib/edition";

const replace = vi.fn();
const startSession = vi.fn();
let status: "loading" | "anonymous" | "authenticated" | "dependency-failed" = "loading";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ status, startSession }),
}));

describe("LoginSessionGate", () => {
  beforeEach(() => {
    replace.mockReset();
    startSession.mockReset();
    status = "loading";
  });

  it.each(["cloud", "local"] as const)("clears an old login fragment without activating its account on %s", edition => {
    const hash = encodeLocalSessionHash({
      sessionToken: "token", userId: "user", orgs: ["org"], expiresAt: "2099-01-01T00:00:00.000Z",
    });
    window.history.replaceState({}, "", "/login?next=%2Fchat" + hash);
    render(<EditionProvider edition={edition}><LocalSessionHandoff /></EditionProvider>);
    expect(startSession).not.toHaveBeenCalled();
    expect(window.location.hash).toBe("");
    expect(window.location.search).toBe("?next=%2Fchat");
  });

  it("server-renders the login form while hydration is pending so no-JS users are not stranded", () => {
    render(<LoginSessionGate><div>login form</div></LoginSessionGate>);

    expect(screen.getByText("login form")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("renders login only after the provider proves the browser is anonymous", () => {
    status = "anonymous";
    render(<LoginSessionGate><div>login form</div></LoginSessionGate>);

    expect(screen.getByText("login form")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("sends an already authenticated browser to the org home page", async () => {
    status = "authenticated";
    render(<LoginSessionGate><div>login form</div></LoginSessionGate>);

    expect(screen.queryByText("login form")).not.toBeInTheDocument();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
  });

  // 画布模板后台管理刷新掉回根目录一案：带 `?next=` 深链进 /login 时，
  // 已登录浏览器要回到深链而不是一律落到 /projects。
  it("sends an already authenticated browser back to a valid `next` deep link", async () => {
    status = "authenticated";
    render(
      <LoginSessionGate next="/canvas/template-admin">
        <div>login form</div>
      </LoginSessionGate>,
    );

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/canvas/template-admin"),
    );
  });

  it("leaves the one-shot AIDT invitation redirect to the form that is installing a session", () => {
    function SignIn() {
      const redirect = useContext(LoginDocumentNavigation);
      return <button onClick={() => { redirect!.current = true; }}>Sign in</button>;
    }
    status = "anonymous";
    const screenWithForm = <LoginSessionGate next="/projects/join?invite=test&entry=aidt"><SignIn /></LoginSessionGate>;
    const view = render(screenWithForm);
    fireEvent.click(screen.getByRole("button"));
    status = "authenticated";
    view.rerender(<LoginSessionGate next="/projects/join?invite=test&entry=aidt"><SignIn /></LoginSessionGate>);
    expect(screen.getByTestId("login-session-loading")).toBeVisible();
    expect(replace).not.toHaveBeenCalled();
  });

  it("falls back to /home when `next` is unsafe (protocol-relative injection)", async () => {
    status = "authenticated";
    render(
      <LoginSessionGate next="//evil.com">
        <div>login form</div>
      </LoginSessionGate>,
    );

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
  });
});
