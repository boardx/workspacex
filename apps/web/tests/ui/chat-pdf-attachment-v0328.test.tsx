import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { zlibSync } from "fflate";

const copilotkitV2CssPath = vi.hoisted(() => {
  vi.stubEnv("COPILOTKIT_TELEMETRY_DISABLED", "true");
  return require.resolve("@copilotkit/react-core/v2/styles.css");
});
vi.mock(copilotkitV2CssPath, () => ({}));

const {
  listMessages,
  getAgentRun,
  createPersonalThread,
  uploadAttachment,
  listCapabilities,
  sessionState,
} = vi.hoisted(() => ({
  listMessages: vi.fn(async () => ({ messages: [], nextCursor: null })),
  getAgentRun: vi.fn(),
  createPersonalThread: vi.fn(async () => ({ threadId: "thr-cloud-1", version: 1 })),
  uploadAttachment: vi.fn(async (_threadId: string, file: File) => ({
    id: `att-${file.name}`,
    filename: file.name,
    bytes: file.size,
    mime: file.type || "application/pdf",
    createdAt: "2026-12-17T00:00:00.000Z",
  })),
  listCapabilities: vi.fn(async () => ({ items: [] })),
  sessionState: {
    current: null as null | {
      sessionToken: string;
      userId: string;
      orgIds: string[];
      currentOrgId: string;
      expiresAt: string;
    },
  },
}));

vi.mock("@/lib/live-chat", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/live-chat")>()),
  listMessages,
  createPersonalThread,
  uploadAttachment,
}));
vi.mock("@/lib/live-capabilities", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/live-capabilities")>()),
  listCapabilities,
}));
vi.mock("@/lib/agent-run", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/agent-run")>()),
  getAgentRun,
}));
vi.mock("@/components/session/session-provider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/session/session-provider")>()),
  useSession: () => ({ session: sessionState.current }),
}));
vi.mock("@/lib/use-asr-draft", () => ({
  appendTranscript: (base: string, addition: string) =>
    addition === "" ? base : base === "" ? addition : `${base} ${addition}`,
  useAsrDraft: () => ({
    status: "idle",
    listening: false,
    connecting: false,
    stopping: false,
    error: null,
    start: vi.fn(),
    stop: vi.fn(),
    cancel: vi.fn(),
    elapsedSeconds: 0,
    level: 0,
    baseText: "",
    committedText: "",
    partialText: "",
  }),
}));
vi.mock("@/lib/use-audio-input-devices", () => ({
  useAudioInputDevices: () => ({ devices: [], selectedDeviceId: null, select: vi.fn() }),
}));
vi.mock("@/components/chat/chat-skill-mount-panel", () => ({
  ChatSkillMountPanel: () => null,
}));

import { CopilotKit } from "@copilotkit/react-core/v2";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { CopilotKitV2AgentSelectionProvider } from "@/lib/copilotkit-v2-agent-selection";
import { CopilotKitV2Panel } from "@/components/chat/copilotkit-v2-panel";
import {
  extractAttachmentText,
  extractAttachmentTextFromBytes,
} from "@/lib/chat-attachment-extractor";
import { clearRegisteredAttachmentsForTest } from "@/lib/chat-attachment-local-store";
import { describeCopilotkitV2RunError } from "@/lib/copilotkit-v2-error-copy";
import { POST as copilotkitPost } from "@/app/api/copilotkit/[[...slug]]/route";

/**
 * Builds a realistic multi-page PDF with FlateDecode-compressed ToUnicode CMap
 * (`beginbfchar` + `beginbfrange` mapping glyph CIDs to UTF-16BE Chinese characters)
 * and FlateDecode-compressed `BT ... ET` page content streams (`Tj` + `TJ`),
 * mirroring macOS Pages / Word / Quartz exported Chinese PDFs like `文字文稿1.pdf`.
 */
