import * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AIDT_BRAINSTORM_METHODS, AIDT_BRAINSTORM_METHOD_GUIDES, AIDT_BRAINSTORM_PREFIX, AIDT_GUIDED_BRAINSTORM_METHOD, aidtBrainstormRoundCompletionKey, readAidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { AIDT_STEPS } from "@/features/aidt/lib/project-aidt";
import { AidtBrainstormDirectory, AidtBrainstormOutput } from "@/features/aidt/components/aidt-brainstorm";
import { AidtEntityCardDirectory } from "@/features/aidt/components/aidt-entity-card";
import type { AidtSharedStage } from "@/features/aidt/lib/live-aidt-stages";
import { AidtIdeaDirectory } from "@/features/aidt/components/aidt-idea-directory";
import { AidtIdeaHandoff } from "@/features/aidt/components/aidt-idea-handoff";
import { AidtStageOutput } from "@/features/aidt/components/aidt-stage-output";
import { archiveAidtIdea, createAidtIdea, invalidateAidtIdeaSheets, readAidtIdeaDirectory, readAidtIdeaHandoff } from "@/features/aidt/lib/aidt-idea-handoff";
import { emptyAidtUiDrafts } from "@/features/aidt/lib/aidt-ui-drafts";
import { completed, empty, projectId } from "../aidt-round-fixture-independent-qa";

const ids = ["menu", "comparison", "samples"];
const hmw = { revision: 7, id: "hmw-1", text: "我们如何帮助学生看懂新品口味？" };
const ideaImage = (id: string, projectId = "project-1") => JSON.stringify({
  projectId, runId: `run-${id}`, artifactId: `artifact-${id}`, versionId: "version-1",
  name: "图.png", mime: "image/png", sha256: "a".repeat(64), bytes: 100,
});

function draftFixture() {
  const draft = emptyAidtUiDrafts()[4]!;
  return {
    ...draft,
    ideas: ids.map((id, index) => ({ id, title: ["菜单标签", "对比卡", "试饮"][index]!, description: "显示三种口味。方便快速比较。" })),
    fields: {
      ...Object.fromEntries(ids.map(id => [`ideaFile:${id}`, ideaImage(id)])),
      ideaHmwSource: JSON.stringify(hmw),
      ideaClassificationConfirmed: "true",
      ideaSheetIds: JSON.stringify(ids),
      ideaHandoffIds: JSON.stringify(ids.slice(0, 2)),
    },
  };
}

it("creates a named tagged brainstorm card and keeps its saved route after rename", async () => {
  const definition = { stageId: 3, revision: 7, content: { draft: { fields: {
    ["definitionHmw:" + hmw.id]: JSON.stringify({ id: hmw.id, text: hmw.text, confirmed: true, archived: false, cardIds: [], personaIds: [], rationale: "" }),
  } } } } as AidtSharedStage;
  const opened: string[] = [];
  function Harness() {
    const [draft, setDraft] = React.useState(() => emptyAidtUiDrafts()[4]!);
    const save = async (change: (current: typeof draft) => typeof draft) => { setDraft(change); return true; };
    return <AidtEntityCardDirectory draft={draft}>
      <AidtBrainstormDirectory definition={definition} draft={draft} readOnly={false}
        href={id => `/aidt/p?step=4&entity=${id}`} onOpen={id => opened.push(id)} saveDraft={save} />
    </AidtEntityCardDirectory>;
  }
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "新建卡片" }));
  const creation = within(await screen.findByRole("dialog", { name: "新建头脑风暴" }));
  fireEvent.change(creation.getByRole("textbox", { name: "场次名称" }), { target: { value: "午休场次" } });
  fireEvent.change(creation.getByRole("textbox", { name: "添加标签" }), { target: { value: "校园" } });
  fireEvent.change(creation.getByRole("combobox", { name: "HMW" }), { target: { value: hmw.id } });
  fireEvent.change(creation.getByRole("combobox", { name: "发散方法" }), { target: { value: "reverse" } });
  fireEvent.click(creation.getByRole("button", { name: "开始头脑风暴" }));
  const link = await screen.findByRole("link", { name: "打开「午休场次」对话" });
  expect(link.getAttribute("href")).toBe(`/aidt/p?step=4&entity=${opened[0]}`);
  expect(within(screen.getByRole("region", { name: "筛选卡片标签" })).getByTestId("aidt-card-tag-校园")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "编辑 午休场次" }));
  const edit = within(await screen.findByRole("dialog", { name: "编辑头脑风暴" }));
  fireEvent.change(edit.getByRole("textbox", { name: "场次名称" }), { target: { value: "午休第二轮" } });
  fireEvent.change(edit.getByRole("textbox", { name: "添加标签" }), { target: { value: "观察" } });
  fireEvent.click(edit.getByRole("button", { name: "保存名称" }));
  await screen.findByTestId("aidt-card-tag-观察");
  expect((await screen.findByRole("link", { name: "打开「午休第二轮」对话" })).getAttribute("href")).toBe(link.getAttribute("href"));
  fireEvent.click(screen.getByRole("button", { name: "删除 午休第二轮" }));
  const removal = within(await screen.findByRole("dialog", { name: "删除头脑风暴" }));
  fireEvent.click(removal.getByRole("button", { name: "确认删除" }));
  await waitFor(() => expect(screen.queryByRole("link", { name: "打开「午休第二轮」对话" })).toBeNull());
  expect(screen.getByText("已删除场次（1）")).toBeInTheDocument();
});

