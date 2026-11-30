import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ControlledSprintEntry } from "@/components/workflow/controlled-sprint-entry";
import type { WorkflowInstanceOutput } from "@/lib/workflow-runtime-api";

const mocks = vi.hoisted(() => ({ request: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/lib/api-client", () => ({ apiRequest: mocks.request }));
vi.mock("@/components/session/session-provider", () => ({ useSession: () => ({ session: { currentOrgId: "org" } }) }));
vi.mock("@/lib/live-projects", () => ({ listProjects: async () => [
  { id: "fixture-project", name: "Synthetic project" }, { id: "other-project", name: "Other project" },
] }));

function mount(projectHint?: string) {
  const output = { instanceId: "prd", output: { kind: "prd", requirements: [{ id: "R1", text: "First requirement" }] },
    file: { artifactId: "artifact", versionId: "v1", contentHash: "a".repeat(64) },
    prdApproval: { status: "approved_current" }, sprintCarryoverProjectId: projectHint,
  } as WorkflowInstanceOutput;
  return render(<ControlledSprintEntry instanceId="prd" agentId="agent" output={output} />);
}

it("keeps carryover hidden by default and for projects that do not match the server hint", async () => {
  const defaultView = mount();
  await screen.findByText("Synthetic project");
  fireEvent.change(screen.getByTestId("sprint-project"), { target: { value: "fixture-project" } });
  expect(screen.queryByLabelText("试运行 ID")).toBeNull();
  defaultView.unmount();

  mount("fixture-project");
  await screen.findByText("Other project");
  fireEvent.change(screen.getByTestId("sprint-project"), { target: { value: "other-project" } });
  expect(screen.queryByLabelText("试运行 ID")).toBeNull();
});

it("submits the precise locator only when complete for the authorized synthetic project", async () => {
  mocks.request.mockReset();
  mocks.request.mockResolvedValueOnce({
    status: "controlled_input_clear", qualification: "NOT_S067_READINESS", sourceInstanceId: "prd",
    reference: { artifactId: "artifact", versionId: "v1", contentHash: "a".repeat(64) },
    blockers: [], reason: "controlled", startsWorkflow: false, writesPlanOrTasks: false,
  }).mockResolvedValueOnce({ instanceId: "new-plan", status: "running", stateVersion: 1, definitionVersion: 2, pinnedSkills: [] });
  mount("fixture-project");
  await screen.findByText("Synthetic project");
  fireEvent.change(screen.getByTestId("sprint-project"), { target: { value: "fixture-project" } });
  for (const [key, value] of [["sprint-goal", "Controlled plan"], ["sprint-start", "2026-11-02"],
    ["sprint-end", "2026-11-06"], ["sprint-hours-R1", "3"]] as const) {
    fireEvent.change(screen.getByTestId(key), { target: { value } });
  }
  fireEvent.click(screen.getByTestId("sprint-synthetic"));
  const submit = screen.getByTestId("sprint-submit") as HTMLButtonElement;
  expect(submit.disabled).toBe(false);
  fireEvent.change(screen.getByLabelText("试运行 ID"), { target: { value: "trial" } });
  expect(submit.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Skill 版本 ID"), { target: { value: "installed" } });
  fireEvent.change(screen.getByLabelText("产物 SHA256"), { target: { value: "e".repeat(64) } });
  expect(submit.disabled).toBe(false);
  fireEvent.click(submit);
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/workflows/runs/new-plan"));
  expect(mocks.request.mock.calls[1]?.[1]).toMatchObject({ body: { input: {
    carryoverReceipt: { trialRunId: "trial", versionId: "installed", expectedSha256: "e".repeat(64) },
    start: "2026-11-02", end: "2026-11-06",
  } } });
});
