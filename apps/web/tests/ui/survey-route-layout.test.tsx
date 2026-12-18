import type { ReactNode } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SurveyPage from "@/app/studio/survey/page";
import SurveyLayout from "@/app/studio/survey/layout";
import SurveyImportPage from "@/app/studio/survey/[surveyId]/import/page";
import SurveyWorkflowPage from "@/app/studio/survey/[surveyId]/page";
import SurveyTemplateEditorPage from "@/app/studio/survey/templates/[templateId]/page";
import { encodeSurveyCreationDraft } from "@/lib/survey/creation-draft";

const request = vi.hoisted(()=>vi.fn());
const redirect = vi.hoisted(()=>vi.fn());
vi.mock("@/lib/survey/runtime-client", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/survey/runtime-client")>(),
  surveyRequest: request,
}));
vi.mock("@/components/shell/app-shell",()=>({AppShell:({children,left}:{children:ReactNode;left:ReactNode})=><div data-testid="shared-app-shell"><aside>{left}</aside>{children}</div>}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/studio/survey",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  redirect,
}));

afterEach(()=>{cleanup();request.mockReset();redirect.mockReset();});

describe("Survey route layout", () => {
  it.each([["modules", "question"], ["reports", "report"]])("%s 入口加载真实模板库", async (tab, kind) => {
    request.mockRejectedValueOnce(new Error("模板读取失败"));
    render(<SurveyPage searchParams={{tab}} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("模板读取失败");
    expect(request).toHaveBeenCalledWith("/surveys/templates", { query: { kind } });
    expect(screen.queryByTestId("survey-resource-library")).not.toBeInTheDocument();
  });

  it("默认列表路由请求持久问卷，失败时不回退模拟数据", async()=>{
    request.mockRejectedValueOnce(new Error("无权读取问卷"));
    render(<SurveyPage searchParams={{}}/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("无权读取问卷");
    expect(request).toHaveBeenCalledWith("/surveys");
    expect(screen.queryByTestId("survey-resource-library")).not.toBeInTheDocument();
    expect(screen.queryByRole("link",{name:/打开问卷/})).not.toBeInTheDocument();
  });
  it("keeps AI mode and project when resolving a saved import link", () => {
    render(<SurveyWorkflowPage params={{surveyId:"saved"}} searchParams={{step:"import", mode:"ai", projectId:"project-1"}} />);
    expect(redirect).toHaveBeenCalledWith("/studio/survey/saved/import?mode=ai&projectId=project-1");
    const page = SurveyImportPage({params:{surveyId:"saved"}, searchParams:{projectId:"project-1", mode:"ai"}});
    expect(page.props).toMatchObject({surveyId:"saved", initialStep:"import", creationMode:"ai", projectId:"project-1"});
  });
  it("旧步骤链接跳转到持久路由并保留项目上下文", ()=>{
    render(<SurveyWorkflowPage params={{surveyId:"real-id"}} searchParams={{step:"responses",projectId:"project-1",draft:encodeSurveyCreationDraft({name:"不应显示",tags:[],sourceModuleId:"strategy"})}}/>);
    expect(redirect).toHaveBeenCalledWith("/studio/survey/real-id/responses?projectId=project-1");
    expect(request).not.toHaveBeenCalled();
  });
  it("通过路由布局保留共用外壳和页面内容，不再显示 Survey 二级菜单", () => {
    render(<SurveyLayout><div data-testid="survey-route-child">问卷列表内容</div></SurveyLayout>);

    expect(screen.getByTestId("shared-app-shell")).toBeInTheDocument();
    expect(screen.queryByTestId("survey-section-nav")).not.toBeInTheDocument();
    expect(screen.getByTestId("survey-route-child")).toBeInTheDocument();
  });

  it("正式路由忽略 preview 后门并跳转到三步设计页", () => {
    render(<SurveyWorkflowPage
      params={{ surveyId: "sv-1" }}
      searchParams={{ preview: "1", step: "design", draft: encodeSurveyCreationDraft({ name: "不应使用", tags: [], sourceModuleId: "strategy" }) }}
    />);

    expect(redirect).toHaveBeenCalledWith("/studio/survey/sv-1/design");
    expect(screen.queryByTestId("survey-workflow-steps")).not.toBeInTheDocument();
  });

  it("新问卷即使带 preview 也进入真实工作台而不是五步模拟页", () => {
    render(<SurveyWorkflowPage
      params={{ surveyId: "new" }}
      searchParams={{ preview: "1", step: "design", draft: encodeSurveyCreationDraft({ name: "战略调查", tags: ["治理"], sourceModuleId: "strategy" }) }}
    />);

    expect(screen.getByLabelText("问卷名称")).toHaveValue("未命名问卷");
    expect(screen.getByRole("navigation", { name: "问卷工作流" }).querySelectorAll("button")).toHaveLength(4);
    expect(screen.getByRole("button", { name: "4. 分析与报告" })).toBeVisible();
    expect(screen.queryByTestId("survey-workflow-steps")).not.toBeInTheDocument();
  });

  it("列表路由忽略 preview 后门并继续读取持久问卷", async () => {
    request.mockRejectedValueOnce(new Error("持久问卷读取失败"));
    render(<SurveyPage searchParams={{ preview: "1" }} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("持久问卷读取失败");
    expect(request).toHaveBeenCalledWith("/surveys");
    expect(screen.queryByTestId("survey-resource-library")).not.toBeInTheDocument();
  });

  it("报告模板路由忽略 preview 后门并读取真实模板", async () => {
    request.mockRejectedValueOnce(new Error("真实模板读取失败"));
    render(<SurveyTemplateEditorPage params={{ templateId: "template-1" }} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("真实模板读取失败");
    expect(request).toHaveBeenCalledWith("/surveys/templates/template-1");
    expect(screen.queryByTestId("survey-template-editor")).not.toBeInTheDocument();
  });
});
