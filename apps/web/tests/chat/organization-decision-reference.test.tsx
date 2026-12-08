import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OrganizationDecisionReference, OrganizationDecisionReferenceProvider } from "@/components/chat/organization-decision-reference";
import { fetchOrgKnowledge, type OrgKnowledge } from "@/lib/knowledge-graph-api";
import { ApiError } from "@/lib/api-client";
import { I18nProvider } from "@/lib/i18n/provider";
import { PersonalDecisionDraft } from "@/components/chat/personal-decision-draft";

vi.mock("@/lib/knowledge-graph-api", () => ({ fetchOrgKnowledge: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

function knowledge(id = "orgA", overrides: Partial<OrgKnowledge["claims"][number]> = {}): OrgKnowledge {
  const scope = { kind: "org", id } as const;
  return { scope, revision: 1, edges: [], objects: [], claims: [{
    id: "record1", scope, kind: "fact", statement: "Only this organization’s record", status: "accepted",
    triState: "confirmed", confidence: 1, createdBy: "human", reviewedBy: "member", supersedesClaimId: null,
    derivedFromClaimId: null, aboutObjectIds: [], supportingCount: 0, contradictingCount: 0, createdAt: "2026-12-07T01:00:00Z",
    ...overrides,
  }] };
}

function ReferenceStatus() {
  const reference = React.useContext(OrganizationDecisionReference);
  return <button type="button" onClick={reference?.retry}>
    {reference?.result.status === "ready" ? reference.result.statement : reference?.result.status ?? "no reference"}
  </button>;
}

it("aborts an old membership request and discards its late content", async () => {
  let complete: (data: OrgKnowledge) => void = () => {};
  vi.mocked(fetchOrgKnowledge)
    .mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }))
    .mockResolvedValueOnce(knowledge("orgB", { statement: "Second organization" }));

  const show = (userId: string, orgId: string) => (
    <OrganizationDecisionReferenceProvider claimId="record1" orgId={orgId} userId={userId}>
      <ReferenceStatus />
    </OrganizationDecisionReferenceProvider>
  );
  const view = render(show("userA", "orgA"));
  const signal = vi.mocked(fetchOrgKnowledge).mock.calls[0]?.[0];
  view.rerender(show("userB", "orgB"));
  expect(signal?.aborted).toBe(true);
  await act(async () => complete(knowledge()));
  expect(await screen.findByRole("button", { name: "Second organization" })).toBeVisible();
  expect(screen.queryByText(/Only this organization/)).toBeNull();
});

it("retries a failed read but cannot revive an expired record", async () => {
  vi.mocked(fetchOrgKnowledge)
    .mockRejectedValueOnce(new ApiError(503, null, null))
    .mockResolvedValueOnce(knowledge("orgA", { expired: true }));
  render(<OrganizationDecisionReferenceProvider claimId="record1" orgId="orgA" userId="userA">
    <ReferenceStatus />
  </OrganizationDecisionReferenceProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "failed" }));
  expect(await screen.findByRole("button", { name: "unavailable" })).toBeVisible();
});

it("lets the user explicitly insert a currently visible reference into an editable question", async () => {
  vi.mocked(fetchOrgKnowledge).mockResolvedValueOnce(knowledge());
  const onDraft = vi.fn();
  render(<I18nProvider initialLocale="en">
    <OrganizationDecisionReferenceProvider claimId="record1" orgId="orgA" userId="userA">
      <PersonalDecisionDraft disabled={false} inputDraft="" onDraft={onDraft} focusComposer={() => {}} />
    </OrganizationDecisionReferenceProvider>
  </I18nProvider>);
  expect(await screen.findByRole("link", { name: "Open record" })).toHaveAttribute("href", "/brain?tab=organization&claim=record1");
  fireEvent.click(screen.getByRole("button", { name: "Help me decide" }));
  const question = screen.getByLabelText("What are you deciding?");
  expect(question).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "Start my question from this entry" }));
  expect(question).toHaveValue("How should this organization knowledge inform my choice? Only this organization’s record");
  expect(onDraft).not.toHaveBeenCalled();
});