it("defaults to guided ideation while offering the six prior methods and their starting guides", () => {
  const definition = { stageId: 3, revision: 7, content: { draft: { fields: {
    ["definitionHmw:" + hmw.id]: JSON.stringify({ id: hmw.id, text: hmw.text, confirmed: true, archived: false, cardIds: [], personaIds: [], rationale: "" }),
  } } } } as AidtSharedStage;
  render(<AidtBrainstormDirectory definition={definition} draft={emptyAidtUiDrafts()[4]!} readOnly={false}
    href={id => id} onOpen={() => {}} saveDraft={async () => true} />);
  fireEvent.click(screen.getByRole("button", { name: "新建卡片" }));
  const dialog = within(screen.getByRole("dialog", { name: "新建头脑风暴" }));
  const method = dialog.getByRole("combobox", { name: "发散方法" });
  expect(method).toHaveValue(AIDT_GUIDED_BRAINSTORM_METHOD);
  expect(dialog.getByTestId("aidt-brainstorm-method-guide")).toHaveTextContent(AIDT_BRAINSTORM_METHOD_GUIDES[AIDT_GUIDED_BRAINSTORM_METHOD].description);
  expect(dialog.getByRole("button", { name: "开始头脑风暴" })).toBeDisabled();
  fireEvent.change(dialog.getByRole("textbox", { name: "场次名称" }), { target: { value: "学生选择的方法" } });
  fireEvent.change(dialog.getByRole("combobox", { name: "HMW" }), { target: { value: hmw.id } });
  expect(dialog.getByRole("button", { name: "开始头脑风暴" })).toBeEnabled();
  expect(Object.keys(AIDT_BRAINSTORM_METHODS)).toEqual([AIDT_GUIDED_BRAINSTORM_METHOD, "free", "reverse", "scamper", "analogy", "role", "brainwriting"]);
  expect(within(method).getAllByRole("option")).toHaveLength(7);
  for (const key of Object.keys(AIDT_BRAINSTORM_METHODS) as (keyof typeof AIDT_BRAINSTORM_METHODS)[]) {
    fireEvent.change(method, { target: { value: key } });
    expect(dialog.getByTestId("aidt-brainstorm-method-guide")).toHaveTextContent(AIDT_BRAINSTORM_METHOD_GUIDES[key].description);
    expect(dialog.getByTestId("aidt-brainstorm-method-guide")).toHaveTextContent(AIDT_BRAINSTORM_METHOD_GUIDES[key].startPrompt);
    expect(dialog.getByRole("spinbutton", { name: "希望探索的点子数" })).toBeEnabled();
    expect(dialog.getByRole("spinbutton", { name: "希望探索的点子数" })).toHaveValue(5);
    expect(dialog.getByRole("button", { name: "开始头脑风暴" })).toBeEnabled();
  }
});

