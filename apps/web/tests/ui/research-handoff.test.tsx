import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ReportHandoff } from "@/components/research-studio/report-handoff";
import { buildResearchDeck, reportSlides } from "@/lib/research-slides";
import { createTask } from "@/lib/live-tasks";

vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({session:{userId:"me"}}) }));
vi.mock("@/lib/live-tasks", () => ({createTask: vi.fn()}));

const report = {title:"咨询", summary:"概览", sections:[{title:"流程",sectionId:"s",body:"核对".repeat(180)+"[1](#research-reference-1)"}], references:[{number:1,title:"资料",url:"https://example.org"}]};
it("exports real OOXML with paginated chapters and references", async () => {
  const pages = reportSlides(report);
  expect(pages.length).toBeGreaterThan(3);
  expect(pages.map(page=>page.body).join("").replaceAll("\n","")).toContain("核对".repeat(180)+"[1]");
  expect(pages.at(-1)?.body).toContain("https://example.org");
  const deck = await buildResearchDeck(report);
  const bytes = await deck.write({outputType:"arraybuffer"}) as ArrayBuffer;
  expect([...new Uint8Array(bytes).slice(0,2)]).toEqual([80,75]);
}, 30000);
it("only creates a task by explicit confirmation within a project", async () => {
  const view = render(<ReportHandoff report={report} projectId={null}/>);
  expect(screen.queryByText("添加项目待办")).toBeNull();
  view.rerender(<ReportHandoff report={report} projectId="p"/>);
  fireEvent.click(screen.getByText("添加项目待办"));
  expect(screen.getByText("创建并指派给我")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("输入下一步行动"), {target:{value:"复核条款"}});
  expect(createTask).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("创建并指派给我"));
  await screen.findByText("已添加到我的项目待办");
  expect(createTask).toHaveBeenCalledWith({title:"复核条款",ownerUserId:"me",projectId:"p"});
});
