import * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AidtPrototypeConversation, AidtPrototypeEntityOutput } from "@/features/aidt/components/aidt-prototype-handoff";
import { AidtPrototypeDirectory } from "@/features/aidt/components/aidt-prototype-directory";
import { aidtAllActivePrototypeEntitiesConfirmed, archiveAidtPrototypeCard, confirmAidtPrototypeEntityHandoff, pinAidtPrototypeInputs, readAidtPrototypeEntityDraft, readAidtPrototypeInputSelection, updateAidtPrototypeCard, updateAidtPrototypeEntityDraft } from "@/features/aidt/lib/aidt-prototype-handoff";
import { readyFormalPrototypeFixture, reviewedFormalRoundFixture, storeFormalPrototypeFixture } from "../aidt-round-fixture-independent-qa";
import { StageDraft } from "@repo/contracts/aidt-stages";
import type { AidtSharedStage } from "@/features/aidt/lib/live-aidt-stages";
import type { AidtUiStageDraft } from "@/features/aidt/lib/aidt-ui-drafts";

const mocks = vi.hoisted(() => ({ create: vi.fn(), list: vi.fn(), link: vi.fn() }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({ session: { currentOrgId: "o", userId: "u", sessionToken: "token" } }) }));
vi.mock("@/lib/live-project-resources", () => ({ listProjectResources: mocks.list, linkProjectResource: mocks.link }));
vi.mock("@/lib/live-design-workbench", () => ({ createProject: mocks.create }));
vi.mock("@/features/aidt/components/aidt-prototype-version-picker", () => ({ AidtPrototypeVersionPicker: () => <div>原生版本选择器</div> }));

const empty = (): AidtUiStageDraft => ({ fields: {}, ideas: [], selectedIdeaId: "" });
const designId = "native-design";
const requestSave = vi.fn();
function prototypeSourceFixture() {
  const formal = reviewedFormalRoundFixture({ projectId: "project", sessionId: "brainstorm-prototype-test",
    source: { id: "hmw", text: "如何帮助学生比较口味？", revision: 1 }, selectedIndices: [0], ideas: [
      { title: "菜单标签", description: "并排展示各款口味。学生自行比较。" },
      { title: "试饮卡", description: "学生用卡领取小杯。再决定是否购买。" },
      { title: "选择卡", description: "给学生显示两种口味。把决定交给学生。" },
    ] });
  const source: AidtSharedStage = { projectId: "project", stageId: 4, revision: 6, sourceStageRevisions: [],
    content: { schemaVersion: 1, draft: StageDraft.parse(formal.draft) }, updatedBy: "u", updatedAt: "2026-11-22T06:00:00Z" };
  const initial = updateAidtPrototypeEntityDraft(updateAidtPrototypeCard(empty(), designId, "菜单卡"), designId,
    draft => pinAidtPrototypeInputs(draft, source, formal.selectedIds, formal.sessionId));
  return { source, formal, initial };
}

it("projects the entity discussion to the read-only inspector, confirming only from Chat", async () => {
  const messages = [
    { id: "student", role: "user", content: "我们想试一张菜单卡" },
    { id: "coach", role: "assistant", content: '草稿\n```aidt-prototype\n{"verificationQuestion":"学生能否快速区分口味？","type":"菜单卡","prototypeReference":"偽造授信","prototypeArchived":"true"}\n```' },
  ];
  function Harness() {
    const [stageDraft, setDraft] = React.useState(() => updateAidtPrototypeCard(empty(), designId, "菜单卡"));
    const shared = { designId, projectId: "project", workflow: { matchesServer: false }, stageDraft, update: setDraft, readOnly: false };
    return <><AidtPrototypeConversation {...shared} messages={messages} loading={false} running={false} requestSave={requestSave} persistDraft={async () => false} />
      <AidtPrototypeEntityOutput {...shared} presentationOnly /><output data-testid="stage">{JSON.stringify(stageDraft)}</output></>;
  }
  render(<Harness />);
  const inspector = screen.getByRole("region", { name: "当前原型产物" });
  await within(inspector).findByText("学生能否快速区分口味？");
  expect(within(inspector).queryByRole("textbox")).toBeNull();
  expect(within(inspector).queryByRole("button", { name: /确认/ })).toBeNull();
  expect(requestSave).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole("region", { name: "原型对话操作" })).getByRole("button", { name: "保存原型草稿" }));
  const draft = readAidtPrototypeEntityDraft(JSON.parse(screen.getByTestId("stage").textContent!), designId);
  expect(draft?.fields.verificationQuestion).toBe("学生能否快速区分口味？");
  expect(draft?.fields.verificationQuestionConfirmed).toBeUndefined();
  expect(draft?.fields.prototypeReference).toBeUndefined();
  expect(draft?.fields.prototypeArchived).toBeUndefined();
  expect(requestSave).toHaveBeenCalledOnce();
});