it("offers the latest confirmed HMW for new guided rounds even when a historical route is open", async () => {
  const makeDefinition = (id: string, text: string, revision: number) => ({ stageId: 3, revision, content: { draft: { fields: {
    ["definitionHmw:" + id]: JSON.stringify({ id, text, confirmed: true, archived: false, cardIds: [], personaIds: [], rationale: "" }),
  } } } } as AidtSharedStage);
  const historic = makeDefinition("archived-hmw", "上一轮 HMW？", 3);
  const current = makeDefinition("current-hmw", "本轮 HMW？", 4);
  const revisions: (number | "saved" | undefined)[] = [];
  render(<AidtBrainstormDirectory definition={historic} currentDefinition={current} draft={emptyAidtUiDrafts()[4]!} readOnly={false}
    href={id => id} onOpen={() => {}} saveDraft={async (_change, revision) => { revisions.push(revision); return true; }} />);
  fireEvent.click(screen.getByRole("button", { name: "新建卡片" }));
  const dialog = within(screen.getByRole("dialog", { name: "新建头脑风暴" }));
  const method = dialog.getByRole("combobox", { name: "发散方法" });
  const source = dialog.getByRole("combobox", { name: "HMW" });
  expect(within(source).getByRole("option", { name: "本轮 HMW？" })).toBeInTheDocument();
  expect(within(source).queryByRole("option", { name: "上一轮 HMW？" })).not.toBeInTheDocument();
  fireEvent.change(method, { target: { value: "reverse" } });
  expect(within(source).getByRole("option", { name: "上一轮 HMW？" })).toBeInTheDocument();
  fireEvent.change(method, { target: { value: AIDT_GUIDED_BRAINSTORM_METHOD } });
  fireEvent.change(dialog.getByRole("textbox", { name: "场次名称" }), { target: { value: "新一轮" } });
  fireEvent.change(source, { target: { value: "current-hmw" } });
  fireEvent.click(dialog.getByRole("button", { name: "开始头脑风暴" }));
  await waitFor(() => expect(revisions).toEqual([4]));
});

it("shows the frozen guided description and identifies its separate current editor", () => {
  const { draft, ids: [winner, , variant], sessionId } = completed(empty(), "a");
  const sessionKey = AIDT_BRAINSTORM_PREFIX + sessionId;
  const completionKey = aidtBrainstormRoundCompletionKey(sessionId);
  const snapshot = JSON.parse(draft.fields[completionKey]!);
  const fields = { ...draft.fields,
    [sessionKey]: JSON.stringify({ ...readAidtBrainstorm(draft.fields, sessionId), method: AIDT_GUIDED_BRAINSTORM_METHOD,
      guided: { phase: "selecting", seedIdeaId: winner, dimension: "C", variants: [{ ideaId: variant, dimension: "C" }] } }),
    [completionKey]: JSON.stringify({ ...snapshot, method: AIDT_GUIDED_BRAINSTORM_METHOD,
      sheets: snapshot.sheets.filter((sheet: { id: string }) => sheet.id === winner) }),
  };
  const current = { ...draft, fields, ideas: draft.ideas.map(idea => idea.id === winner ? { ...idea, title: "更新后的描述单" } : idea) };
  render(<AidtBrainstormOutput projectId={projectId} session={readAidtBrainstorm(fields, sessionId)!} draft={current} />);
  expect(screen.getByRole("heading", { name: /1 份已确认描述单/ })).toBeInTheDocument();
  expect(screen.getByText("a 比较卡")).toBeInTheDocument();
  expect(screen.queryByText("更新后的描述单")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "打开当前可编辑描述单" })).toHaveAttribute("href", `/aidt/${projectId}?step=4&entity=${winner}&tool=outcome`);
});

