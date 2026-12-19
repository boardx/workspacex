import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n/provider";
import { ApiError } from "@/lib/api-client";
import { MembersTab, OrgInvitesScreen, OrgProfileScreen } from "@/components/org-admin/org-admin-screen";

const api = vi.hoisted(() => ({
  org: "alpha", credits: vi.fn(), members: vi.fn(), invites: vi.fn(), invite: vi.fn(), resend: vi.fn(),
  links: vi.fn(), create: vi.fn(), revoke: vi.fn(), update: vi.fn(), upload: vi.fn(), rename: vi.fn(),
}));
vi.mock("@/components/shell/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ session: { currentOrgId: api.org, userId: "me" }, identity: { orgRole: "admin" }, updateOrgName: api.rename }),
  useOptionalSession: () => null,
}));
vi.mock("@/components/org-admin/knowledge-extraction-toggle", () => ({ KnowledgeExtractionToggleSection: () => null }));
vi.mock("@/components/org-admin/standing-tool-grants", () => ({ StandingToolGrantsSection: () => null }));
vi.mock("@/components/shell/org-menu", () => ({ invalidateOrgAvatar: vi.fn() }));
vi.mock("@/lib/live-org-admin", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/live-org-admin")>(),
  listOrgMembers: api.members, listOrgInvites: api.invites, inviteOrgMember: api.invite, resendOrgInvite: api.resend,
  listOrgInviteLinks: api.links, createOrgInviteLink: api.create, revokeOrgInviteLink: api.revoke,
  updateOrganization: api.update, uploadOrgAvatar: api.upload,
}));

vi.mock("@/lib/live-member-credit-quota", () => ({ getMemberCreditQuotas: api.credits }));
const invitation = { inviteId: "one", email: "lily@example.org", invitedBy: "Robin", invitedByUserId: "me", expiresAt: "2031-01-01T00:00:00Z", status: "pending" };
const link = { linkId: "alpha-link", status: "active", expiry: "7d", usedCount: 0, maxUses: 3, orgRole: "consultant", createdBy: "Robin", createdByUserId: "me", expiresAt: "2031-01-01T00:00:00Z" };
const profile = { name: "Alpha", description: "About Alpha", avatarUrl: null };
const Wrapper = ({ children }: { children: React.ReactNode }) => <I18nProvider initialLocale="en">{children}</I18nProvider>;
const byId = screen.getByTestId;
beforeEach(() => {
  vi.resetAllMocks();
  api.org = "alpha";
  api.update.mockResolvedValue(profile);
  api.invites.mockResolvedValue({ invites: [invitation, { ...invitation, inviteId: "two", invitedBy: "Kelly", invitedByUserId: "other" }] });
  api.links.mockResolvedValue({ links: [link] });
  api.create.mockResolvedValue({ linkId: link.linkId, status: "active", linkToken: "transient-value" });
});
afterEach(cleanup);

