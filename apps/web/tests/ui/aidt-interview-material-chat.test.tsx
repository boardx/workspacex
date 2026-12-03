import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAidtInterviewMaterialChat } from "@/features/aidt/components/use-aidt-interview-material-chat";
import { readAidtInterviews, readAidtInterviewTranscript, writeAidtInterview } from "@/features/aidt/lib/aidt-interviews";
import { AIDT_INTERVIEW_SYNTHETIC_ASR_PREFIX } from "@repo/contracts/aidt-test-research";
import type { AidtUiStageDraft } from "@/features/aidt/lib/aidt-ui-drafts";

const mocks = vi.hoisted(() => ({ upload: vi.fn(), read: vi.fn(), startCapture: vi.fn(), images: vi.fn(), api: vi.fn() }));
vi.mock("@/features/aidt/lib/aidt-research-materials", () => ({ uploadAidtResearchMaterial: mocks.upload, readAidtResearchMaterial: mocks.read }));
vi.mock("@/lib/api-client", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/api-client")>(), apiRequest: mocks.api }));
vi.mock("@/features/aidt/lib/aidt-image-attachments", () => ({ loadAidtImageAttachments: mocks.images }));
vi.mock("@/lib/live-recording", () => ({ startCapture: mocks.startCapture, TARGET_SAMPLE_RATE: 16000 }));
vi.mock("@/features/aidt/components/aidt-research-material", () => ({ AidtResearchMaterialPreview: () => null }));

const id = "00000000-0000-4000-a000-000000000005";
const projectId = "project-a";
const source = { projectId, runId: "r", artifactId: "a", versionId: "v", mime: "text/plain", name: "材料.txt", sha256: "0".repeat(64), bytes: 8 };
const base = writeAidtInterview({ fields: {}, ideas: [], selectedIdeaId: "" }, { version: 1, id, code: "U01", topicRevision: 1,
  topic: "课间排队", goal: "了解排队经历", original: "你怎么排队？", adopted: "你怎么排队？", guideConfirmed: true, consent: null });

function setup(initial = base) {
  let saved = initial;
  let attachDocument: (id: string) => Promise<boolean>;
  let attachPhoto: (thread: string, message: string) => Promise<boolean>;
  let handle: (text: string) => Promise<boolean>;
  let rehydrate: (draft: AidtUiStageDraft) => void;
  const persist = vi.fn(async (change: (old: AidtUiStageDraft) => AidtUiStageDraft) => { saved = change(saved); return true; });
  function Host() {
    const [draft, setDraft] = React.useState(initial);
    rehydrate = setDraft;
    const chat = useAidtInterviewMaterialChat({ projectId, entityId: id, sessionToken: "token", draft, readOnly: false,
      saveDraft: async change => { const ok = await persist(change); setDraft(saved); return ok; } });
    handle = chat.handleMessage;
    attachPhoto = chat.attachChatPhoto;
    attachDocument = chat.attachChatDocument;
    return <>{chat.transcript}{chat.composerTools}</>;
  }
  render(<Host />);
  return { document: async () => { let result = false; await act(async () => { result = await attachDocument(id); }); return result; }, photo: async () => { let result = false; await act(async () => { result = await attachPhoto("thread", "client-message"); }); return result; }, get saved() { return saved; }, replace(draft: AidtUiStageDraft) { saved = draft; act(() => rehydrate(draft)); }, send: async (text: string) => { let result: boolean | undefined; await act(async () => { result = await handle(text); }); return result; }, persist };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.upload.mockResolvedValue(source);
  mocks.read.mockResolvedValue({ reference: source });
});
afterEach(cleanup);