it("shows the exact selected Stage 4 source and waits for all seven inputs before showing question confirmation", async () => {
  const { source, initial } = prototypeSourceFixture();
  const turns = [
    "验证问题：学生能否快速区分口味？", "测试前看法：并排阅读可能更快。", "已有依据：只有小组猜测。", "验证范围：只测试理解。",
    "原型形式：菜单卡", "使用情境：午休点餐", "可观察的任务：比较两种口味后做选择",
  ].map((content, index) => ({ id: String(index), role: "user", content }));
  const saved = vi.fn();
  function Harness({ count }: { count: number }) {
    const [stageDraft, setDraft] = React.useState(initial);
    return <><AidtPrototypeConversation projectId="project" designId={designId} workflow={{ ideas: source, matchesServer: true }} stageDraft={stageDraft}
      update={setDraft} readOnly={false} messages={turns.slice(0, count)} loading={false} running={false} requestSave={saved} persistDraft={async () => false} />
      <output data-testid="prototype-stage">{JSON.stringify(stageDraft)}</output></>;
  }
  const { rerender } = render(<Harness count={6} />);
  const inputs = within(screen.getByTestId("aidt-prototype-chat-ideas"));
  expect(inputs.getByText("固定引用第 4 步 V6")).toBeInTheDocument();
  expect(inputs.getByText("菜单标签")).toBeInTheDocument();
  expect(inputs.getByRole("link", { name: "查看已确认来源列表" })).toHaveAttribute("href", expect.stringContaining("entityRevision=6"));
  const actions = within(screen.getByRole("region", { name: "原型对话操作" }));
  fireEvent.click(await actions.findByRole("button", { name: "保存原型草稿" }));
  expect(actions.queryByRole("button", { name: "确认验证问题" })).toBeNull();
  expect(actions.queryByRole("button", { name: "确认本原型" })).toBeNull();
  rerender(<Harness count={7} />);
  fireEvent.click(await actions.findByRole("button", { name: "确认验证问题" }));
  const draft = readAidtPrototypeEntityDraft(JSON.parse(screen.getByTestId("prototype-stage").textContent!), designId);
  expect(draft?.fields.task).toBe("比较两种口味后做选择");
  expect(draft?.fields.verificationQuestionConfirmed).toBe("true");
  expect(actions.queryByRole("button", { name: "确认本原型" })).toBeNull();
  expect(saved).toHaveBeenCalledTimes(2);
});

