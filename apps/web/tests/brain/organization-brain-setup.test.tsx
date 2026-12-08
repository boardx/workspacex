import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OrganizationBrainSetup } from "@/components/brain/organization-brain-setup";
import { ApiError } from "@/lib/api-client";
import { I18nProvider } from "@/lib/i18n/provider";
import { listProjects } from "@/lib/live-projects";

vi.mock("@/lib/live-projects", () => ({ listProjects: vi.fn() }));

const item = { id: "pilot", name: "Pilot", kind: "general", status: "active", readOnlyReason: null, tags: [] } as const;

function show(canPublish: boolean, published = 0) {
  render(<I18nProvider initialLocale="en">
    <OrganizationBrainSetup orgId="workspace" canPublish={canPublish} published={published} />
  </I18nProvider>);
}
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("guides members to an authorized publisher without loading projects", () => {
  show(false, 2);
  expect(screen.getByText(/Ask an organization lead/)).toBeVisible();
  expect(screen.getByText(/visible in this organization: 2/)).toBeVisible();
  expect(listProjects).not.toHaveBeenCalled();
});

it("retries a failed request and links only an editable project", async () => {
  vi.mocked(listProjects).mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce([
    { ...item, tags: [] }, { ...item, id: "old", name: "Archived", status: "archived", readOnlyReason: "archived", tags: [] },
  ]);
  show(true);
  expect(screen.getByText("Loading available projects…")).toBeVisible();
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load projects");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("link", { name: "Open the project brain for Pilot" })).toHaveAttribute("href", "/projects/pilot?tab=brain");
  expect(screen.getByRole("link", { name: "Open project content for Pilot" })).toHaveAttribute("href", "/projects/pilot?tab=content");
  expect(screen.getByText("Project is read-only")).toBeVisible();
  expect(screen.queryByRole("link", { name: /Archived/ })).toBeNull();
  expect(listProjects).toHaveBeenNthCalledWith(2, "workspace");
});

it("keeps an access denial distinct from the no-project state", async () => {
  vi.mocked(listProjects).mockRejectedValueOnce(new ApiError(403, null, null));
  show(true);
  expect(await screen.findByRole("alert")).toHaveTextContent("cannot read projects");
  expect(screen.queryByRole("link", { name: "Open Projects" })).toBeNull();
});

it("offers the project creation path for an empty organization", async () => {
  vi.mocked(listProjects).mockResolvedValueOnce([]);
  show(true);
  expect(await screen.findByText(/No project is available/)).toBeVisible();
  expect(screen.getByRole("link", { name: "Open Projects" })).toHaveAttribute("href", "/projects");
  expect(screen.getByText(/No shared knowledge is visible yet/)).toBeVisible();
});