describe("访谈输入框的材料操作", () => {
  it("persists verified original, location and excerpt; only explicit proofreading confirms; revocation hides the excerpt", async () => {
    const host = setup();
    await expect(host.send("原文：我先看哪条队最短。")).rejects.toThrow("授权");
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(await host.send("同意吗？")).toBe(false);
    expect(host.persist).not.toHaveBeenCalled();
    await host.send("对方已同意共享文字访谈记录");
    const timestamp = readAidtInterviews(host.saved.fields)[0]?.consent?.observedAt;
    await host.send("已获授权：共享文字记录");
    expect(readAidtInterviews(host.saved.fields)[0]?.consent?.observedAt).toBe(timestamp);
    expect(host.persist).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText("附上访谈原件"), { target: { files: [new File(["我先看哪条队最短。"], "访谈记录.txt", { type: "text/plain" })] } });
    await waitFor(() => expect(readAidtInterviewTranscript(host.saved.fields, id)?.sourceKey).toBeTruthy());
    expect(mocks.upload.mock.calls[0]?.[1]).toMatchObject({ name: "访谈记录.txt", type: "text/plain" });
    await host.send("什么是定位？");
    expect(screen.getByText(/定位是让人能在原件中/)).toBeVisible();
    expect(readAidtInterviewTranscript(host.saved.fields, id)?.locator).toBe("");
    await host.send("我现在要做什么");
    expect(readAidtInterviewTranscript(host.saved.fields, id)?.locator).toBe("");
    const beforeOutlineEdit = JSON.stringify(host.saved);
    expect(await host.send("回到访谈提纲")).toBe(false);
    expect(await host.send("加几个扩展问题")).toBe(false);
    expect(await host.send("你帮我推理几个问题")).toBe(false);
    expect(JSON.stringify(host.saved)).toBe(beforeOutlineEdit);
    await host.send("第 3 段");
    await host.send("我现在要做什么");
    expect(readAidtInterviewTranscript(host.saved.fields, id)?.text).toBe("");
    await host.send("我先看哪条队最短。");
    expect(await host.send("这样算校对吗？")).toBe(false);
    expect(readAidtInterviewTranscript(host.saved.fields, id)).toMatchObject({ locator: "第 3 段", text: "我先看哪条队最短。", checked: false });
    await host.send("已对照原件校对");
    expect(readAidtInterviewTranscript(host.saved.fields, id)?.checked).toBe(true);
    await host.send("定位：第 4 段");
    expect(readAidtInterviewTranscript(host.saved.fields, id)?.checked).toBe(false);
    await host.send("撤回所有授权");
    expect(Object.keys(host.saved.fields).some(key => key.startsWith("interviewMaterial:"))).toBe(false);
    expect(readAidtInterviewTranscript(host.saved.fields, id)?.text).toBe("");
    expect(readAidtInterviews(host.saved.fields)[0]?.consent).toBeNull();
    expect(screen.queryByText(/我先看哪条队最短/)).toBeNull();
  });

  it("offers optional photo choices after material upload and restores the saved choice", async () => {
    const host = setup();
    await host.send("已获授权：共享文字记录");
    await host.send("原文：我先看哪条队最短。");
    expect(readAidtInterviewTranscript(host.saved.fields, id)).toMatchObject({ text: "我先看哪条队最短。", locator: "粘贴原文开头", pasted: true, checked: false });
    expect(screen.getByText(/有访谈现场照片吗/)).toBeVisible();
    await host.send("生成情境示意图");
    expect(host.saved.fields["interviewSituationDiagram:" + id]).toContain("材料摘录 · 我先看哪条队最短。");
    await host.send("跳过照片");
    expect(host.saved.fields["interviewSituationDiagram:" + id]).toBeUndefined();
    const saved = host.saved;
    cleanup();
    setup(saved);
    expect(screen.queryByText(/有访谈现场照片吗/)).toBeNull();
    expect(readAidtInterviews(saved.fields)[0]?.photoChoice).toBe("skip");
  });

  it("links extracted native notes without copying the original, and explains how to paste unavailable text", async () => {
    const host = setup();
    await host.send("已获授权：共享文字记录");
    const pin = { clientMessageId: id, attachmentId: "native", name: "访谈.docx" };
    mocks.api.mockResolvedValue({ pin, text: "" });
    await host.document();
    expect(screen.getByText(/请从文件中复制访谈记录/)).toBeVisible();
    expect(readAidtInterviewTranscript(host.saved.fields, id)).toBeNull();
    mocks.api.mockResolvedValue({ pin, text: "我先看哪条队最短。" });
    await host.document();
    expect(screen.getByText(/有访谈现场照片吗/)).toBeVisible();
    expect(readAidtInterviewTranscript(host.saved.fields, id)).toMatchObject({ nativeDocument: pin, text: "我先看哪条队最短。" });
    expect(mocks.upload).not.toHaveBeenCalled();
    await host.send("跳过照片");
    expect(readAidtInterviews(host.saved.fields)[0]?.photoChoice).toBe("skip");
  });

  it("links the photo from the accepted message to this interview under its actual photo consent", async () => {
    const host = setup();
    expect(await host.photo()).toBe(false);
    expect(mocks.images).not.toHaveBeenCalled();
    await host.send("已获授权：共享照片");
    mocks.images.mockResolvedValue([{ attachmentId: "image-a", name: "现场.png", threadId: "thread" }]);
    expect(await host.photo()).toBe(true);
    expect(mocks.images).toHaveBeenCalledWith(expect.objectContaining({ projectId, threadId: "thread", clientMessageId: "client-message" }));
    expect(host.saved.discoveryCards?.find(card => card.id === id)?.photoAttachment)
      .toEqual({ threadId: "thread", attachmentId: "image-a", name: "现场.png" });
    await host.send("撤回授权：共享照片");
    expect(host.saved.discoveryCards?.find(card => card.id === id)?.photoAttachment).toBeUndefined();
  });

  it("rejects missing permission and never attaches an unreadable original", async () => {
    const host = setup();
    await expect(host.send("已获授权：在线转写")).rejects.toThrow("授权");
    await host.send("已获授权：共享文字记录");
    fireEvent.change(screen.getByLabelText("附上访谈原件"), { target: { files: [new File(["a"], "私密.wav", { type: "audio/wav" })] } });
    await screen.findByRole("alert");
    expect(mocks.upload).not.toHaveBeenCalled();
    mocks.read.mockRejectedValue(new Error("读取失败"));
    fireEvent.change(screen.getByLabelText("附上访谈原件"), { target: { files: [new File(["abc"], "笔记.txt", { type: "text/plain" })] } });
    await screen.findByText("读取失败");
    expect(readAidtInterviewTranscript(host.saved.fields, id)).toBeNull();
  });

  it("saves and proofreads an observation as a field note", async () => {
    const initial = writeAidtInterview({ fields: {}, ideas: [], selectedIdeaId: "" },
      { ...readAidtInterviews(base.fields)[0]!, kind: "observation", adopted: "观察排队的人和动作" });
    const host = setup(initial);
    expect(screen.getByLabelText("观察材料对话")).toHaveTextContent("现场材料的共享授权");
    await host.send("已获授权：共享观察笔记");
    expect(screen.getByLabelText("附上观察原件")).toBeEnabled();
    expect(screen.getByText(/请附上现场观察笔记/)).toBeVisible();
    await host.send("原文：午休时两位学生对照价签，再走到窗口。");
    expect(mocks.upload.mock.calls[0]?.[1]).toMatchObject({ name: "U01-观察记录.txt" });
    await host.send("第 2 段");
    await host.send("两位学生对照价签，再走到窗口。");
    await host.send("已对照原件校对");
    expect(readAidtInterviewTranscript(host.saved.fields, id)).toMatchObject({ text: "两位学生对照价签，再走到窗口。", checked: true });
    expect(host.saved.discoveryCards?.some(card => card.quote)).toBeFalsy();
  });

  it("keeps a synthetic or damaged QA pin outside real-material prompts", async () => {
    const host = setup({ ...base, fields: { ...base.fields, [AIDT_INTERVIEW_SYNTHETIC_ASR_PREFIX + id]: "damaged" } });
    expect(screen.queryByLabelText("访谈材料对话")).toBeNull();
    expect(await host.send("已获授权：共享文字记录")).toBe(false);
    expect(host.persist).not.toHaveBeenCalled();
  });

  it("cancels an outstanding upload read when team consent changes", async () => {
    const host = setup();
    await host.send("对方已同意共享文字访谈记录");
    let finish!: () => void;
    mocks.read.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ reference: source }); }));
    fireEvent.change(screen.getByLabelText("附上访谈原件"), { target: { files: [new File(["abc"], "笔记.txt", { type: "text/plain" })] } });
    await waitFor(() => expect(mocks.read).toHaveBeenCalledOnce());
    const signal = mocks.read.mock.calls[0]![0].signal as AbortSignal;
    host.replace(base);
    expect(signal.aborted).toBe(true);
    await act(async () => finish());
    expect(host.persist).toHaveBeenCalledTimes(1);
    expect(readAidtInterviewTranscript(host.saved.fields, id)).toBeNull();
  });

  it("immediately cancels an in-flight original and saves a typed withdrawal before its delayed read resolves", async () => {
    const host = setup();
    await host.send("已获授权：共享文字记录");
    let finish!: () => void;
    mocks.read.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ reference: source }); }));
    fireEvent.change(screen.getByLabelText("附上访谈原件"), { target: { files: [new File(["内容"], "笔记.txt", { type: "text/plain" })] } });
    await waitFor(() => expect(mocks.read).toHaveBeenCalledOnce());
    const signal = mocks.read.mock.calls[0]![0].signal as AbortSignal;
    await host.send("撤回授权：全部");
    expect(signal.aborted).toBe(true);
    expect(readAidtInterviews(host.saved.fields)[0]?.consent).toBeNull();
    await act(async () => finish());
    expect(host.persist).toHaveBeenCalledTimes(2);
    expect(readAidtInterviewTranscript(host.saved.fields, id)).toBeNull();
  });

  it("limits consent to actual sharing, selects an earlier original by number and refuses implied consent", async () => {
    const host = setup();
    await host.send("受访者只允许记笔记");
    expect(host.persist).not.toHaveBeenCalled();
    expect(screen.getByText(/若要在项目内共享笔记/)).toBeVisible();
    await host.send("受访者同意共享文字记录");
    await host.send("原文：第一次访谈的原件");
    mocks.read.mockResolvedValue({ reference: { ...source, artifactId: "a2", name: "第二份材料.txt" } });
    await host.send("原文：第二次访谈的原件");
    await host.send("使用原件 1");
    expect(readAidtInterviewTranscript(host.saved.fields, id)?.sourceKey).toMatch(/:a:v$/u);
    await host.send("对方不同意共享文字记录");
    expect(readAidtInterviews(host.saved.fields)[0]?.consent).toBeNull();
  });

  it("requires distinct recording permissions before requesting actual browser capture", async () => {
    const host = setup();
    await expect(host.send("开始录音")).rejects.toThrow("授权");
    await host.send("已获授权：共享原始录音、在此录音");
    await expect(host.send("开始录音并转写")).rejects.toThrow("在线转写授权");
    expect(mocks.startCapture).not.toHaveBeenCalled();
    mocks.startCapture.mockRejectedValue(new Error("permission denied"));
    await host.send("开始录音");
    await waitFor(() => expect(mocks.startCapture).toHaveBeenCalledOnce());
    expect(screen.getByText(/请确认浏览器已获麦克风权限/)).toBeVisible();
  });
});


it("keeps explicit source and excerpt payloads ahead of outline intent", async () => {
  const { isAidtInterviewOutlineEdit } = await import("@repo/contracts/aidt-workshop/guide");
  expect(isAidtInterviewOutlineEdit("原文：后来我们增加了座位，解决了排队问题。")).toBe(false);
  expect(isAidtInterviewOutlineEdit("摘录：后来我们增加了座位，解决了排队问题。")).toBe(false);
  expect(isAidtInterviewOutlineEdit("加几个扩展问题")).toBe(true);
});
