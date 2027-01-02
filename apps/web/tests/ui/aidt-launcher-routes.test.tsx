import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

function renderDesktop(page: React.ReactNode, guestPreview = false) {
  return render(
    <EditionProvider edition="local" guestPreview={guestPreview}>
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
  const create = await screen.findByTestId("aidt-new");
  expect(screen.getByTestId("rail-aidt")).toHaveAttribute("aria-current", "page");
  expect(screen.getByTestId("mobile-tab-aidt")).toHaveAttribute("aria-current", "page");
  fireEvent.click(create);
  expect(gateway).toHaveBeenCalledWith("/_core/mode", expect.anything());
  expect(screen.getByTestId("project-new-name")).toBeVisible();
  expect(screen.queryByTestId("aidt-studio-iframe")).toBeNull();
  expect(api.groups).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org", userId: "member" }), expect.any(Function));
});

it.each(["/aidt", "/aidt/studio"])("requires sign-in for anonymous desktop access to %s even on old guest links", async path => {
  setGuestModeActive(true);
  history.replaceState(null, "", path + "?guest=1");
  renderDesktop(path === "/aidt" ? await AidtPage() : await AidtStudioPage({}));
  await waitFor(() => expect(api.replace).toHaveBeenCalledWith(`/login?next=${encodeURIComponent(path)}`));
  expect(screen.queryByTestId("aidt-studio-iframe")).toBeNull();
  expect(api.identity).not.toHaveBeenCalled();
  expect(api.groups).not.toHaveBeenCalled();
});

it("allows offline Studio access in the isolated preview", async () => {
  history.replaceState(null, "", "/aidt");
  renderDesktop(await AidtPage(), true);
  expect(await screen.findByTestId("aidt-studio-iframe")).toHaveAttribute("src", "/_aidt/index.html");
  expect(api.identity).not.toHaveBeenCalled();
  expect(api.groups).not.toHaveBeenCalled();
  expect(api.replace).not.toHaveBeenCalled();
});

it.each(["academy", "models"])("returns from %s to the current organization's local projects", async view => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/_core/mode") return Response.json({ ok: true, mode: "local-only", cloud_region_selectable: true });
    if (url === "/_aidt/api/local-projects?orgId=org") return Response.json({ orgId: "org", projects: [] });
    throw new Error(`Unexpected desktop request ${url}`);
  }));
  restoreOrganization();
  history.replaceState(null, "", "/aidt/studio?view=" + view);
  renderDesktop(await AidtStudioPage({ searchParams: { view } }));
  const frame = await screen.findByTestId("aidt-studio-iframe");
  expect(screen.queryByTestId("shell-rail")).toBeNull();
  expect(frame).toHaveAttribute("src", "/_aidt/index.html?orgId=org&view=" + view);
  fireEvent.click(screen.getByTestId("aidt-studio-tab-workshop"));
  // An old view that is still starting can write its own hash and cancel a
  // pending iframe navigation in WebKit. It must no longer own this window.
  expect(frame).not.toBeInTheDocument();
  const workshop = screen.getByTestId("aidt-studio-iframe");
  expect(workshop).toHaveAttribute("src", "/_aidt/index.html?orgId=org&view=workshop");
  fireEvent.click(screen.getByTestId("aidt-studio-tab-workshop"));
  expect(screen.getByTestId("aidt-studio-iframe")).toBe(workshop);
});

it("keeps the explicit personal Studio deep link available after sign-in", async () => {
  restoreOrganization();
  history.replaceState(null, "", "/aidt/studio?personal=1");
  renderDesktop(await AidtStudioPage({ searchParams: { personal: "1" } }));
  expect(await screen.findByTestId("aidt-studio-iframe")).toHaveAttribute("src", "/_aidt/index.html");
  expect(screen.getByTestId("aidt-studio-back")).toHaveAttribute("href", "/aidt");
  expect(api.groups).not.toHaveBeenCalled();
});
