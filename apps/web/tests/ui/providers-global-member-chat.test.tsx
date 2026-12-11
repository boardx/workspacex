import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/i18n/provider", () => ({ I18nProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/session/session-provider", () => ({ SessionProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/billing/credit-consumption-notice", () => ({ CreditConsumptionNotice: () => null }));
vi.mock("@/components/system/global-error-reporter", () => ({ GlobalErrorReporter: () => null }));
vi.mock("@/components/system/browser-title", () => ({ BrowserTitleProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/system/disable-page-zoom", () => ({ DisablePageZoom: () => null }));
vi.mock("@/lib/edition", () => ({ EditionProvider: ({ children }: { children: React.ReactNode }) => children }));

import { Providers } from "@/app/providers";

it("does not globally mount the team-discussion launcher or panel", () => {
  render(<Providers><main>组织后台</main></Providers>);

  expect(screen.getByRole("main")).toHaveTextContent("组织后台");
  expect(screen.queryByTestId("global-member-chat-open")).not.toBeInTheDocument();
  expect(screen.queryByTestId("global-member-chat-panel")).not.toBeInTheDocument();
});
