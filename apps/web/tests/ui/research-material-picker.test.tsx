import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { ResearchMaterials } from "@/components/research-studio/research-materials";
vi.mock("@/lib/live-files", () => ({ listProjectArtifacts: async () => ({
  nodes: ["Market", "Other"].map(name => ({ name, artifactId: name })), cursor: null,
}) }));
function Picker() {
  const [ids, set] = useState<string[] | null>(null);
  return <ResearchMaterials projectId="sample" ids={ids} change={set} />;
}
it("selects only matching files and clears selection", async () => {
  render(<Picker />);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(await screen.findByRole("searchbox"), {target: {value: "MARK"}});
  fireEvent.click(screen.getByText("选择匹配项"));
  expect(screen.getByLabelText("Market")).toBeChecked();
  fireEvent.click(screen.getByText("取消全部选择"));
  expect(screen.getByLabelText("Market")).not.toBeChecked();
});