it("filters legacy roles without offering to assign them, resets filters and navigates long rosters locally", async () => {
  api.members.mockResolvedValue({ members: Array.from({ length: 27 }, (_, i) => ({
    userId: String(i), displayName: "Member " + i, email: "p" + i + "@example.org", status: "active",
    orgRole: i === 0 ? "lead" : "consultant", joinedAt: "2026-01-01",
  })) });
  render(<MembersTab orgId="alpha" isAdmin />, { wrapper: Wrapper });
  const picker = await screen.findByTestId("org-admin-member-0-org-role");
  expect(picker).toHaveAccessibleName(/Member 0.*Project lead/);
  fireEvent.keyDown(picker, { key: "Enter" });
  const menu = await screen.findByRole("menu");
  expect(within(menu).queryByText("Project lead")).toBeNull();
  fireEvent.keyDown(menu, { key: "Escape" });
  fireEvent.change(screen.getByLabelText("Search name or email"), { target: { value: "  P0@  Member " } });
  expect(screen.getByText("1 of 27 people")).toBeVisible();
  fireEvent.change(screen.getByRole("combobox", { name: /organization role/i }), { target: { value: "lead" } });
  expect(byId("org-admin-member-0")).toBeVisible();
  fireEvent.click(screen.getByText("Clear filters"));
  fireEvent.click(screen.getByLabelText("Last page"));
  expect(byId("org-admin-member-26")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Page size"), { target: { value: "25" } });
  expect(screen.getByText("Showing 1–25 of 27")).toBeVisible();
  expect(api.members).toHaveBeenCalledTimes(1);
});

it.each([
  { locale: "zh-CN", query: "管理员 正常", search: "搜索姓名或邮箱", clear: "清除筛选", previous: "上一页", sort: "成员排序", oldest: "最早加入" },
  { locale: "en", query: "Administrator Active", search: "Search name or email", clear: "Clear filters", previous: "Previous", sort: "Sort members", oldest: "Oldest first" },
] as const)("filters by localized role and status, restores focus and sorts a short roster in $locale", async labels => {
  api.members.mockResolvedValue({ members: [
    { userId: "one", displayName: "Zoe", email: "z@example.org", orgRole: "admin", status: "active", joinedAt: "2026-03-01" },
    { userId: "two", displayName: "Amy", email: "a@example.org", orgRole: "admin", status: "suspended", joinedAt: "2026-02-01" },
    { userId: "three", displayName: "Lin", email: "l@example.org", orgRole: "consultant", status: "active", joinedAt: "2026-01-01" },
  ] });
  render(<I18nProvider initialLocale={labels.locale}><MembersTab orgId="alpha" isAdmin /></I18nProvider>);
  const list = await screen.findByTestId("org-admin-member-list");
  expect(screen.queryByRole("button", { name: labels.previous })).toBeNull();
  const search = screen.getByLabelText(labels.search);
  fireEvent.change(search, { target: { value: labels.query } });
  expect(within(list).getAllByRole("listitem")).toEqual([byId("org-admin-member-one")]);
  const clear = screen.getByRole("button", { name: labels.clear });
  clear.focus();
  fireEvent.click(clear);
  expect(search).toHaveFocus();
  expect(search).toHaveValue("");
  const oldest = screen.getByRole<HTMLOptionElement>("option", { name: labels.oldest });
  fireEvent.change(screen.getByLabelText(labels.sort), { target: { value: oldest.value } });
  expect(within(list).getAllByRole("listitem").map(row => row.dataset.testid)).toEqual([
    "org-admin-member-three", "org-admin-member-two", "org-admin-member-one",
  ]);
  expect(api.members).toHaveBeenCalledTimes(1);
});

it("blocks case-insensitive duplicate pending invitations and focuses the matching records", async () => {
  api.invites.mockResolvedValue({ invites: [invitation] });
  render(<OrgInvitesScreen />, { wrapper: Wrapper });
  await screen.findByTestId("org-admin-invite-one");
  const email = byId("org-admin-invite-email");
  fireEvent.change(email, { target: { value: "LILY@Example.org" } });
  expect(byId("org-admin-invite-submit")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Find invitation" }));
  const search = screen.getByLabelText("Search email or inviter");
  await waitFor(() => expect(search).toHaveFocus());
  expect(search).toHaveValue(invitation.email);
  expect(byId("org-admin-invite-one")).toBeVisible();
  expect(api.invite).not.toHaveBeenCalled();
});

it.each(["bad@@example.org", "a@b"])("hides empty invitation filters and validates %s on blur without moving focus back", async invalid => {
  api.invites.mockResolvedValue({ invites: [] });
  render(<OrgInvitesScreen />, { wrapper: Wrapper });
  const refresh = await screen.findByRole("button", { name: "Refresh invitations" });
  expect(screen.queryByLabelText("Search email or inviter")).toBeNull();
  expect(screen.queryByLabelText("Sort invitations")).toBeNull();
  const email = byId("org-admin-invite-email");
  email.focus();
  fireEvent.change(email, { target: { value: invalid } });
  act(() => { refresh.focus(); });
  expect(await screen.findByTestId("err-invite-email")).toBeVisible();
  expect(email).toHaveAttribute("aria-invalid", "true");
  expect(refresh).toHaveFocus();
  expect(api.invite).not.toHaveBeenCalled();
});

it("combines invitation filters, focuses invalid email and honors the server cooldown across reloads", async () => {
  api.resend.mockResolvedValue({ cooldownSec: 60, newTokenIssued: true });
  render(<OrgInvitesScreen />, { wrapper: Wrapper });
  await screen.findByTestId("org-admin-invite-one");
  fireEvent.change(byId("org-admin-invite-email"), { target: { value: "bad@@example.org" } });
  fireEvent.submit(byId("org-admin-invite-form"));
  expect(byId("org-admin-invite-email")).toHaveFocus();
  expect(api.invite).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Search email or inviter"), { target: { value: " kelly  lily " } });
  expect(screen.queryByTestId("org-admin-invite-one")).toBeNull();
  fireEvent.click(screen.getAllByText("Only mine")[0]!);
  expect(screen.getByText("No matching records")).toBeVisible();
  fireEvent.click(screen.getByText("Clear filters"));
  fireEvent.click(byId("org-admin-invite-one-revoke"));
  const cancel = byId("org-admin-invite-one-revoke-confirm-no");
  expect(cancel).toHaveFocus();
  expect(screen.queryByTestId("org-admin-invite-one-resend")).toBeNull();
  fireEvent.keyDown(cancel, { key: "Escape" });
  expect(byId("org-admin-invite-one-revoke")).toHaveFocus();
  fireEvent.click(byId("org-admin-invite-one-resend"));
  await waitFor(() => expect(api.invites).toHaveBeenCalledTimes(2));
  expect(await screen.findByTestId("org-admin-invite-one-resend")).toBeDisabled();
  expect(byId("org-admin-invite-two-resend")).toBeEnabled();
});

it("validates shared link limits on blur and retains the full-width number's limit after creation", async () => {
  render(<OrgInvitesScreen />, { wrapper: Wrapper });
  fireEvent.click(byId("org-shared-tab"));
  const input = await screen.findByTestId("org-admin-shared-link-max-uses");
  fireEvent.change(input, { target: { value: "1e3" } });
  fireEvent.blur(input);
  expect(byId("err-shared-link-max-uses")).toHaveTextContent("2,147,483,647");
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(api.create).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: "２" } });
  expect(screen.queryByTestId("err-shared-link-max-uses")).toBeNull();
  fireEvent.click(byId("org-admin-shared-link-create"));
  await screen.findByTestId("org-admin-shared-link-url");
  expect(api.create).toHaveBeenCalledTimes(1);
  expect(api.create).toHaveBeenCalledWith(expect.objectContaining({ orgId: "alpha", maxUses: 2 }));
  expect(screen.getByTestId<HTMLInputElement>("org-admin-shared-link-max-uses").value.normalize("NFKC")).toBe("2");
});