function buildCompressedChineseMultiPagePdf(): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const cmapSource = [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "1 begincodespacerange",
    "<0000> <FFFF>",
    "endcodespacerange",
    "4 beginbfchar",
    "<0001> <8425>", // 营
    "<0002> <6536>", // 收
    "<0003> <589E>", // 增
    "<0004> <957F>", // 长
    "endbfchar",
    "1 beginbfrange",
    "<0010> <0012> [<5B63> <5EA6> <62A5>]", // 季, 度, 报
    "endbfrange",
    "endcmap",
  ].join("\n");

  const page1StreamSource = [
    "BT",
    "/F1 14 Tf",
    "72 720 Td",
    "<001000110012> Tj",
    "0 -24 Td",
    "[<0001000200030004> -180 (42%)] TJ",
    "ET",
  ].join("\n");

  const page2StreamSource = [
    "BT",
    "/F1 12 Tf",
    "72 700 Td",
    "(ARR: $1,280,000 | Margin: 26.4%) Tj",
    "ET",
  ].join("\n");

  const cmapCompressed = zlibSync(enc.encode(cmapSource));
  const page1Compressed = zlibSync(enc.encode(page1StreamSource));
  const page2Compressed = zlibSync(enc.encode(page2StreamSource));

  const chunks: Uint8Array[] = [];
  const pushStr = (s: string) => chunks.push(enc.encode(s));
  const pushStreamObj = (objNum: number, extraDict: string, compressed: Uint8Array) => {
    pushStr(`${objNum} 0 obj\n<< ${extraDict} /Filter /FlateDecode /Length ${compressed.byteLength} >>\nstream\n`);
    chunks.push(compressed);
    pushStr("\nendstream\nendobj\n");
  };

  pushStr("%PDF-1.5\n");
  pushStr("1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n");
  pushStr("2 0 obj << /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >> endobj\n");
  pushStr(
    "3 0 obj << /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >> endobj\n",
  );
  pushStr(
    "4 0 obj << /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >> endobj\n",
  );
  pushStr("5 0 obj << /Type /Font /Subtype /Type0 /BaseFont /PingFangSC /ToUnicode 8 0 R >> endobj\n");
  pushStreamObj(6, "", page1Compressed);
  pushStreamObj(7, "", page2Compressed);
  pushStreamObj(8, "", cmapCompressed);
  pushStr("%%EOF\n");

  const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const pdf = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    pdf.set(c, offset);
    offset += c.byteLength;
  }
  return pdf;
}

async function readSseBody(resp: Response): Promise<string> {
  const reader = resp.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    text += typeof value === "string" ? value : decoder.decode(value, { stream: true });
  }
  return text;
}

