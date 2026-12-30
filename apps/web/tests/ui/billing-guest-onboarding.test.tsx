import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BillingContent } from "@/app/billing/billing-content";
import { ONBOARDING_MILESTONES } from "@/lib/onboarding/user-journey";
import { PERSONAL_BILLING_ENTRY } from "@/lib/navigation";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({}) }));
vi.mock("@/components/session/session-provider", () => ({ useSession: () => ({ session: null }) }));
vi.mock("@/components/shell/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => children,
}));

afterEach(cleanup);

it("keeps guest work, registration and a read-only billing visit separate", () => {
  render(<BillingContent />);
  const preview = screen.getByTestId("billing-guest-plan-preview");
  expect(preview).toHaveTextContent("注册并创建组织");
  expect(preview).toHaveTextContent("注册不会自动上传");
  expect(preview).toHaveTextContent("个人订阅与团队额度分开管理");
  expect(screen.getByRole("link", { name: "返回首页" })).toHaveAttribute("href", "/home?guest=1");
  expect(screen.getByTestId("billing-guest-register-cta")).toHaveAttribute("href", "/register?claim=1");
  expect(screen.getByTestId("billing-guest-login-cta")).toHaveAttribute(
    "href",
    "/login?next=" + encodeURIComponent(PERSONAL_BILLING_ENTRY.href),
  );
  expect(ONBOARDING_MILESTONES.find((item) => item.id === "explore-pro-plan")).toMatchObject({
    href: PERSONAL_BILLING_ENTRY.href,
    ctaLabel: "查看订阅",
  });
  expect(preview.querySelector("a[href*='purchase']")).toBeNull();
});