it("rejects out-of-range or exponential limits and does not revoke an old link if replacement yielded no token", async () => {
  api.links.mockResolvedValue({ links: [{ ...link, status: "pending-review" }] });
  api.create.mockResolvedValue({ status: "pending-review", linkToken: null });
  render(<OrgInvitesScreen />, { wrapper: Wrapper });
  fireEvent.click(byId("org-shared-tab"));
  const input = await screen.findByTestId("org-admin-shared-link-max-uses");
  for (const value of ["1e4", "2147483648", "-1", "1.5"]) {
    fireEvent.change(input, { target: { value } });
    fireEvent.submit(byId("org-admin-shared-link-form"));
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute("aria-invalid", "true");
  }
  expect(api.create).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByTestId("org-admin-shared-link-alpha-link-replace"));
  expect(await screen.findByTestId("org-admin-shared-link-banner")).toHaveTextContent("No usable link");
  expect(api.revoke).not.toHaveBeenCalled();
});

it("filters links by status and creator, removes the revealed secret on revoke or tenant switch", async () => {
  api.links.mockResolvedValue({ links: [link, { ...link, linkId: "other", createdBy: "Kelly", status: "exhausted" }] });
  const view = render(<OrgInvitesScreen />, { wrapper: Wrapper });
  fireEvent.click(byId("org-shared-tab"));
  const creator = await screen.findByLabelText("Search creator");
  fireEvent.change(creator, { target: { value: "  kelly  " } });
  expect(screen.queryByTestId("org-admin-shared-link-alpha-link")).toBeNull();
  fireEvent.change(screen.getByLabelText("Shared link status"), { target: { value: "active" } });
  expect(screen.getByText("No matching records")).toBeVisible();
  fireEvent.click(screen.getByText("Clear filters"));
  fireEvent.click(byId("org-admin-shared-link-create"));
  await screen.findByTestId("org-admin-shared-link-url");
  fireEvent.click(await screen.findByTestId("org-admin-shared-link-alpha-link-revoke"));
  fireEvent.click(byId("org-admin-shared-link-alpha-link-revoke-confirm-yes"));
  await waitFor(() => expect(screen.queryByTestId("org-admin-shared-link-url")).toBeNull());
  fireEvent.click(byId("org-admin-shared-link-create"));
  await screen.findByTestId("org-admin-shared-link-url");
  api.org = "beta";
  view.rerender(<OrgInvitesScreen />);
  expect(screen.queryByTestId("org-admin-shared-link-url")).toBeNull();
  await waitFor(() => expect(api.links).toHaveBeenLastCalledWith("beta"));
});