it("keeps manual preparation edits after applying Chat, reopening, and saving a later Chat field", async () => {
  const question = "学生能否快速区分口味？";
  const revisedQuestion = "学生能否辨认含糖和无糖的标识？";
  const { draft, sourceStage } = readyFormalPrototypeFixture({ projectId: "project", designId, sourceRevision: 6,
    fields: { verificationQuestion: question, beforeTestBelief: "并排阅读可能更快。", verificationBasis: "只有小组猜测。",
      verificationLimits: "只测试理解。", type: "菜单卡", situation: "午休点餐", task: "比较两种口味后做选择" },
    reference: { designId, versionId: "v1", designName: "菜单卡", seq: 1, summary: "学生稿", source: "user",
      createdAt: "2026-11-16T00:00:00.000Z", frameCount: 1, generatedFrameCount: 1 } });
  const initial = storeFormalPrototypeFixture(empty(), designId, {
    ...draft, fields: { ...draft.fields, verificationQuestionConfirmed: "", verificationQuestionConfirmation: "" },
  });
  const messages = [`验证问题：${question}`, "用户接触点：收银台"].map((content, index) =>
    ({ id: String(index), role: "user", content }));
  let saved = initial;
  function Harness({ initialStage, turns }: { initialStage: AidtUiStageDraft; turns: typeof messages }) {
    const [stageDraft, update] = React.useState(initialStage);
    return <><AidtPrototypeConversation projectId="project" designId={designId} workflow={{ ideas: sourceStage, matchesServer: true }} stageDraft={stageDraft}
      update={update} readOnly={false} messages={turns} loading={false} running={false} requestSave={() => {}} persistDraft={async () => false} />
      <AidtPrototypeEntityOutput projectId="project" designId={designId} workflow={{ ideas: sourceStage, matchesServer: true }} stageDraft={stageDraft}
        update={update} readOnly={false} presentationOnly />
      <output data-testid="prototype-stage">{JSON.stringify(stageDraft)}</output></>;
  }
  const saveFromPage = () => {
    saved = JSON.parse(screen.getByTestId("prototype-stage").textContent!);
    return readAidtPrototypeEntityDraft(saved, designId)!.fields;
  };
  function openManualFields() {
    fireEvent.click(screen.getByText("验证问题与制作说明", { selector: "summary" }));
  }
  const page = render(<Harness initialStage={initial} turns={messages} />);
  fireEvent.click(await screen.findByRole("button", { name: "确认验证问题" }));
  expect(saveFromPage().touchpoints).toBe("收银台");
  openManualFields();
  fireEvent.change(screen.getByLabelText("通过这次制作原型，你最想知道什么？"), { target: { value: revisedQuestion } });
  fireEvent.change(screen.getByLabelText("用户接触点"), { target: { value: "自助取餐柜" } });
  fireEvent.click(screen.getByRole("button", { name: "确认验证问题" }));
  expect(saveFromPage()).toMatchObject({ verificationQuestion: revisedQuestion, verificationQuestionConfirmed: "true", touchpoints: "自助取餐柜" });
  page.unmount();

  const hydrated = messages.map(message => ({ ...message, id: `persisted-${message.id}` }));
  const reopened = render(<Harness initialStage={saved} turns={hydrated} />);
  expect(within(screen.getByRole("region", { name: "当前原型产物" })).getByText(revisedQuestion)).toBeVisible();
  expect(screen.queryByRole("button", { name: "保存原型草稿" })).toBeNull();
  reopened.rerender(<Harness initialStage={saved} turns={[...hydrated, { id: "2", role: "user", content: "制作要求：标签可以手写" }]} />);
  fireEvent.click(await screen.findByRole("button", { name: "保存原型草稿" }));
  expect(saveFromPage()).toMatchObject({ verificationQuestion: revisedQuestion, touchpoints: "自助取餐柜", requirements: "标签可以手写" });
});

it("preserves the historical source link and sends the current revision when explicitly adopting a new source", () => {
  const { source, formal, initial } = prototypeSourceFixture();
  const latest = { ...source, revision: 8 };
  const local = updateAidtPrototypeEntityDraft(initial, designId, current => ({
    ...current, fields: { ...current.fields, situation: "尚未保存的使用情境" },
  }));
  const persistDraft = vi.fn(async (_change: (old: AidtUiStageDraft) => AidtUiStageDraft, _revision?: number) => true);
  render(<AidtPrototypeConversation projectId="project" designId={designId} workflow={{ ideas: latest, matchesServer: true }} stageDraft={local}
    update={() => {}} readOnly={false} messages={[]} loading={false} running={false} requestSave={() => {}} persistDraft={persistDraft} />);
  expect(screen.getByRole("link", { name: "查看已确认来源列表" })).toHaveAttribute("href", expect.stringContaining("entityRevision=6"));
  expect(screen.queryByRole("button", { name: "确认本原型" })).toBeNull();
  expect(screen.queryByRole("link", { name: "打开 Design 工作台" })).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: "去采用当前点子" }));
  fireEvent.change(screen.getByRole("combobox", { name: "已确认 Ideation 列表" }), { target: { value: formal.sessionId } });
  fireEvent.click(screen.getByRole("checkbox", { name: "菜单标签" }));
  fireEvent.click(screen.getByRole("button", { name: "采用所选列表点子" }));
  expect(persistDraft.mock.lastCall?.[1]).toBe(8);
  const selectedDraft = persistDraft.mock.lastCall![0](initial);
  expect(readAidtPrototypeEntityDraft(selectedDraft, designId)?.fields.situation).toBe("尚未保存的使用情境");
  expect(readAidtPrototypeInputSelection(readAidtPrototypeEntityDraft(selectedDraft, designId)!)).toMatchObject({ revision: 8, ideaIds: formal.selectedIds });
  expect(readAidtPrototypeInputSelection(readAidtPrototypeEntityDraft(initial, designId)!)).toMatchObject({ revision: 6 });
});