describe("AIDT idea directory and handoff", () => {
  it("starts empty and opens only a saved, stable entity", () => {
    const empty = emptyAidtUiDrafts()[4]!;
    const draft = createAidtIdea(empty, "idea-1", "对比卡");
    expect(readAidtIdeaDirectory(empty)).toEqual([]);
    expect(readAidtIdeaDirectory(draft)).toEqual([{ id: "idea-1", title: "对比卡", archived: false }]);
    const { rerender } = render(<AidtIdeaDirectory draft={draft} saved={undefined} href={id => `/aidt/p?step=4&entity=${id}`} update={() => {}} readOnly={false} />);
    expect(screen.queryByRole("link")).toBeNull();
    rerender(<AidtIdeaDirectory draft={draft} saved={draft} href={id => `/aidt/p?step=4&entity=${id}`} update={() => {}} readOnly={false} />);
    expect(screen.getByRole("link", { name: "打开「对比卡」对话" })).toHaveAttribute("href", "/aidt/p?step=4&entity=idea-1");
  });

  it("protects the current SCAMPER seed from deletion until the round moves to selection", () => {
    const seedId = "seed-idea";
    const variantId = "variant-idea";
    const draft = createAidtIdea(createAidtIdea(empty(), seedId, "比较卡"), variantId, "试饮卡");
    const sessionId = "brainstorm-a";
    function savedWithPhase(phase: "scamper" | "selecting") {
      return { ...draft, fields: { ...draft.fields, [AIDT_BRAINSTORM_PREFIX + sessionId]: JSON.stringify({
        id: sessionId, title: "本轮头脑风暴", source: hmw, method: AIDT_GUIDED_BRAINSTORM_METHOD, count: 3,
        candidates: [seedId, variantId],
        guided: { phase, seedIdeaId: seedId, dimension: "C", variants: [{ ideaId: variantId, dimension: "C" }] },
      }) } };
    }
    const props = { draft, href: (id: string) => id, update: () => {}, readOnly: false };
    const { rerender } = render(<AidtIdeaDirectory {...props} saved={savedWithPhase("scamper")} />);
    const seedDelete = screen.getByRole("button", { name: "删除点子 比较卡" });
    expect(seedDelete).toBeDisabled();
    expect(seedDelete).toHaveAccessibleDescription(/本轮 SCAMPER 的改造起点/);
    expect(screen.getByRole("button", { name: "删除点子 试饮卡" })).toBeEnabled();

    rerender(<AidtIdeaDirectory {...props} saved={savedWithPhase("selecting")} />);
    expect(seedDelete).toBeEnabled();
    fireEvent.click(seedDelete);
    const dialog = within(screen.getByRole("dialog", { name: "删除点子" }));
    expect(dialog.getByRole("button", { name: "确认删除" })).toBeEnabled();

    rerender(<AidtIdeaDirectory {...props} saved={savedWithPhase("scamper")} />);
    expect(dialog.getByRole("button", { name: "确认删除" })).toBeDisabled();
    expect(dialog.getByText(/本轮 SCAMPER 的改造起点/)).toBeInTheDocument();
  });

  it("hands off multiple ideas with the same fixed HMW only after team save", () => {
    const draft = draftFixture();
    expect(readAidtIdeaHandoff(draft, "project-1")).toMatchObject({ hmw, selectedIds: ["menu", "comparison"], sheetIds: ids });
    const props = { projectId: "project-1", draft, readOnly: false, reviewedSheetIds: [], update: () => {} };
    const { rerender } = render(<AidtIdeaHandoff {...props} context={{ matchesServer: false, nextHref: "/aidt/p?step=5" }} />);
    const choices = within(screen.getByRole("group", { name: "带入原型的点子" }));
    expect(choices.getByRole("checkbox", { name: "菜单标签" })).toBeChecked();
    expect(choices.getByRole("checkbox", { name: "对比卡" })).toBeChecked();
    expect(screen.queryByRole("link")).toBeNull();
    rerender(<AidtIdeaHandoff {...props} context={{ matchesServer: true, savedRevision: 9, nextHref: "/aidt/p?step=5" }} />);
    expect(screen.getByRole("link", { name: "带入原型制作" })).toHaveAttribute("href", "/aidt/p?step=5");
  });

  it("rejects duplicate sheets, inaccessible project references and stale persisted confirmation", () => {
    const draft = draftFixture();
    expect(readAidtIdeaHandoff(invalidateAidtIdeaSheets(draft), "project-1")).toBeNull();
    expect(readAidtIdeaHandoff({ ...draft, fields: { ...draft.fields, ideaSheetIds: JSON.stringify(["menu", "menu", "samples"]) } }, "project-1")).toBeNull();
    expect(readAidtIdeaHandoff({ ...draft, fields: { ...draft.fields, "ideaFile:menu": ideaImage("menu", "other") } }, "project-1")).toBeNull();
  });

  it("preserves archived entity and its former handoff in the old version", () => {
    const draft = draftFixture();
    const updated = archiveAidtIdea(draft, "menu");
    expect(updated.ideas).toEqual(draft.ideas);
    expect(readAidtIdeaDirectory(updated)[0]).toMatchObject({ id: "menu", archived: true });
    expect(readAidtIdeaHandoff(updated, "project-1")).toBeNull();
    expect(readAidtIdeaHandoff(draft, "project-1")?.selectedIds).toContain("menu");
  });

  it("renders just the active idea in its entity editor", () => {
    const draft = draftFixture();
    render(<AidtStageOutput projectId="project-1" step={AIDT_STEPS[3]!} draft={draft} ideaEntityId="comparison"
      update={() => {}} readOnly={false} toolHref={tool => tool} />);
    expect(screen.getByRole("textbox", { name: "候选2名称" })).toHaveValue("对比卡");
    expect(screen.queryByRole("textbox", { name: "候选1名称" })).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "候选2核心说明" }), { target: { value: "修改" } });
    expect(screen.queryByText("带入原型的点子")).toBeNull();
  });
});
