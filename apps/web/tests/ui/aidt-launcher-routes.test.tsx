import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AidtPage from "@/app/aidt/page";
import AidtStudioPage from "@/app/aidt/studio/page";
import { SessionProvider, SESSION_COMMIT_STORAGE_KEY, SESSION_STORAGE_KEY } from "@/components/session/session-provider";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { EditionProvider } from "@/lib/edition";
import { setGuestModeActive } from "@/lib/onboarding/user-journey";

const api = vi.hoisted(() => ({ identity: vi.fn(), groups: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: api.replace }),
  usePathname: () => location.pathname,
  useSearchParams: () => new URLSearchParams(location.search),
}));
vi.mock("@/lib/session-api", () => ({ resolveIdentity: api.identity }));
vi.mock("@/features/aidt/lib/aidt-course-context", () => ({ loadAidtCourseGroups: api.groups }));

let previousEdition: string | undefined;
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  previousEdition = document.documentElement.dataset.edition;
  document.documentElement.dataset.edition = "local";
  api.identity.mockResolvedValue({ org: { id: "org", name: "Team" }, displayName: "Member", orgRole: "consultant" });
  api.groups.mockResolvedValue([]);
});
afterEach(() => {
  vi.unstubAllGlobals();
  if (previousEdition === undefined) delete document.documentElement.dataset.edition;
  else document.documentElement.dataset.edition = previousEdition;
  localStorage.clear();
});

function renderDesktop(page: React.ReactNode) {
  return render(
    <EditionProvider edition="local">
      <SessionProvider>{page}</SessionProvider>
    </EditionProvider>,
  );
}

function restoreOrganization() {
  setGuestModeActive(true);
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({
    version: 2, revision: "revision", userId: "member", currentOrgId: "org", orgs: ["org"],
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }));
  localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "session");
  localStorage.setItem(SESSION_COMMIT_STORAGE_KEY, "revision");
}

it.each(["/aidt", "/aidt/studio"])("restores the organization at %s even with a cached guest flag", async path => {
  const gateway = vi.fn(async (url: string) => {
    if (url !== "/_core/mode") throw new Error(`Unexpected desktop request ${url}`);
    return Response.json({ ok: true, mode: "cloud-online", cloud_region_selectable: true });
  });
  vi.stubGlobal("fetch", gateway);
  restoreOrganization();
  history.replaceState(null, "", path);
  renderDesktop(path === "/aidt" ? await AidtPage() : await AidtStudioPage({}));
  expect(screen.queryByTestId("aidt-studio-iframe")).toBeNull();
  fireEvent.click(await screen.findByTestId("aidt-new"));
  expect(gateway).toHaveBeenCalledWith("/_core/mode", expect.anything());
  expect(screen.getByTestId("project-new-name")).toBeVisible();
  expect(screen.queryByTestId("aidt-studio-iframe")).toBeNull();
  expect(api.groups).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org", userId: "member" }), expect.any(Function));
});

it("opens Studio on /aidt for offline guests without a forced guest query or sign-in", async () => {
  history.replaceState(null, "", "/aidt");
  renderDesktop(await AidtPage());
  expect(await screen.findByTestId("aidt-studio-iframe")).toHaveAttribute("src", "/_aidt/index.html");
  expect(api.identity).not.toHaveBeenCalled();
  expect(api.groups).not.toHaveBeenCalled();
  expect(api.replace).not.toHaveBeenCalled();
});

it("keeps the explicit personal Studio deep link available after sign-in", async () => {
  restoreOrganization();
  history.replaceState(null, "", "/aidt/studio?personal=1");
  renderDesktop(await AidtStudioPage({ searchParams: { personal: "1" } }));
  expect(await screen.findByTestId("aidt-studio-iframe")).toHaveAttribute("src", "/_aidt/index.html");
  expect(screen.getByTestId("aidt-studio-back")).toHaveAttribute("href", "/aidt");
  expect(api.groups).not.toHaveBeenCalled();
});