describe("v0.3.28 P1: PDF & Structured Document Extraction + Guest/Cloud End-to-End Chat Analysis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    clearRegisteredAttachmentsForTest();
    window.localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
    sessionState.current = null;
  });

  it("extracts multi-page FlateDecode + ToUnicode bfchar/bfrange Chinese & ASCII numbers from PDF", async () => {
    const pdfBytes = buildCompressedChineseMultiPagePdf();
    const pdfFile = new File([pdfBytes], "文字文稿1.pdf", { type: "application/pdf" });

    const extracted = await extractAttachmentText(pdfFile);
    expect(extracted.kind).toBe("pdf");
    expect(extracted.isScannedPdf).toBe(false);
    expect(extracted.pageCount).toBe(2);
    expect(extracted.extractedText).toContain("季度报");
    expect(extracted.extractedText).toContain("营收增长 42%");
    expect(extracted.extractedText).toContain("ARR: $1,280,000 | Margin: 26.4%");
    expect(extracted.charCount).toBeGreaterThan(20);
  });

  it("handles image-only scanned PDFs (0 extractable text chars) gracefully with structured metadata note", () => {
    const scannedBytes = new TextEncoder().encode(
      "%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Type /Page >> endobj\n3 0 obj << /Type /Page >> endobj\n%%EOF\n",
    );
    const res = extractAttachmentTextFromBytes(scannedBytes, "扫描件合同.pdf", "application/pdf");
    expect(res.kind).toBe("pdf");
    expect(res.isScannedPdf).toBe(true);
    expect(res.pageCount).toBe(3);
    expect(res.charCount).toBe(0);
    expect(res.extractedText).toContain("[PDF 扫描件/无内嵌文字层: 扫描件合同.pdf, 共 3 页");
  });

  it("extracts .csv (including GB18030 fallback), .md, and .json structured documents cleanly", async () => {
    // GB18030 encoded "月份,营收\nQ4,42%" -> 月(D4 C2) 份(B7 DD) , 营(D3 AA) 收(CA D5) \n Q4,42%
    const gb18030CsvBytes = new Uint8Array([
      0xd4, 0xc2, 0xb7, 0xdd, 0x2c, 0xd3, 0xaa, 0xca, 0xd5, 0x0a,
      0x51, 0x34, 0x2c, 0x34, 0x32, 0x25,
    ]);
    const csvRes = extractAttachmentTextFromBytes(gb18030CsvBytes, "metrics.csv", "text/csv");
    expect(csvRes.kind).toBe("text");
    expect(csvRes.extractedText).toContain("月份,营收");
    expect(csvRes.extractedText).toContain("Q4,42%");

    const mdFile = new File(["# 产品路线图\n- 交付 PDF 智能解析"], "roadmap.md", {
      type: "text/markdown",
    });
    const mdRes = await extractAttachmentText(mdFile);
    expect(mdRes.extractedText).toContain("# 产品路线图");
    expect(mdRes.extractedText).toContain("交付 PDF 智能解析");

    const jsonFile = new File([JSON.stringify({ quarter: "Q4", growthRate: 0.42 })], "report.json", {
      type: "application/json",
    });
    const jsonRes = await extractAttachmentText(jsonFile);
    expect(jsonRes.mime).toBe("application/json");
    expect(jsonRes.extractedText).toContain('"growthRate":0.42');
  });

  it("unblocks Guest (sessionToken === null) paperclip attachment upload, shows '已解析文字' badge, and forwards extracted PDF text to /api/copilotkit", async () => {
    const capturedRequests: Array<{ url: string; body: Record<string, unknown> }> = [];
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/api/copilotkit/info") || url.endsWith("/api/copilotkit")) {
        return Response.json({
          version: "0.3.28",
          agents: { default: { description: "Local Guest Agent" } },
        });
      }
      if (url.includes("/api/copilotkit/agent/default/run")) {
        const bodyText =
          typeof init?.body === "string"
            ? init.body
            : input instanceof Request
              ? await input.text()
              : "{}";
        capturedRequests.push({ url, body: JSON.parse(bodyText || "{}") });
        const sse = [
          `data: ${JSON.stringify({ type: "RUN_STARTED", threadId: "t-guest", runId: "r-guest" })}\n\n`,
          `data: ${JSON.stringify({ type: "TEXT_MESSAGE_START", messageId: "m-1", role: "assistant" })}\n\n`,
          `data: ${JSON.stringify({ type: "TEXT_MESSAGE_CONTENT", messageId: "m-1", delta: "根据附件《文字文稿1.pdf》，营收增长为 42%。" })}\n\n`,
          `data: ${JSON.stringify({ type: "TEXT_MESSAGE_END", messageId: "m-1" })}\n\n`,
          `data: ${JSON.stringify({ type: "RUN_FINISHED", threadId: "t-guest", runId: "r-guest" })}\n\n`,
        ].join("");
        return new Response(sse, {
          status: 200,
          headers: { "Content-Type": "text/event-stream; charset=utf-8" },
        });
      }
      return originalFetch(input, init);
    });

    render(
      <CopilotKit runtimeUrl="/api/copilotkit" useSingleEndpoint={false}>
        <CopilotKitV2AgentSelectionProvider>
          <CopilotKitV2Panel chatThreadId={null} archived={false} canGeneratePersona={false} />
        </CopilotKitV2AgentSelectionProvider>
      </CopilotKit>,
    );

    // 1. Verify paperclip button & hidden file input are ENABLED when sessionToken === null!
    const attachBtn = await screen.findByTestId("chat-attachment-input");
    expect(attachBtn).not.toBeDisabled();
    const fileInput = (await screen.findByTestId("chat-attachment-file-input")) as HTMLInputElement;
    expect(fileInput).not.toBeDisabled();

    // 2. Attach real multi-page Chinese FlateDecode PDF (`文字文稿1.pdf`) in Guest mode
    const pdfFile = new File([buildCompressedChineseMultiPagePdf()], "文字文稿1.pdf", {
      type: "application/pdf",
    });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    // No cloud REST thread/upload calls should fire in Guest mode!
    await waitFor(() => expect(screen.getByTestId("chat-attachment-list")).toBeInTheDocument());
    expect(createPersonalThread).not.toHaveBeenCalled();
    expect(uploadAttachment).not.toHaveBeenCalled();

    // Attachment chip shows filename + "已解析文字" badge
    const chipList = screen.getByTestId("chat-attachment-list");
    expect(chipList.textContent).toContain("文字文稿1.pdf");
    await waitFor(() => expect(chipList.textContent).toContain("已解析文字"));

    // 3. Send prompt "分析附件的数据"
    fireEvent.change(screen.getByTestId("copilotkit-v2-input"), {
      target: { value: "分析附件的数据" },
    });
    fireEvent.click(screen.getByTestId("copilotkit-v2-send"));

    // User bubble stays clean ("分析附件的数据" + attachment chip moved onto user message)
    expect(screen.queryByTestId("chat-attachment-list")).toBeNull();
    const sentAttachmentStrip = await screen.findByTestId("chat-message-attachments");
    expect(sentAttachmentStrip.textContent).toContain("文字文稿1.pdf");
    expect(screen.getByText("分析附件的数据")).toBeInTheDocument();

    // 4. Verify `/api/copilotkit` received `forwardedProps.attachments` with extracted Chinese PDF text!
    await waitFor(() => expect(capturedRequests.length).toBeGreaterThan(0));
    const forwarded = capturedRequests[0]!.body.forwardedProps as Record<string, unknown>;
    expect(forwarded.hasLocalAttachment).toBe(true);
    expect(forwarded.attachmentIds).toBeUndefined();
    const attachments = forwarded.attachments as Array<Record<string, unknown>>;
    expect(attachments).toHaveLength(1);
    expect(String(attachments[0]!.id)).toMatch(/^local_file_/);
    expect(attachments[0]!.filename).toBe("文字文稿1.pdf");
    expect(attachments[0]!.pageCount).toBe(2);
    expect(String(attachments[0]!.extractedText)).toContain("营收增长 42%");
  });

  it("injects attachment document grounding in Next.js /api/copilotkit Guest route AND prevents Desktop Plan B gateway 404 self-loop", async () => {
    const prevCoreUrl = process.env.WORKSPACEX_CORE_URL;
    const prevInternalUrl = process.env.API_INTERNAL_URL;
    const prevPublicApiUrl = process.env.NEXT_PUBLIC_API_URL;
    try {
      // Part A: Guest turn into `/api/copilotkit` injects `【附件内容：文字文稿1.pdf...】` into local runtime execute
      process.env.WORKSPACEX_CORE_URL = "http://127.0.0.1:17420";
      const coreRequests: Array<{ url: string; body: Record<string, unknown> }> = [];
      vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        coreRequests.push({
          url: String(url),
          body: JSON.parse(String(init?.body ?? "{}")),
        });
        return Response.json({ ok: true, output: { text: "本地分析结论：Q4 营收增长 42%。" } });
      });

      const guestResp = await copilotkitPost(
        new Request("http://localhost:3000/api/copilotkit/agent/default/run", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer guest-local-offline",
          },
          body: JSON.stringify({
            threadId: "thr-guest-pdf",
            runId: "run-guest-pdf",
            state: {},
            tools: [],
            context: [],
            messages: [{ id: "u-1", role: "user", content: "分析附件的数据" }],
            forwardedProps: {
              policyPreset: "local-only",
              hasLocalAttachment: true,
              attachments: [
                {
                  id: "local_file_abc",
                  filename: "文字文稿1.pdf",
                  mime: "application/pdf",
                  bytes: 241459,
                  pageCount: 2,
                  charCount: 38,
                  truncated: false,
                  isScannedPdf: false,
                  extractedText: "季度报\n营收增长 42%\nARR: $1,280,000",
                },
              ],
            },
          }),
        }),
      );
      expect(guestResp.status).toBe(200);
      const guestSse = await readSseBody(guestResp);
      expect(guestSse).toContain("本地分析结论：Q4 营收增长 42%");
      // The fixture returns JSON, so the local streaming probe falls back to execute.
      expect(coreRequests.map(({ url }) => url)).toEqual([
        "http://127.0.0.1:17420/_core/models/chat/stream",
        "http://127.0.0.1:17420/v1/runtime/execute",
      ]);
      const inputObj = coreRequests[1]!.body.input as { prompt: string; messages: Array<{ content: string }> };
      expect(inputObj.prompt).toContain("【附件内容：文字文稿1.pdf");
      expect(inputObj.prompt).toContain("营收增长 42%");

      // Part B: Desktop Tauri Authenticated Plan B (`API_INTERNAL_URL = "${WORKSPACEX_CORE_URL}/api"`)
      // routes to `POST ${coreUrl}/api/copilotkit` instead of looping into `${coreUrl}/api/copilotkit/agui` 404!
      process.env.NEXT_PUBLIC_API_URL = "/api";
      process.env.WORKSPACEX_CORE_URL = "http://127.0.0.1:17420";
      process.env.API_INTERNAL_URL = "http://127.0.0.1:17420/api";

      const desktopCalls: Array<{ url: string; policy: string | null; body?: BodyInit | null; auth: string | null }> = [];
      vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        const hdrs = new Headers(init?.headers);
        desktopCalls.push({
          url: String(url),
          policy: hdrs.get("x-workspacex-model-policy"),
          body: init?.body,
          auth: hdrs.get("authorization"),
        });
        return new Response(
          [
            `data: ${JSON.stringify({ type: "RUN_STARTED", threadId: "t-b", runId: "r-b" })}\n\n`,
            `data: ${JSON.stringify({ type: "TEXT_MESSAGE_START", messageId: "m-b", role: "assistant" })}\n\n`,
            `data: ${JSON.stringify({ type: "TEXT_MESSAGE_CONTENT", messageId: "m-b", delta: "Plan B 云端分析完成：营收增长 42%。" })}\n\n`,
            `data: ${JSON.stringify({ type: "TEXT_MESSAGE_END", messageId: "m-b" })}\n\n`,
            `data: ${JSON.stringify({ type: "RUN_FINISHED", threadId: "t-b", runId: "r-b" })}\n\n`,
          ].join(""),
          { status: 200, headers: { "Content-Type": "text/event-stream; charset=utf-8" } },
        );
      });

      const desktopPlanBResp = await copilotkitPost(
        new Request("http://localhost:3000/api/copilotkit/agent/default/run", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer cloud-jwt-plan-b",
          },
          body: JSON.stringify({
            threadId: "t-b",
            runId: "r-b",
            state: {},
            tools: [],
            context: [],
            messages: [{ id: "u-b", role: "user", content: "分析附件的数据" }],
            forwardedProps: {
              modelRoutingPolicy: {
                preset: "hybrid-cn",
                primaryModel: "qwen-plus",
                useCloudServer: true,
                byokEnabled: false,
              },
              attachments: [
                {
                  id: "att-1",
                  filename: "文字文稿1.pdf",
                  mime: "application/pdf",
                  bytes: 241459,
                  pageCount: 2,
                  charCount: 20,
                  truncated: false,
                  isScannedPdf: false,
                  extractedText: "营收增长 42%",
                },
              ],
            },
          }),
        }),
      );
      expect(desktopPlanBResp.status).toBe(200);
      const desktopSse = await readSseBody(desktopPlanBResp);
      expect(desktopSse).toContain("Plan B 云端分析完成：营收增长 42%");
      const routedCoreCalls = desktopCalls.filter((c) => c.url === "http://127.0.0.1:17420/api/copilotkit");
      expect(routedCoreCalls).toHaveLength(1);
      expect(routedCoreCalls[0]!.policy).toBeNull();
      expect(JSON.parse(String(routedCoreCalls[0]!.body)).forwardedProps.modelRoutingPolicy.preset).toBe("hybrid-cn");
      expect(routedCoreCalls[0]!.auth).toBe("Bearer cloud-jwt-plan-b");
      expect(desktopCalls.some((c) => c.url.includes("/api/copilotkit/agui"))).toBe(false);
    } finally {
      if (prevCoreUrl === undefined) delete process.env.WORKSPACEX_CORE_URL;
      else process.env.WORKSPACEX_CORE_URL = prevCoreUrl;
      if (prevInternalUrl === undefined) delete process.env.API_INTERNAL_URL;
      else process.env.API_INTERNAL_URL = prevInternalUrl;
      if (prevPublicApiUrl === undefined) delete process.env.NEXT_PUBLIC_API_URL;
      else process.env.NEXT_PUBLIC_API_URL = prevPublicApiUrl;
    }
  });

  it("maps specific document, attachment, and runtime error codes to clear Apple-grade guidance", () => {
    expect(describeCopilotkitV2RunError("ATTACHMENT_EMPTY_OR_SCANNED")).toContain("内嵌文字层");
    expect(describeCopilotkitV2RunError("document_parse_empty")).toContain("内嵌文字层");
    expect(describeCopilotkitV2RunError("ATTACHMENT_TOO_LARGE")).toContain("超出模型单次处理上限");
    expect(describeCopilotkitV2RunError("HTTP 413: Payload Too Large")).toContain("超出模型单次处理上限");
    expect(describeCopilotkitV2RunError("LOCAL_RUNTIME_UNAVAILABLE")).toContain("本地 AI 运行时暂未就绪");
    expect(describeCopilotkitV2RunError("LOCAL_CHAT_MODEL_UNAVAILABLE")).toContain("无法加载所选模型");
    expect(describeCopilotkitV2RunError("LOCAL_CHAT_MODEL_UNAVAILABLE", null, "en")).toContain("load the selected model");
    expect(describeCopilotkitV2RunError("HTTP 404: /api/copilotkit/agui not found")).toContain("对话服务路由连接异常");
    // Unrecognized arbitrary vendor string preserves safe generic fallback contract
    expect(describeCopilotkitV2RunError("SomeVendorSpecificWeirdError: 0x80")).toBe(
      "这次执行没有成功，请重试或联系管理员",
    );
  });
});
