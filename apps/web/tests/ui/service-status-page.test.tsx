import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ServiceStatusPage from "@/app/status/page";
import { GuestSessionProvider, PreviewSessionProvider, SessionProvider } from "@/components/session/session-provider";
import { PersonalMenu } from "@/components/shell/personal-menu";
import { I18nProvider } from "@/lib/i18n/provider";
import { GUEST_LOCAL_IDENTITY, setGuestModeActive } from "@/lib/onboarding/user-journey";
import { getServiceStatus } from "@/lib/system-uptime";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/status",
  useRouter: () => ({ replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/system-uptime", () => ({ getServiceStatus: vi.fn() }));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  setGuestModeActive(false);
  window.history.replaceState({}, "", "/");
});

describe("Service status access", () => {
  it("allows a signed-in non-admin from the account menu", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.mocked(getServiceStatus).mockResolvedValue({ generatedAt: new Date().toISOString(), services: [], incidents: [] });
    render(<I18nProvider initialLocale="en"><PreviewSessionProvider><ServiceStatusPage /></PreviewSessionProvider></I18nProvider>);
    expect(await screen.findByRole("heading", { level: 1, name: "Service status" })).toBeInTheDocument();
    expect(getServiceStatus).toHaveBeenCalledOnce();
    fireEvent.pointerDown(screen.getByTestId("rail-profile-menu"), { button: 0 });
    expect(screen.getByRole("menuitem", { name: "Service status" })).toHaveAttribute("href", "/status");
  });

  it("hides the link inside an offline guest workspace", () => {
    render(<GuestSessionProvider identity={GUEST_LOCAL_IDENTITY}><PersonalMenu avatarInitial="G" /></GuestSessionProvider>);
    fireEvent.pointerDown(screen.getByTestId("rail-profile-menu"), { button: 0 });
    expect(screen.getByTestId("rail-personal-menu")).toBeVisible();
    expect(screen.queryByTestId("personal-menu-service-status")).toBeNull();
  });

  it("requires login on direct navigation despite guest mode and does not poll", async () => {
    window.history.replaceState({}, "", "/status?guest=1");
    setGuestModeActive(true);
    render(<SessionProvider><ServiceStatusPage /></SessionProvider>);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login?next=%2Fstatus%3Fguest%3D1"));
    expect(getServiceStatus).not.toHaveBeenCalled();
  });
});