it("hides management controls and prior data on denied reads", async () => {
  api.invites.mockRejectedValue(new ApiError(403, "PROJECT_ROLE_INSUFFICIENT", {}));
  render(<OrgInvitesScreen />, { wrapper: Wrapper });
  await screen.findByTestId("denied");
  expect(screen.queryByTestId("org-admin-invite-form")).toBeNull();
  expect(screen.queryByTestId("org-admin-shared-links")).toBeNull();
});

it("retains a failed draft, retries only changed fields and restores the last saved state without a read", async () => {
  render(<OrgProfileScreen />, { wrapper: Wrapper });
  const name = await screen.findByTestId("org-admin-name-input");
  api.update.mockRejectedValueOnce(new ApiError(503, "UPSTREAM_UNAVAILABLE", {}))
    .mockResolvedValueOnce({ ...profile, name: "Edited" });
  fireEvent.change(name, { target: { value: "Edited" } });
  fireEvent.click(byId("org-admin-profile-save"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Please try again later");
  expect(name).toHaveValue("Edited");
  fireEvent.click(byId("org-admin-profile-save"));
  await screen.findByTestId("saved");
  expect(api.update).toHaveBeenLastCalledWith({ orgId: "alpha", name: "Edited" });
  fireEvent.change(name, { target: { value: "Draft" } });
  fireEvent.click(screen.getByText("Discard changes"));
  expect(name).toHaveValue("Edited");
  expect(api.update).toHaveBeenCalledTimes(3);
});

it("blocks invalid avatars and suppresses the second write if switching organizations during upload", async () => {
  let finish!: () => void;
  api.upload.mockImplementation(() => new Promise(resolve => { finish = () => resolve({ orgAvatarArtifactId: "image-alpha" }); }));
  const view = render(<OrgProfileScreen />, { wrapper: Wrapper });
  const input = await screen.findByTestId("org-admin-avatar-file-input");
  fireEvent.change(input, { target: { files: [new File(["hi"], "bad.txt", { type: "text/plain" })] } });
  expect(api.upload).not.toHaveBeenCalled();
  fireEvent.change(byId("org-admin-name-input"), { target: { value: "Unsaved draft" } });
  fireEvent.change(input, { target: { files: [new File(["img"], "photo.png", { type: "image/png" })] } });
  expect(byId("org-admin-profile-save")).toBeDisabled();
  api.org = "beta";
  api.update.mockResolvedValue({ ...profile, name: "Beta" });
  view.rerender(<OrgProfileScreen />);
  await act(async () => { finish(); });
  expect(await screen.findByTestId("org-admin-name-input")).toHaveValue("Beta");
  expect(api.update.mock.calls).toEqual([[{ orgId: "alpha" }], [{ orgId: "beta" }]]);
});

it("does not continue a pending link replacement with a different organization's session", async () => {
  let finish!: () => void;
  api.links.mockResolvedValue({ links: [{ ...link, status: "pending-review" }] });
  api.create.mockImplementation(() => new Promise(resolve => {
    finish = () => resolve({ status: "active", linkId: "other", linkToken: "secret" });
  }));
  const view = render(<OrgInvitesScreen />, { wrapper: Wrapper });
  fireEvent.click(byId("org-shared-tab"));
  fireEvent.click(await screen.findByTestId("org-admin-shared-link-alpha-link-replace"));
  api.org = "beta";
  view.rerender(<OrgInvitesScreen />);
  await act(async () => { finish(); });
  expect(api.revoke).not.toHaveBeenCalled();
  expect(screen.queryByTestId("org-admin-shared-link-url")).toBeNull();
});

it("removes a previously revealed shared link when a write reports lost access", async () => {
  render(<OrgInvitesScreen />, { wrapper: Wrapper });
  fireEvent.click(byId("org-shared-tab"));
  fireEvent.click(await screen.findByTestId("org-admin-shared-link-create"));
  await screen.findByTestId("org-admin-shared-link-url");
  api.create.mockRejectedValueOnce(new ApiError(403, "PROJECT_ROLE_INSUFFICIENT", {}));
  fireEvent.click(byId("org-admin-shared-link-create"));
  await screen.findByTestId("denied");
  expect(screen.queryByTestId("org-admin-shared-link-url")).toBeNull();
  expect(screen.queryByTestId("org-admin-shared-link-form")).toBeNull();
});

it("sorts normalized member matches locally, isolates the signed-in user and retries failed credits alone", async () => {
  const members = ["Zoe", "Alice"].map((name, i) => ({
    displayName: name, email: name+"@x.test", status: "active", orgRole: "admin", userId: i ? "me" : "other",
    joinedAt: i ? "2026-12-05" : "2025-04-15",
  }));
  api.members.mockResolvedValue({ members });
  api.credits.mockRejectedValueOnce(new Error()).mockResolvedValue({
    enterprise: true, members: [{ ...members[1], usedCredits: 8, heldCredits: 2, monthlyLimit: 10 }],
  });
  render(<MembersTab orgId="alpha" isAdmin currentUserId="me" />, { wrapper: Wrapper });
  fireEvent.click(await screen.findByText("Retry credit lookup"));
  expect(await screen.findByText("Monthly cap reached")).toBeVisible();
  expect(screen.getByText("Reserved 2")).toBeVisible();
  expect(screen.getByRole("link", {name:"Adjust quota for Alice"})).toHaveAttribute("href", expect.stringContaining("member=me"));
  fireEvent.change(screen.getByLabelText("Sort members"), { target: { value: "recent" } });
  expect(byId("org-admin-member-list").firstElementChild).toHaveTextContent("Alice");
  fireEvent.click(screen.getByText("Show only me"));
  expect(screen.queryByTestId("org-admin-member-other")).toBeNull();
  fireEvent.change(screen.getByLabelText("Search name or email"), { target: { value: "Ａｌｉｃｅ" } });
  expect(byId("org-admin-member-me")).toBeVisible();
  expect(api.members).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Refresh members"));
  await waitFor(() => expect(api.credits).toHaveBeenCalledTimes(3));
  expect(screen.getByLabelText("Search name or email")).toHaveValue("Ａｌｉｃｅ");
});

it("finds pending invitations before sending, retains input on refresh and surfaces failed deliveries", async () => {
  api.invites.mockResolvedValue({ invites: [invitation, { ...invitation, email:"b@x.test", inviteId:"failed", status:"send-failed", expiresAt:"2027-01-01" }] });
  render(<OrgInvitesScreen />, { wrapper: Wrapper });
  await screen.findByTestId("org-admin-invite-one");
  fireEvent.change(screen.getByLabelText("Sort invitations"), {target:{value:"expiry"}});
  expect(byId("org-admin-invite-list").firstElementChild).toHaveTextContent("b@x.test");
  fireEvent.change(within(screen.getByRole("tabpanel")).getByLabelText("Status"), {target:{value:"attention"}});
  expect(screen.queryByTestId("org-admin-invite-one")).toBeNull();
  fireEvent.change(byId("org-admin-invite-email"), {target:{value:"Lily@example.org"}});
  fireEvent.click(screen.getByText("Find invitation"));
  expect(screen.queryByTestId("org-admin-invite-failed")).toBeNull();
  fireEvent.click(screen.getByText("Refresh invitations"));
  expect(await screen.findByTestId("org-admin-invite-one")).toBeVisible();
  expect(byId("org-admin-invite-email")).toHaveValue("Lily@example.org");
  expect(api.invite).not.toHaveBeenCalled();
});

it("paginates shared links locally, separates their summary and refreshes server-computed statuses", async () => {
  api.links.mockResolvedValue({ links: Array.from({length:11}, (_,i)=>({...link,linkId:String(i)})) });
  render(<OrgInvitesScreen />, {wrapper:Wrapper});
  fireEvent.click(byId("org-shared-tab"));
  await screen.findByText("11 active links");
  const group = within(byId("org-admin-shared-links"));
  expect(group.getAllByText("3 uses left")).toHaveLength(10);
  fireEvent.click(group.getByRole("button", {name:"Next"}));
  expect(group.getByRole("button", {name:"Revoke link 10 created by Robin"})).toBeVisible();
  expect(api.links).toHaveBeenCalledTimes(1);
  fireEvent.click(group.getByText("Refresh link statuses"));
  await waitFor(()=>expect(api.links).toHaveBeenCalledTimes(2));
});