it("requires every active prototype to have a matching persisted confirmation and preserves archived drafts", () => {
  const makeReady = (id: string) => readyFormalPrototypeFixture({ projectId: "project", designId: id, sourceRevision: 1,
    fields: { verificationQuestion: "能否区分口味？", beforeTestBelief: "可能可以", verificationBasis: "暂无材料", verificationLimits: "静态图", type: "菜单卡", situation: "午休", task: "选择口味" },
    reference: { designId: id, versionId: "v1", designName: id, seq: 1, summary: "学生稿", source: "user", createdAt: "2026-11-16T00:00:00.000Z", frameCount: 1, generatedFrameCount: 1 } }).draft;
  const one = confirmAidtPrototypeEntityHandoff(storeFormalPrototypeFixture(empty(), "A", makeReady("A")), "A");
  const incomplete = updateAidtPrototypeCard(one, "B", "第二张卡");
  expect(aidtAllActivePrototypeEntitiesConfirmed(incomplete)).toBe(false);
  const complete = confirmAidtPrototypeEntityHandoff(storeFormalPrototypeFixture(incomplete, "B", makeReady("B")), "B");
  expect(aidtAllActivePrototypeEntitiesConfirmed(complete)).toBe(true);
  const archived = archiveAidtPrototypeCard(complete, "B");
  expect(aidtAllActivePrototypeEntitiesConfirmed(archived)).toBe(false);
  expect(aidtAllActivePrototypeEntitiesConfirmed(confirmAidtPrototypeEntityHandoff(archived, "A"))).toBe(true);
  expect(readAidtPrototypeEntityDraft(archived, "B")?.fields.verificationQuestion).toBe("能否区分口味？");
});

it("saves card create, rename and archive while retaining the native Design relationship", async () => {
  const resources: { id: string; kind: string; title: string }[] = [];
  mocks.list.mockImplementation(async () => ({ items: [...resources] }));
  mocks.create.mockResolvedValue({ project: { id: designId } });
  mocks.link.mockImplementation(async () => { resources.push({ id: designId, kind: "design", title: "菜单卡" }); });
  const formal = reviewedFormalRoundFixture({ projectId: "project", sessionId: "brainstorm-native-card-source", source: { id: "hmw-create", text: "如何帮助学生比较口味？", revision: 1 }, selectedIndices: [0], ideas: [
    { title: "菜单标签", description: "标注各款口味。学生并排比较。" }, { title: "比较卡", description: "纸卡列出配料。学生按需选择。" }, { title: "领取图", description: "图标展示路线。学生沿线领取。" },
  ] });
  const sourceIdeas: AidtSharedStage = { projectId: "project", stageId: 4, revision: 8, content: { schemaVersion: 1, draft: StageDraft.parse(formal.draft) }, sourceStageRevisions: [], updatedBy: "u", updatedAt: "2026-11-22T06:00:00Z" };
  function Harness() {
    const [draft, setDraft] = React.useState(empty);
    return <AidtPrototypeDirectory projectId="project" canWrite draft={draft} sourceIdeas={sourceIdeas} ideaRevision="8" saveDraft={async change => { setDraft(change); return true; }} />;
  }
  render(<Harness />);
  fireEvent.click(screen.getByTestId("aidt-new-entity-card"));
  fireEvent.change(screen.getByLabelText("原型名称"), { target: { value: "菜单卡" } });
  expect(screen.getByRole("button", { name: "创建原型" })).toBeDisabled();
  fireEvent.change(screen.getByRole("combobox", { name: "已确认 Ideation 列表" }), { target: { value: formal.sessionId } });
  fireEvent.click(screen.getByRole("checkbox", { name: "菜单标签" }));
  fireEvent.click(screen.getByRole("button", { name: "创建原型" }));
  expect(await screen.findByRole("link", { name: "菜单卡" })).toHaveAttribute("href", expect.stringContaining("ideaRevision=8"));
  expect(mocks.link).toHaveBeenCalledWith({ projectId: "project", kind: "design", resourceId: designId });
  fireEvent.click(screen.getByRole("button", { name: "编辑原型 菜单卡" }));
  fireEvent.change(screen.getByLabelText("原型名称"), { target: { value: "饮品对比卡" } });
  fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
  await screen.findByRole("link", { name: "饮品对比卡" });
  fireEvent.click(screen.getByRole("button", { name: "删除原型 饮品对比卡" }));
  fireEvent.click(screen.getByRole("button", { name: "确认删除" }));
  await waitFor(() => expect(screen.queryByRole("link", { name: "饮品对比卡" })).toBeNull());
  expect(resources).toHaveLength(1);
});
