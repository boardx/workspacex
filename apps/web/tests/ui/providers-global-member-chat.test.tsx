import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/components/session/session-provider", () => ({
  SessionProvider: ({ children }: { children: React.ReactNode }) => children,
  useOptionalSession: () => null,
}));
vi.mock("@/components/billing/credit-consumption-notice", () => ({ CreditConsumptionNotice: () => null }));
vi.mock("@/components/system/global-error-reporter", () => ({ GlobalErrorReporter: () => null }));
vi.mock("@/components/system/browser-title", () => ({ BrowserTitleProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/system/disable-page-zoom", () => ({ DisablePageZoom: () => null }));
vi.mock("@/lib/edition", () => ({ EditionProvider: ({ children }: { children: React.ReactNode }) => children }));

import { Providers } from "@/app/providers";
import { FeedbackProvider } from "@/components/feedback/feedback-provider";

it("does not globally mount the team-discussion launcher or panel", () => {
  render(<Providers><main>组织后台</main></Providers>);

  expect(screen.getByRole("main")).toHaveTextContent("组织后台");
  expect(screen.queryByTestId("global-member-chat-open")).not.toBeInTheDocument();
  expect(screen.queryByTestId("global-member-chat-panel")).not.toBeInTheDocument();
});

it("shows one floating feedback entry on standalone pages and pages with an existing provider", () => {
  const view = render(<Providers><main>Standalone</main></Providers>);
  const button = screen.getByTestId("floating-feedback-button");
  view.rerender(<Providers><FeedbackProvider><main>Shell</main></FeedbackProvider></Providers>);
  expect(screen.getByTestId("floating-feedback-button")).toBe(button);
});
