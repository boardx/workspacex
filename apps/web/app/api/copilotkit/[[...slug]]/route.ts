/**
 * DA-19 CopilotRuntime 后端适配器 —— `POST/GET /api/copilotkit`.
 *
 * ## 为什么这个文件现在存在（人类 2026-08-24 裁决，issue #1967）
 *
 * #654 原裁决第 1 条排除的是"经典 CopilotKit GraphQL runtime 代替直连 AG-UI"这条
 * 后端拓扑——`copilotkit-preview-panel.tsx` 因此手写了一个最小 `HttpAgent` 驱动的
 * 聊天面板，绕开 `@copilotkit/react-core` 的 hooks。人类 2026-08-24 撤回了这条排除：
 * `useCopilotReadable`/`useCopilotAction`/`useAgent` 等 hooks 自带的
 * `skills/react-core/SKILL.md` 明写 `requires: copilotkit/runtime`——本仓唯一装过的
 * 相关包 `@copilotkit/runtime-client-gql` 包名自带 `gql`、依赖 `graphql`，没有绕过
 * GraphQL 拿到真 hooks 的办法。DA-19a 已验证的 AG-UI 直连不作废：CopilotRuntime
 * 支持把已有 AG-UI 端点注册为 `remoteEndpoints`（`agents` 记录里的一个
 * `HttpAgent`），新的这层是**适配器**，不是重新对接一次。见
 * `.harness/state/deepagent-copilotkit-backlog.md` DA-19 节 + issue #1967。
 *
 * ## 这层做什么，不做什么
 *
 * 做：把浏览器发来的 GraphQL/CopilotRuntime 协议请求（`useAgent`/`CopilotKit`
 * provider 打的 `/api/copilotkit/*`）转发到 DA-19a 已加固的
 * `POST /copilotkit/agui`（`apps/api/src/interface/controllers/
 * copilotkit-agui.controller.ts`）——鉴权（bearer token 透传）、续聊、错误传播
 * 全部复用那条端点已经做好的实现，这里只是 `CopilotRuntime` 的 `agents` 记录
 * 里挂一个指向它的 `HttpAgent`（`@ag-ui/client`，与 `copilotkit-preview-panel.tsx`
 * 用的同一个类）。
 *
 * 不做：不重新实现鉴权或续聊逻辑；不做多 agent **编制**（roster——把多个 agent 同时
 * 加进一个会话协作）——见 issue #2023 PR 说明的范围取舍，那是明显更大的一块工作。
 *
 * ## agentId：per-request header 优先，环境变量兜底（issue #2023 更新，此前固定环境变量）
 *
 * `CopilotRuntime.agents` 的 key（这里固定叫 `default`）是**前端 `useAgent({agentId})`
 * 认的那个 id**，与后端 `/copilotkit/agui?agentId=` 要求的真实已发布 agent id
 * 是两个独立的命名空间——CopilotKit 协议本身没有"把 query 参数透传给 remoteEndpoint
 * URL"的机制（`HttpAgent` 的 `url` 在构造时就固定了）。issue #1967 首版因此把这个真实
 * agent id 写死进 `COPILOTKIT_V2_AGENT_ID` 环境变量——浏览器侧那时压根没有"选择 agent"
 * 这回事。issue #2023（差距清单第 4 项）接上了 `AgentPicker`：优先读浏览器随请求
 * 带来的 `COPILOTKIT_V2_SELECTED_AGENT_HEADER`（见 `copilotkit-v2-agent-header.ts`），
 * 环境变量降级为"没有选择时的默认值"。issue #2038（devapp 实测事故：env 被配成
 * `agent_versions.id`，未选 agent 首屏发消息整条轨道 AGENT_NOT_FOUND）再往前一步：
 * env 不再是必填也不再被盲信——见下面 `resolveAgentQuery` 的头注，默认 agent 的
 * 真正解析权移到了服务端（它有 principal/org 上下文，这层只有 header 和 env）。
 *
 * ## 鉴权：把浏览器发来的 Authorization 头原样转发给 AG-UI 端点
 *
 * `AgentsFactory`（`(ctx: { request: Request }) => Record<string, AbstractAgent>`）
 * 让 `agents` 按请求动态构造——这是官方文档指出的"多租户/请求级配置"场景的正规用法
 * （`node_modules/@copilotkit/runtime/skills/runtime/references/setup-endpoint.md`
 * 与 `.../references/wiring-external-agents.md` 都用静态 `HttpAgent`，这里改成
 * 工厂是因为要读每个请求各自的 token，不是凭空发明）。真实 token 来自
 * `app/chat/copilotkit-v2/copilotkit-v2-providers.tsx` 的 `<CopilotKit headers>`
 * prop（`useState` 惰性初始化 + `useMemo` 稳定引用，见该文件头的完整实测记录——
 * 不是写死值），没有它，`copilotkit-agui.controller.ts` 的 `assertPrincipal`
 * 会诚实地 401，而不是本层伪造一个身份。
 */
import { CopilotRuntime, createCopilotRuntimeHandler, type AgentsFactory } from "@copilotkit/runtime/v2";
import { EventType, HttpAgent, type HttpAgentFetchFn } from "@ag-ui/client";
import { apiBaseUrl } from "@/lib/api-client";
import { COPILOTKIT_V2_SELECTED_AGENT_HEADER } from "@/lib/copilotkit-v2-agent-header";
import { buildAguiAgentQuery } from "@/lib/copilotkit-v2-agent-query";
import { buildAguiUrl } from "@/lib/copilotkit-v2-agui-url";
import { buildGuestMcpTurn } from "@/lib/guest-mcp-turn";
import { journeyMapQuestion, journeyMapTemplate, localCanvasTarget, localJourneyIntent } from "@/lib/chat-workbench/local-journey-map";
import {
  extractAttachmentTextFromBytes,
  formatAttachmentGroundingBlock,
  MAX_EXTRACTED_ATTACHMENT_CHARS,
  type ExtractedAttachmentPayload,
} from "@/lib/chat-attachment-extractor";

const BASE_PATH = "/api/copilotkit";
const GUEST_BEARER = "Bearer guest-local-offline";
const DEFAULT_LOCAL_CORE_URL = "http://127.0.0.1:17420";
const VALID_EXECUTION_MODES = new Set([
  "local-only",
  "hybrid-ai",
  "private-ai",
  "cloud-only",
]);
const VALID_POLICY_PRESETS = new Set([
  "local-only",
  "hybrid-cn",
  "hybrid-flagship",
  "custom",
]);

function stripThinkingBlocks(raw: string): string {
  return raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

function resolveLocalCoreUrl(): string | null {
  const configured =
    process.env.WORKSPACEX_CORE_URL ??
    process.env.LOCAL_GATEWAY_URL ??
    process.env.WORKSPACEX_LOCAL_GATEWAY_URL;
  if (configured && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, "");
  }
  return null;
}

function isGuestLocalRequest(request: Request): boolean {
  const auth = request.headers.get("authorization")?.trim() ?? "";
  if (auth === GUEST_BEARER) return true;
  if (!auth && resolveLocalCoreUrl() !== null) return true;
  return false;
}

function decodeBase64Bytes(b64: string): Uint8Array {
  const clean = b64.includes(",") ? (b64.split(",")[1] ?? "") : b64;
  const bin = Buffer.from(clean.trim(), "base64");
  return new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength);
}

function resolveForwardedAttachments(
  forwardedProps: Record<string, unknown>,
  topLevelAttachments?: unknown,
): ExtractedAttachmentPayload[] {
  const rawList = Array.isArray(forwardedProps.attachments)
    ? forwardedProps.attachments
    : Array.isArray(topLevelAttachments)
      ? topLevelAttachments
      : [];
  const out: ExtractedAttachmentPayload[] = [];
  for (const raw of rawList.slice(0, 10)) {
    if (typeof raw !== "object" || raw === null) continue;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `att-${out.length + 1}`;
    const filename =
      typeof item.filename === "string" && item.filename.trim()
        ? item.filename.trim()
        : typeof item.name === "string" && item.name.trim()
          ? item.name.trim()
          : "attachment";
    const mime =
      typeof item.mime === "string" && item.mime.trim()
        ? item.mime.trim()
        : "application/octet-stream";
    const bytes = typeof item.bytes === "number" && Number.isFinite(item.bytes) ? item.bytes : 0;
    const pageCount =
      typeof item.pageCount === "number" && Number.isFinite(item.pageCount)
        ? item.pageCount
        : undefined;
    if (typeof item.extractedText === "string" && (item.extractedText.trim().length > 0 || item.isScannedPdf === true)) {
      const sliced = item.extractedText.slice(0, MAX_EXTRACTED_ATTACHMENT_CHARS + 256);
      out.push({
        id,
        filename,
        mime,
        bytes,
        ...(pageCount !== undefined ? { pageCount } : {}),
        charCount: typeof item.charCount === "number" ? item.charCount : sliced.length,
        truncated: Boolean(item.truncated) || item.extractedText.length > sliced.length,
        isScannedPdf: Boolean(item.isScannedPdf),
        extractedText: sliced,
      });
      continue;
    }
    if (typeof item.contentBase64 === "string" && item.contentBase64.trim().length > 0) {
      const decoded = decodeBase64Bytes(item.contentBase64);
      const extracted = extractAttachmentTextFromBytes(decoded, filename, mime);
      out.push({
        id,
        filename,
        mime: extracted.mime,
        bytes: bytes || decoded.byteLength,
        ...(extracted.pageCount !== undefined ? { pageCount: extracted.pageCount } : {}),
        charCount: extracted.charCount,
        truncated: extracted.truncated,
        isScannedPdf: extracted.isScannedPdf,
        extractedText: extracted.extractedText,
      });
    }
  }
  return out;
}

function sameUrlOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

function readForwardedPolicyPreset(forwardedProps: Record<string, unknown>): string | null {
  const mrp = forwardedProps.modelRoutingPolicy;
  if (typeof mrp === "string" && mrp.trim()) return mrp.trim();
  if (typeof mrp === "object" && mrp !== null) {
    const preset = (mrp as { preset?: unknown }).preset;
    if (typeof preset === "string" && preset.trim()) return preset.trim();
  }
  if (typeof forwardedProps.policyPreset === "string" && forwardedProps.policyPreset.trim()) {
    return forwardedProps.policyPreset.trim();
  }
  return null;
}

function encodeSseEvent(event: Record<string, unknown>): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
}

function extractTextFromCorePayload(payload: Record<string, unknown>): string {
  const output = payload.output as Record<string, unknown> | undefined;
  const message = payload.message as Record<string, unknown> | undefined;
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const firstChoice = choices[0] as Record<string, unknown> | undefined;
  const choiceMsg = firstChoice?.message as Record<string, unknown> | undefined;
  const raw =
    (typeof output?.text === "string" && output.text) ||
    (typeof output?.reply === "string" && output.reply) ||
    (typeof payload.reply === "string" && payload.reply) ||
    (typeof payload.text === "string" && payload.text) ||
    (typeof message?.content === "string" && message.content) ||
    (typeof choiceMsg?.content === "string" && choiceMsg.content) ||
    (typeof payload.response === "string" && payload.response) ||
    "";
  return stripThinkingBlocks(raw);
}

function guestEventStream(events: Record<string, unknown>[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const ev of events) {
        controller.enqueue(encodeSseEvent(ev));
      }
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
    },
  });
}

const LOCAL_METADATA_TIMEOUT_MS = 1_500;

interface ResolvedDigitalExpertPersona {
  readonly agentId: string;
  readonly name: string;
  readonly roleLabel: string;
  readonly duty: string;
  readonly instructions: string;
  readonly mountedSkillIds: readonly string[];
  readonly systemPrompt: string;
}

interface ResolvedMountedSkill {
  readonly id: string;
  readonly name: string;
  readonly duty: string;
  readonly promptTemplate: string;
}

async function fetchLocalCoreJsonWithTimeout(
  url: string,
  timeoutMs: number,
  parentSignal?: AbortSignal | null,
): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) return null;
    parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as unknown;
    return typeof data === "object" && data !== null ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener("abort", onParentAbort);
  }
}

function readLocalizedProfileField(record: Record<string, unknown>, field: string): string {
  const direct = record[field];
  if (typeof direct === "string" && direct.trim().length > 0) {
    return direct.trim();
  }
  const display =
    typeof record.display === "object" && record.display !== null
      ? (record.display as Record<string, unknown>)
      : null;
  if (!display) return "";
  if (typeof display[field] === "string" && String(display[field]).trim().length > 0) {
    return String(display[field]).trim();
  }
  const fields =
    typeof display.fields === "object" && display.fields !== null
      ? (display.fields as Record<string, unknown>)
      : null;
  const entry =
    fields && typeof fields[field] === "object" && fields[field] !== null
      ? (fields[field] as Record<string, unknown>)
      : null;
  if (entry && typeof entry.text === "string" && entry.text.trim().length > 0) {
    return entry.text.trim();
  }
  return "";
}

function buildDigitalExpertPersona(
  agentId: string,
  profile: Record<string, unknown> | null,
  forwardedProps: Record<string, unknown>,
): ResolvedDigitalExpertPersona | null {
  if (!profile) return null;
  const name =
    readLocalizedProfileField(profile, "name") ||
    (typeof forwardedProps.agentName === "string" ? forwardedProps.agentName.trim() : "") ||
    agentId;
  const roleLabel =
    readLocalizedProfileField(profile, "roleLabel") ||
    (typeof forwardedProps.roleLabel === "string" ? forwardedProps.roleLabel.trim() : "");
  const duty =
    readLocalizedProfileField(profile, "duty") ||
    (typeof forwardedProps.duty === "string" ? forwardedProps.duty.trim() : "");
  const summaryRaw =
    (typeof profile.instructionsSummary === "string" && profile.instructionsSummary.trim()) ||
    (typeof profile.systemPrompt === "string" && profile.systemPrompt.trim()) ||
    (typeof profile.instructions === "string" && profile.instructions.trim()) ||
    "";
  const respRaw = profile.responsibilities;
  const responsibilities = Array.isArray(respRaw)
    ? respRaw
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim())
        .join("; ")
    : typeof respRaw === "string"
      ? respRaw.trim()
      : "";
  const instructions = [summaryRaw, responsibilities && responsibilities !== summaryRaw ? responsibilities : ""]
    .filter((part) => part.length > 0)
    .join(" ");
  const mountedSkillIds = Array.isArray(profile.mountedSkillIds)
    ? profile.mountedSkillIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    : [];

  const lead = roleLabel ? `You are ${name} (${roleLabel}).` : `You are ${name}.`;
  const segments = [lead];
  if (duty) segments.push(`Duty: ${duty}`);
  if (instructions) segments.push(`Responsibilities: ${instructions}`);

  return {
    agentId,
    name,
    roleLabel,
    duty,
    instructions,
    mountedSkillIds,
    systemPrompt: segments.join(" "),
  };
}

function extractSkillEntry(raw: unknown): ResolvedMountedSkill | null {
  if (typeof raw === "string" && raw.trim().length > 0) {
    const trimmed = raw.trim();
    return { id: trimmed, name: trimmed, duty: "", promptTemplate: "" };
  }
  if (typeof raw !== "object" || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const id =
    (typeof obj.skillId === "string" && obj.skillId.trim()) ||
    (typeof obj.id === "string" && obj.id.trim()) ||
    (typeof obj.name === "string" && obj.name.trim()) ||
    "";
  if (!id) return null;
  const name =
    (typeof obj.name === "string" && obj.name.trim()) ||
    (typeof obj.displayName === "string" && obj.displayName.trim()) ||
    (typeof obj.title === "string" && obj.title.trim()) ||
    id;
  const duty =
    (typeof obj.duty === "string" && obj.duty.trim()) ||
    (typeof obj.description === "string" && obj.description.trim()) ||
    (typeof obj.summary === "string" && obj.summary.trim()) ||
    "";
  const promptTemplate =
    (typeof obj.promptTemplate === "string" && obj.promptTemplate.trim()) ||
    (typeof obj.instructions === "string" && obj.instructions.trim()) ||
    (typeof obj.systemPrompt === "string" && obj.systemPrompt.trim()) ||
    (typeof obj.content === "string" && obj.content.trim()) ||
    "";
  return { id, name, duty, promptTemplate };
}

function resolveMountedSkills(
  payload: Record<string, unknown> | null,
  forwardedProps: Record<string, unknown>,
  personaSkillIds: readonly string[],
): ResolvedMountedSkill[] {
  const catalogById = new Map<string, ResolvedMountedSkill>();
  const registerPool = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      const parsed = extractSkillEntry(item);
      if (!parsed) continue;
      const prev = catalogById.get(parsed.id);
      catalogById.set(parsed.id, {
        id: parsed.id,
        name: parsed.name !== parsed.id || !prev ? parsed.name : prev.name,
        duty: parsed.duty || prev?.duty || "",
        promptTemplate: parsed.promptTemplate || prev?.promptTemplate || "",
      });
    }
  };

  if (payload) {
    registerPool(payload.mountable);
    registerPool(payload.skills);
    registerPool(payload.items);
    registerPool(payload.boundBySegment);
    registerPool(payload.mounted);
    registerPool(payload.mounts);
    registerPool(payload.activeMounts);
    registerPool(payload.temporary);
  }
  registerPool(forwardedProps.mountedSkills);

  const selectedIds = new Set<string>(personaSkillIds);
  if (Array.isArray(forwardedProps.mountedSkillIds)) {
    for (const id of forwardedProps.mountedSkillIds) {
      if (typeof id === "string" && id.trim().length > 0) selectedIds.add(id.trim());
    }
  }
  if (Array.isArray(forwardedProps.mountedSkills)) {
    for (const item of forwardedProps.mountedSkills) {
      const parsed = extractSkillEntry(item);
      if (parsed) selectedIds.add(parsed.id);
    }
  }
  if (payload) {
    for (const key of ["mounted", "mounts", "activeMounts", "temporary", "boundBySegment"] as const) {
      const arr = payload[key];
      if (!Array.isArray(arr)) continue;
      for (const item of arr) {
        if (typeof item === "object" && item !== null && "removedAt" in item && (item as { removedAt?: unknown }).removedAt) {
          continue;
        }
        const parsed = extractSkillEntry(item);
        if (parsed) selectedIds.add(parsed.id);
      }
    }
    for (const key of ["mountable", "skills", "items"] as const) {
      const arr = payload[key];
      if (!Array.isArray(arr)) continue;
      for (const item of arr) {
        if (typeof item !== "object" || item === null) continue;
        const rec = item as Record<string, unknown>;
        if (rec.mounted === true || rec.isMounted === true || rec.active === true) {
          const parsed = extractSkillEntry(rec);
          if (parsed) selectedIds.add(parsed.id);
        }
      }
    }
  }

  const resolved: ResolvedMountedSkill[] = [];
  for (const id of selectedIds) {
    resolved.push(catalogById.get(id) ?? { id, name: id, duty: "", promptTemplate: "" });
  }
  return resolved;
}

function createGuestLocalAguiFetch(
  selectedModel: string | null,
  selectedAgentId: string | null = null,
  policyHeader: string | null = null,
  authorization: string | null = null,
  requestSignal?: AbortSignal | null,
): HttpAgentFetchFn {
  return async (_url, init) => {
    const upstreamAbort = new AbortController();
    const abortUpstream = () => upstreamAbort.abort();
    if (requestSignal) {
      if (requestSignal.aborted) upstreamAbort.abort();
      else requestSignal.addEventListener("abort", abortUpstream, { once: true });
    }
    if (init.signal) {
      if (init.signal.aborted) upstreamAbort.abort();
      else init.signal.addEventListener("abort", abortUpstream, { once: true });
    }
    const mergedSignal = upstreamAbort.signal;
    const coreUrl = resolveLocalCoreUrl() ?? DEFAULT_LOCAL_CORE_URL;
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
    } catch {
      body = {};
    }

    const threadId =
      typeof body.threadId === "string" && body.threadId.length > 0
        ? body.threadId
        : `local-thr-${crypto.randomUUID()}`;
    const runId =
      typeof body.runId === "string" && body.runId.length > 0
        ? body.runId
        : crypto.randomUUID();
    const forwardedProps =
      typeof body.forwardedProps === "object" && body.forwardedProps !== null
        ? (body.forwardedProps as Record<string, unknown>)
        : {};
    const explicitChatThreadId =
      typeof forwardedProps.chatThreadId === "string" && forwardedProps.chatThreadId.trim().length > 0
        ? forwardedProps.chatThreadId.trim()
        : null;
    const chatThreadId = explicitChatThreadId ?? threadId;

    const forwardedAgentId =
      typeof forwardedProps.agentId === "string" && forwardedProps.agentId.trim().length > 0
        ? forwardedProps.agentId.trim()
        : null;
    const candidateAgentId = selectedAgentId ?? forwardedAgentId;
    const effectiveAgentId =
      candidateAgentId && candidateAgentId !== "default" ? candidateAgentId : null;

    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const normalizedMessages = rawMessages
      .filter((m): m is { role: string; content: unknown } => typeof m === "object" && m !== null)
      .map((m) => ({
        role: m.role === "assistant" || m.role === "system" ? m.role : "user",
        content: typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? ""),
      }));

    const resolvedAttachments = resolveForwardedAttachments(forwardedProps, body.attachments);
    const attachmentGrounding = formatAttachmentGroundingBlock(resolvedAttachments);
    // Locate an empty attachment-only turn before filtering. Otherwise its document
    // would be appended to the preceding user question on follow-ups.
    const lastUser = [...normalizedMessages].reverse().find((m) => m.role === "user");
    const rawLastUserMessage = lastUser?.content.trim() ? lastUser.content : "";
    if (attachmentGrounding) {
      if (lastUser) {
        lastUser.content = rawLastUserMessage ? `${rawLastUserMessage}\n\n${attachmentGrounding}` : attachmentGrounding;
      } else {
        normalizedMessages.push({ role: "user", content: attachmentGrounding });
      }
    }
    const llmMessages = normalizedMessages.filter((m) => m.content.trim().length > 0);
    const lastUserMessage = [...llmMessages].reverse().find((m) => m.role === "user")?.content ?? "";

    const events: Record<string, unknown>[] = [
      { type: EventType.RUN_STARTED, threadId, runId },
      { type: EventType.CUSTOM, name: "chat_thread_id", value: chatThreadId },
    ];

    const hasForwardedSkillHints =
      (Array.isArray(forwardedProps.mountedSkillIds) && forwardedProps.mountedSkillIds.length > 0) ||
      (Array.isArray(forwardedProps.mountedSkills) && forwardedProps.mountedSkills.length > 0);
    const shouldFetchMountableSkills =
      explicitChatThreadId !== null || effectiveAgentId !== null || hasForwardedSkillHints;

    const [agentProfilePayload, mountableSkillsPayload] = await Promise.all([
      effectiveAgentId
        ? fetchLocalCoreJsonWithTimeout(
            `${coreUrl}/api/agents/directory/${encodeURIComponent(effectiveAgentId)}/profile`,
            LOCAL_METADATA_TIMEOUT_MS,
            init.signal,
          )
        : Promise.resolve(null),
      shouldFetchMountableSkills
        ? fetchLocalCoreJsonWithTimeout(
            `${coreUrl}/api/threads/${encodeURIComponent(chatThreadId)}/mountable-skills`,
            LOCAL_METADATA_TIMEOUT_MS,
            init.signal,
          )
        : Promise.resolve(null),
    ]);

    const persona = effectiveAgentId
      ? buildDigitalExpertPersona(effectiveAgentId, agentProfilePayload, forwardedProps)
      : null;
    const mountedSkills = resolveMountedSkills(
      mountableSkillsPayload,
      forwardedProps,
      persona?.mountedSkillIds ?? [],
    );

    const systemSections: string[] = [];
    if (persona) {
      systemSections.push(persona.systemPrompt);
      events.push({
        type: EventType.CUSTOM,
        name: "active_digital_expert",
        value: {
          agentId: persona.agentId,
          name: persona.name,
          ...(persona.roleLabel ? { roleLabel: persona.roleLabel } : {}),
        },
      });
    }
    if (mountedSkills.length > 0) {
      const skillLines = mountedSkills.map((sk) => {
        const parts = [`- ${sk.name}`];
        if (sk.duty) parts.push(`Duty: ${sk.duty}`);
        if (sk.promptTemplate) parts.push(`Template: ${sk.promptTemplate}`);
        return parts.join(" | ");
      });
      systemSections.push(`Mounted Skills:\n${skillLines.join("\n")}`);
      events.push({
        type: EventType.CUSTOM,
        name: "mounted_skills",
        value: mountedSkills.map((sk) => ({
          skillId: sk.id,
          name: sk.name,
          ...(sk.duty ? { duty: sk.duty } : {}),
        })),
      });
    }

    const injectedSystemPrompt = systemSections.join("\n\n");
    if (injectedSystemPrompt.length > 0) {
      llmMessages.unshift({
        role: "system",
        content: injectedSystemPrompt,
      });
    }

    const assistantMessageId = `msg-${crypto.randomUUID()}`;
    let skillSummary: string | null = null;
    let mcpTurn: ReturnType<typeof buildGuestMcpTurn> | undefined;

    // 1. Local Skills / MCP tool invocation (explicit forwardedProps.skillInvoke or `/skill <name>`)
    const explicitSkill =
      typeof forwardedProps.skillInvoke === "object" && forwardedProps.skillInvoke !== null
        ? (forwardedProps.skillInvoke as { name?: string; arguments?: Record<string, unknown> })
        : null;
    const slashSkillMatch = /^\/(?:skill\s+)?([a-zA-Z0-9_.:/-]+)(?:\s+([\s\S]*))?$/.exec(
      rawLastUserMessage.trim(),
    );

    let toolToInvoke: { name: string; args: Record<string, unknown> } | null = null;
    if (explicitSkill?.name) {
      toolToInvoke = {
        name: explicitSkill.name,
        args: explicitSkill.arguments ?? { input: lastUserMessage },
      };
    } else if (slashSkillMatch?.[1]) {
      const candidateName = slashSkillMatch[1];
      const remainder = (slashSkillMatch[2] ?? "").trim();
      try {
        const toolsResp = await fetch(`${coreUrl}/v1/mcp/tools`, {
          method: "GET",
          signal: init.signal,
        });
        if (toolsResp.ok) {
          const toolsJson = (await toolsResp.json()) as {
            tools?: Array<{ name?: string; canonicalName?: string }>;
          };
          const matched = (toolsJson.tools ?? []).find(
            (t) => t.name === candidateName || t.canonicalName === candidateName,
          );
          if (matched?.name) {
            toolToInvoke = {
              name: matched.name,
              args: remainder ? { query: remainder, input: remainder } : {},
            };
          }
        }
      } catch {
        /* local MCP tool discovery optional */
      }
    }

    if (toolToInvoke) {
      const toolCallId = `call-${crypto.randomUUID()}`;
      const argsJson = JSON.stringify(toolToInvoke.args);
      events.push(
        {
          type: EventType.TOOL_CALL_START,
          toolCallId,
          toolCallName: toolToInvoke.name,
          parentMessageId: assistantMessageId,
        },
        {
          type: EventType.TOOL_CALL_ARGS,
          toolCallId,
          delta: argsJson,
        },
        {
          type: EventType.TOOL_CALL_END,
          toolCallId,
        },
      );
      try {
        const invokeResp = await fetch(`${coreUrl}/v1/mcp/invoke`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            toolName: toolToInvoke.name,
            arguments: toolToInvoke.args,
            securityMode: "local-only",
          }),
          signal: init.signal,
        });
        const invokePayload = (await invokeResp.json()) as Record<string, unknown>;
        const result = invokePayload.result ?? invokePayload.output;
        if (!invokeResp.ok || invokePayload.ok === false || result == null ||
            (invokePayload.egressScope != null && invokePayload.egressScope !== "local")) {
          throw new Error("本地工具未返回可用结果");
        }
        const resultContent = JSON.stringify(result);
        mcpTurn = buildGuestMcpTurn(llmMessages, lastUserMessage, toolToInvoke.name, result);
        events.push({
          type: EventType.TOOL_CALL_RESULT,
          messageId: `tool-msg-${crypto.randomUUID()}`,
          toolCallId,
          content: resultContent,
          role: "tool",
        });
        skillSummary = `技能 ${toolToInvoke.name} 执行结果：\n${resultContent}`;
      } catch (err) {
        const errorText = err instanceof Error ? err.message : "MCP_INVOKE_FAILED";
        events.push({
          type: EventType.TOOL_CALL_RESULT,
          messageId: `tool-msg-${crypto.randomUUID()}`,
          toolCallId,
          content: JSON.stringify({ ok: false, error: errorText }),
          role: "tool",
        });
        events.push({ type: EventType.RUN_ERROR, code: "MCP_INVOKE_FAILED", message: errorText });
        return guestEventStream(events);
      }
    }

    // 1a. Offline/local Canvas Template skill routing (UB-37):
    // When user asks for a Persona / Empathy Map / Journey Map / BMC / SWOT / HMW / Canvas,
    // instruct the local model to emit ONE valid ```canvas fenced block so ChatCanvasFabric
    // renders the interactive workshop canvas preview (with Maximize & Insert to Board).
    const trimmedUserPrompt = rawLastUserMessage.trim();
    const journeyIntent = toolToInvoke || explicitSkill
      ? null : localJourneyIntent(trimmedUserPrompt, rawMessages.slice(0, -1));
    if (journeyIntent === "clarify") {
      return guestEventStream([
        ...events,
        { type: EventType.TEXT_MESSAGE_START, messageId: assistantMessageId, role: "assistant" },
        { type: EventType.TEXT_MESSAGE_CONTENT, messageId: assistantMessageId, delta: journeyMapQuestion },
        { type: EventType.TEXT_MESSAGE_END, messageId: assistantMessageId },
        { type: EventType.RUN_FINISHED, threadId, runId },
      ]);
    }
    const detectedCanvasTemplate: { key: string; name: string; schemaHint: string } | null = (() => {
      if (toolToInvoke || explicitSkill) return null;
      if (journeyIntent === "canvas") return journeyMapTemplate;
      const target = localCanvasTarget(trimmedUserPrompt);
      if (/用户画像|人物画像|\bpersona\b/i.test(target)) {
        return {
          key: "persona",
          name: "用户画像卡 (Persona)",
          schemaHint: [
            "请直接输出且仅输出一个 ```canvas 代码块（不要重复输出第二个代码块），格式必须严格如下：",
            "```canvas",
            "模板: persona",
            "姓名: <中文姓名>",
            "性别: <男/女>",
            "年龄: <如 34 岁>",
            "区域: <城市>",
            "教育水平: <学历>",
            "职位: <职位>",
            "行业: <行业>",
            "家庭情况: <简短描述>",
            "收入水平: <年薪或月薪区间>",
            "",
            "## 用户描述",
            "- <便签1>",
            "- <便签2>",
            "- <便签3>",
            "",
            "## 目标和需求",
            "- <便签1>",
            "- <便签2>",
            "- <便签3>",
            "",
            "## 行为与偏好",
            "- <便签1>",
            "- <便签2>",
            "- <便签3>",
            "",
            "## 痛点和挑战",
            "- <便签1>",
            "- <便签2>",
            "- <便签3>",
            "",
            "## 动机",
            "- <便签1>",
            "- <便签2>",
            "- <便签3>",
            "",
            "## 影响因素",
            "- <便签1>",
            "- <便签2>",
            "- <便签3>",
            "```",
          ].join("\n"),
        };
      }
      if (/同理心地图|empathy\s*map/i.test(target)) {
        return {
          key: "empathy-map",
          name: "同理心地图 (Empathy Map)",
          schemaHint: [
            "请直接输出且仅输出一个 ```canvas 代码块（不要重复输出第二个代码块），格式如下：",
            "```canvas",
            "模板: empathy-map",
            "## 听到什么",
            "- <要点>",
            "## 看到什么",
            "- <要点>",
            "## 说和做",
            "- <要点>",
            "## 所思所感",
            "- <要点>",
            "## 痛点",
            "- <要点>",
            "## 收获",
            "- <要点>",
            "```",
          ].join("\n"),
        };
      }
      if (/商业模式画布|商业画布|business\s*model\s*canvas|\bbmc\b/i.test(target)) {
        return {
          key: "bmc",
          name: "商业模式画布 (BMC)",
          schemaHint:
            "请直接输出且仅输出一个 ```canvas 代码块，首行写 `模板: bmc`，随后用 `## 客户细分`、`## 价值主张`、`## 渠道通路`、`## 客户关系`、`## 收入来源`、`## 核心资源`、`## 关键业务`、`## 重要合作`、`## 成本结构` 与 `- 便签要点` 填写。",
        };
      }
      if (/\bswot\b|优势劣势分析/i.test(target)) {
        return {
          key: "swot",
          name: "SWOT 分析画布",
          schemaHint:
            "请直接输出且仅输出一个 ```canvas 代码块，首行写 `模板: swot`，包含 `## 优势`、`## 劣势`、`## 机会`、`## 威胁` 四个分区与 `- 便签要点`。",
        };
      }
      return null;
    })();

    if (detectedCanvasTemplate) {
      const canvasToolCallId = `call-canvas-${crypto.randomUUID()}`;
      events.push(
        {
          type: EventType.TOOL_CALL_START,
          toolCallId: canvasToolCallId,
          toolCallName: "wx_canvas_update",
          parentMessageId: assistantMessageId,
        },
        {
          type: EventType.TOOL_CALL_ARGS,
          toolCallId: canvasToolCallId,
          delta: JSON.stringify({
            templateKey: detectedCanvasTemplate.key,
            templateName: detectedCanvasTemplate.name,
            mode: "local-canvas-template",
          }),
        },
        {
          type: EventType.TOOL_CALL_END,
          toolCallId: canvasToolCallId,
        },
        {
          type: EventType.TOOL_CALL_RESULT,
          messageId: `tool-msg-${crypto.randomUUID()}`,
          toolCallId: canvasToolCallId,
          content: JSON.stringify({
            ok: true,
            templateKey: detectedCanvasTemplate.key,
            templateName: detectedCanvasTemplate.name,
          }),
          role: "tool",
        },
      );
      llmMessages.unshift({
        role: "system",
        content: `你是 WorkspaceX 画布协作助手。用户要求生成「${detectedCanvasTemplate.name}」。\n${detectedCanvasTemplate.schemaHint}\n严格遵守围栏语法，每个分区提供 2-4 条简洁、具体、可直接贴在白板便签上的中文内容，禁止在回复中输出重复的第二个 canvas 代码块。`,
      });
    }

    // 1b. Image-generation skill auto-routing (UB-26):
    // When user asks to generate/draw an image, invoke the `image-generate` skill via workspacex-core
    // (`POST /_core/models/image/generate`) following active Plan A/B/C/D routing (local FLUX.2 Klein 4B / cloud + fallback).
    const wantsImageGenerate =
      !toolToInvoke &&
      !explicitSkill &&
      !detectedCanvasTemplate &&
      (/(?:生成|画|绘制|创作|做)一?[张幅个只份]?(?:关于|显示|展示)?[\s\S]{0,24}(?:图片|插画|海报|配图|图)|(?:generate|create|draw|make)\s+(?:an?\s+)?(?:image|picture|illustration|photo)/i.test(
        trimmedUserPrompt,
      ));

    if (wantsImageGenerate) {
      const resolvedPresetForImage =
        readForwardedPolicyPreset(forwardedProps) ??
        (policyHeader && VALID_POLICY_PRESETS.has(policyHeader) ? policyHeader : undefined);
      const imageToolCallId = `call-img-${crypto.randomUUID()}`;
      events.push(
        {
          type: EventType.TOOL_CALL_START,
          toolCallId: imageToolCallId,
          toolCallName: "image-generate",
          parentMessageId: assistantMessageId,
        },
        {
          type: EventType.TOOL_CALL_ARGS,
          toolCallId: imageToolCallId,
          delta: JSON.stringify({
            prompt: rawLastUserMessage.trim(),
            policyPreset: resolvedPresetForImage ?? "local-only",
          }),
        },
        {
          type: EventType.TOOL_CALL_END,
          toolCallId: imageToolCallId,
        },
      );
      try {
        const imgResp = await fetch(`${coreUrl}/_core/models/image/generate`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(resolvedPresetForImage ? { "x-workspacex-model-policy": resolvedPresetForImage } : {}),
            ...(authorization ? { Authorization: authorization } : {}),
          },
          body: JSON.stringify({
            prompt: rawLastUserMessage.trim(),
            ...(resolvedPresetForImage ? { policyPreset: resolvedPresetForImage } : {}),
          }),
          signal: init.signal,
        });
        const imgData = (await imgResp.json().catch(() => ({}))) as {
          ok?: boolean;
          imageUrl?: string;
          model?: string;
          provider?: string;
          target?: string;
          policyPreset?: string;
          fallbackUsed?: boolean;
          error?: string;
        };
        events.push({
          type: EventType.TOOL_CALL_RESULT,
          messageId: `tool-msg-${crypto.randomUUID()}`,
          toolCallId: imageToolCallId,
          content: JSON.stringify(imgData),
          role: "tool",
        });
        const replyMarkdown =
          imgResp.ok && imgData.ok && imgData.imageUrl
            ? `![${rawLastUserMessage.trim().slice(0, 48)}](${imgData.imageUrl})\n\n> 已调用生图技能（\`image-generate\`）· 模型：\`${imgData.model ?? "flux2-klein-4b"}\`（${imgData.target === "cloud" ? "云端" : "本机"}${imgData.fallbackUsed ? " · 云端不可用已回退本机" : ""}）`
            : `已触发「生图技能（image-generate）」，但当前未能完成出图：${imgData.error ?? `HTTP ${imgResp.status}`}。`;
        events.push(
          { type: EventType.TEXT_MESSAGE_START, messageId: assistantMessageId, role: "assistant" },
          { type: EventType.TEXT_MESSAGE_CONTENT, messageId: assistantMessageId, delta: replyMarkdown },
          { type: EventType.TEXT_MESSAGE_END, messageId: assistantMessageId },
          { type: EventType.RUN_FINISHED, threadId, runId },
        );
        return guestEventStream(events);
      } catch (imgErr) {
        const errText = imgErr instanceof Error ? imgErr.message : "IMAGE_GENERATE_FAILED";
        events.push(
          {
            type: EventType.TOOL_CALL_RESULT,
            messageId: `tool-msg-${crypto.randomUUID()}`,
            toolCallId: imageToolCallId,
            content: JSON.stringify({ ok: false, error: errText }),
            role: "tool",
          },
          { type: EventType.TEXT_MESSAGE_START, messageId: assistantMessageId, role: "assistant" },
          {
            type: EventType.TEXT_MESSAGE_CONTENT,
            messageId: assistantMessageId,
            delta: `已触发「生图技能（image-generate）」，但连接本地生图运行时失败（${errText}）。`,
          },
          { type: EventType.TEXT_MESSAGE_END, messageId: assistantMessageId },
          { type: EventType.RUN_FINISHED, threadId, runId },
        );
        return guestEventStream(events);
      }
    }

    // 2. Call workspacex-core (/v1/runtime/execute -> fallback /_core/models/chat) with think: false
    let assistantText = "";
    let runtimeError: { message: string; code: string } | null = null;
    const forwardedPolicyPreset =
      typeof forwardedProps.policyPreset === "string" &&
      VALID_POLICY_PRESETS.has(forwardedProps.policyPreset)
        ? forwardedProps.policyPreset
        : undefined;
    const forwardedExecutionMode =
      typeof forwardedProps.executionMode === "string" &&
      VALID_EXECUTION_MODES.has(forwardedProps.executionMode)
        ? forwardedProps.executionMode
        : forwardedPolicyPreset === "local-only"
          ? "local-only"
          : undefined;
    const forwardedCloudAuthorized =
      typeof forwardedProps.cloudAuthorized === "boolean"
        ? forwardedProps.cloudAuthorized
        : forwardedPolicyPreset !== undefined
          ? false
          : undefined;
    const explicitZeroSilentFallback =
      Boolean(mcpTurn) ||
      forwardedExecutionMode !== undefined ||
      forwardedPolicyPreset !== undefined ||
      forwardedCloudAuthorized === false;
    const runtimePolicyFields: Record<string, unknown> = mcpTurn
      ? {
          executionMode: mcpTurn.executionMode,
          cloudAuthorized: mcpTurn.cloudAuthorized,
        }
      : {
          ...(forwardedExecutionMode !== undefined && { executionMode: forwardedExecutionMode }),
          ...(forwardedCloudAuthorized !== undefined && {
            cloudAuthorized: forwardedCloudAuthorized,
          }),
          ...(typeof forwardedProps.sensitive === "boolean" && {
            sensitive: forwardedProps.sensitive,
          }),
        };

    const basePrompt = mcpTurn?.input.prompt ?? lastUserMessage;
    const effectivePrompt =
      injectedSystemPrompt.length > 0 ? `${injectedSystemPrompt}\n\n${basePrompt}` : basePrompt;

    // 2.0 Hard fail-closed for Plan B / C on unauthenticated guest sessions:
    // never silently fall back to local `qwen3.5:4b` when user explicitly selected cloud Plan B/C.
    const resolvedGuestPolicyPreset =
      readForwardedPolicyPreset(forwardedProps) ??
      (policyHeader && VALID_POLICY_PRESETS.has(policyHeader) ? policyHeader : undefined);
    const hasRealCloudBearer =
      Boolean(authorization) &&
      authorization?.trim() !== "Bearer guest-local-offline";
    if (
      (resolvedGuestPolicyPreset === "hybrid-cn" ||
        resolvedGuestPolicyPreset === "hybrid-flagship") &&
      !hasRealCloudBearer
    ) {
      const planCode = resolvedGuestPolicyPreset === "hybrid-flagship" ? "C" : "B";
      const authNotice = `当前已选择套餐 ${planCode}（WorkspaceX 远端云端模型），本机尚未登录 WorkspaceX 账号。请先登录或免费注册后再使用远端模型，系统不会默认回退到本地模型。\n\nPlan ${planCode} (WorkspaceX Cloud) is selected, but you are not signed in. Please sign in or register first—silent fallback to the local model is disabled.`;
      events.push(
        {
          type: EventType.TEXT_MESSAGE_START,
          messageId: assistantMessageId,
          role: "assistant",
        },
        {
          type: EventType.TEXT_MESSAGE_CONTENT,
          messageId: assistantMessageId,
          delta: authNotice,
        },
        {
          type: EventType.TEXT_MESSAGE_END,
          messageId: assistantMessageId,
        },
        {
          type: EventType.RUN_FINISHED,
          threadId,
          runId,
        },
      );
      return guestEventStream(events);
    }

    // 2a. Prefer real token-by-token SSE streaming via workspacex-core `POST /_core/models/chat/stream`
    // unless the caller explicitly set `cloudAuthorized: false` on a non-local policy (handled by `/v1/runtime/execute` fail-closed gate).
    const allowCoreStreaming =
      forwardedCloudAuthorized !== false ||
      forwardedExecutionMode === "local-only" ||
      forwardedPolicyPreset === "local-only" ||
      Boolean(mcpTurn);

    if (allowCoreStreaming) {
      const streamHeaders: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      };
      if (authorization) {
        streamHeaders.Authorization = authorization;
      }
      const effectiveStreamPolicy =
        mcpTurn || forwardedExecutionMode === "local-only"
          ? "local-only"
          : (policyHeader ?? forwardedPolicyPreset ?? null);
      if (effectiveStreamPolicy) {
        streamHeaders["x-workspacex-model-policy"] = effectiveStreamPolicy;
      }
      if (selectedModel) {
        streamHeaders["x-workspacex-selected-model"] = selectedModel;
      }
      try {
        const streamResp = await fetch(`${coreUrl}/_core/models/chat/stream`, {
          method: "POST",
          headers: streamHeaders,
          body: JSON.stringify({
            threadId,
            runId,
            model: selectedModel ?? undefined,
            messages: mcpTurn?.input.messages ?? llmMessages,
            forwardedProps: {
              ...forwardedProps,
              chatThreadId,
              // The final user-role message may include a document or be MCP evidence.
              // Keep the human text (including an attachment-only empty turn) for history.
              localOriginalUserText: attachmentGrounding || mcpTurn ? rawLastUserMessage : undefined,
              ...(effectiveStreamPolicy ? { policyPreset: effectiveStreamPolicy } : {}),
              hasLocalAttachment:
                Boolean(forwardedProps.hasLocalAttachment) || resolvedAttachments.length > 0,
            },
          }),
          signal: mergedSignal,
        });
        const respCt = streamResp.headers.get("content-type") ?? "";
        if (streamResp.ok && respCt.includes("text/event-stream") && streamResp.body) {
          const upstreamBody = streamResp.body;
          const encoder = new TextEncoder();
          const decoder = new TextDecoder();
          let activeReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
          const sseStream = new ReadableStream<Uint8Array>({
            async start(controller) {
              for (const ev of events) {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
              }
              const reader = upstreamBody.getReader();
              activeReader = reader;
              let buffer = "";
              let sawRunFinished = false;
              let sawRunError = false;
              try {
                while (true) {
                  const { value, done } = await reader.read();
                  if (done) break;
                  buffer += decoder.decode(value, { stream: true });
                  let nlIdx = buffer.indexOf("\n");
                  while (nlIdx !== -1) {
                    const rawLine = buffer.slice(0, nlIdx).trim();
                    buffer = buffer.slice(nlIdx + 1);
                    nlIdx = buffer.indexOf("\n");
                    if (!rawLine.startsWith("data:")) continue;
                    const dataStr = rawLine.slice(5).trim();
                    if (!dataStr || dataStr === "[DONE]") continue;
                    try {
                      const ev = JSON.parse(dataStr) as Record<string, unknown>;
                      const evType = ev.type;
                      if (
                        evType === EventType.RUN_STARTED ||
                        evType === "RUN_STARTED" ||
                        ((evType === EventType.CUSTOM || evType === "CUSTOM") &&
                          ev.name === "chat_thread_id")
                      ) {
                        continue;
                      }
                      if (evType === EventType.RUN_FINISHED || evType === "RUN_FINISHED") {
                        sawRunFinished = true;
                      }
                      if (evType === EventType.RUN_ERROR || evType === "RUN_ERROR") {
                        sawRunError = true;
                      }
                      controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
                    } catch {
                      // Skip malformed SSE frames without aborting the stream.
                    }
                  }
                }
                const tail = buffer.trim();
                if (tail.startsWith("data:")) {
                  const dataStr = tail.slice(5).trim();
                  if (dataStr && dataStr !== "[DONE]") {
                    try {
                      const ev = JSON.parse(dataStr) as Record<string, unknown>;
                      if (ev.type === EventType.RUN_FINISHED || ev.type === "RUN_FINISHED") {
                        sawRunFinished = true;
                      }
                      if (ev.type === EventType.RUN_ERROR || ev.type === "RUN_ERROR") {
                        sawRunError = true;
                      }
                      if (
                        ev.type !== EventType.RUN_STARTED &&
                        ev.type !== "RUN_STARTED" &&
                        !(
                          (ev.type === EventType.CUSTOM || ev.type === "CUSTOM") &&
                          ev.name === "chat_thread_id"
                        )
                      ) {
                        controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
                      }
                    } catch {
                      /* ignore trailing partial frame */
                    }
                  }
                }
                if (!sawRunFinished && !sawRunError) {
                  controller.enqueue(
                    encoder.encode(
                      `data: ${JSON.stringify({ type: EventType.RUN_FINISHED, threadId, runId })}\n\n`,
                    ),
                  );
                }
              } catch (streamErr) {
                if (!mergedSignal.aborted) {
                  const msg =
                    streamErr instanceof Error ? streamErr.message : "LOCAL_STREAM_INTERRUPTED";
                  try {
                    controller.enqueue(
                      encoder.encode(
                        `data: ${JSON.stringify({ type: EventType.RUN_ERROR, code: "LOCAL_STREAM_INTERRUPTED", message: msg })}\n\n`,
                      ),
                    );
                  } catch {
                    /* client already closed stream */
                  }
                }
              } finally {
                requestSignal?.removeEventListener("abort", abortUpstream);
                init.signal?.removeEventListener("abort", abortUpstream);
                try {
                  reader.releaseLock();
                } catch {
                  /* ignore */
                }
                try {
                  controller.close();
                } catch {
                  /* ignore */
                }
              }
            },
            cancel() {
              upstreamAbort.abort();
              if (activeReader) {
                void activeReader.cancel().catch(() => undefined);
              }
            },
          });
          return new Response(sseStream, {
            status: 200,
            headers: {
              "Content-Type": "text/event-stream; charset=utf-8",
              "Cache-Control": "no-cache, no-transform",
              "X-Accel-Buffering": "no",
            },
          });
        }
      } catch {
        // Never fall through to non-streaming `/v1/runtime/execute` when the client aborted/stopped!
        if (mergedSignal.aborted) {
          return guestEventStream([]);
        }
        // Fall back to `/v1/runtime/execute` when streaming endpoint is unavailable (e.g., unit test stubs).
      }
    }

    if (mergedSignal.aborted) {
      return guestEventStream([]);
    }

    try {
      const execResp = await fetch(`${coreUrl}/v1/runtime/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          capability: "text.generate",
          slotId: typeof forwardedProps.slotId === "string" ? forwardedProps.slotId : "chat.fast",
          preferredModelId: selectedModel ?? undefined,
          hasLocalAttachment: Boolean(forwardedProps.hasLocalAttachment) || resolvedAttachments.length > 0,
          ...runtimePolicyFields,
          input: {
            messages: mcpTurn?.input.messages ?? llmMessages,
            prompt: effectivePrompt,
            think: false,
            model: selectedModel ?? undefined,
          },
        }),
        signal: init.signal,
      });

      if (execResp.ok) {
        const execData = (await execResp.json()) as Record<string, unknown>;
        if (execData.ok === false) {
          runtimeError = {
            code: typeof execData.errorCode === "string" ? execData.errorCode : "LOCAL_RUNTIME_ERROR",
            message:
              typeof execData.errorMessage === "string"
                ? execData.errorMessage
                : "本地运行时执行失败",
          };
        } else {
          assistantText = extractTextFromCorePayload(execData);
        }
      } else if (execResp.status !== 404 && execResp.status !== 405 && execResp.status !== 501) {
        const errPayload = (await execResp.json().catch(() => null)) as Record<
          string,
          unknown
        > | null;
        if (
          errPayload &&
          (errPayload.ok === false ||
            typeof errPayload.errorCode === "string" ||
            typeof errPayload.errorMessage === "string")
        ) {
          runtimeError = {
            code:
              typeof errPayload.errorCode === "string"
                ? errPayload.errorCode
                : "LOCAL_RUNTIME_ERROR",
            message:
              typeof errPayload.errorMessage === "string"
                ? errPayload.errorMessage
                : `本地运行时策略拒绝（HTTP ${execResp.status}）`,
          };
        } else if (explicitZeroSilentFallback && !skillSummary) {
          runtimeError = {
            code: "LOCAL_RUNTIME_UNAVAILABLE",
            message: `本地运行时不可用（HTTP ${execResp.status}），已按零静默回退策略阻断外发。`,
          };
        }
      } else if (explicitZeroSilentFallback && !skillSummary) {
        runtimeError = {
          code: "LOCAL_RUNTIME_UNAVAILABLE",
          message: `本地运行时端点不可用（HTTP ${execResp.status}），已按零静默回退策略阻断外发。`,
        };
      }
    } catch (execErr) {
      if (explicitZeroSilentFallback && !skillSummary) {
        runtimeError = {
          code: "LOCAL_RUNTIME_UNAVAILABLE",
          message:
            execErr instanceof Error
              ? `无法连接本地 AI 运行时（${execErr.message}），已按零静默回退策略阻断外发，请检查模型管理状态。`
              : "无法连接本地 AI 运行时，已按零静默回退策略阻断外发，请检查模型管理状态。",
        };
      }
    }

    // The legacy chat endpoint reselects a target. Keep local tool data and Preset A/B/C/D zero-silent-fallback turns fail-closed.
    if (!assistantText && !runtimeError && !explicitZeroSilentFallback) {
      try {
        const chatResp = await fetch(`${coreUrl}/_core/models/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: selectedModel ?? "qwen3.5:4b",
            messages: llmMessages,
            think: false,
            stream: false,
          }),
          signal: init.signal,
        });
        if (chatResp.ok) {
          const chatData = (await chatResp.json()) as Record<string, unknown>;
          assistantText = extractTextFromCorePayload(chatData);
        } else {
          runtimeError = {
            code: "LOCAL_RUNTIME_UNAVAILABLE",
            message: `本地模型服务返回 HTTP ${chatResp.status}`,
          };
        }
      } catch (err) {
        if (!skillSummary) {
          runtimeError = {
            code: "LOCAL_RUNTIME_UNAVAILABLE",
            message:
              err instanceof Error
                ? `无法连接本地 AI 运行时（${err.message}），请检查模型管理状态。`
                : "无法连接本地 AI 运行时，请检查模型管理状态。",
          };
        }
      }
    }

    if (!assistantText && skillSummary) {
      assistantText = skillSummary;
      runtimeError = null;
    }

    if (runtimeError && !assistantText) {
      events.push({
        type: EventType.RUN_ERROR,
        message: runtimeError.message,
        code: runtimeError.code,
      });
    } else {
      events.push(
        {
          type: EventType.TEXT_MESSAGE_START,
          messageId: assistantMessageId,
          role: "assistant",
        },
        {
          type: EventType.TEXT_MESSAGE_CONTENT,
          messageId: assistantMessageId,
          delta: assistantText || "已完成本地处理。",
        },
        {
          type: EventType.TEXT_MESSAGE_END,
          messageId: assistantMessageId,
        },
        {
          type: EventType.RUN_FINISHED,
          threadId,
          runId,
        },
      );
    }

    return guestEventStream(events);
  };
}

/**
 * 2026-08-25（#2026 翻转后 devapp 实测）：本 handler 在**服务端**给 `HttpAgent` 的
 * 出站地址。生产同机拓扑（Caddy 同源反代）下不能用 `apiBaseUrl()`（= 公网
 * `NEXT_PUBLIC_API_URL`）——那会让 Next 服务端绕公网打回同一台 Caddy，而
 * `/api/copilotkit/*` 恰好整段是本 handler 自己的 basePath，Caddy 把请求送回
 * Next 自己，稳定拿到 404 HTML，用户侧表现为发消息即 RUN_ERROR（真实事故，
 * wire 抓包定位）。deploy.env 里现成的 `APP_API_PORT`（provision.sh 单一声明处，
 * systemd EnvironmentFile 注入）就是内网 NestJS 端口——存在时直连 127.0.0.1
 * 回环，一跳到位，不经 Caddy。
 *
 * ⚠ issue #2318（fullstack-smoke 2/2 稳定复现，新注册组织首条个人 chat 消息）：
 * `APP_API_PORT` 不存在时落到 `apiBaseUrl()` 的分支，同样可能是「同源自反代」拓扑——
 * `apps/web/playwright.fullstack-smoke.config.ts` 就把 `NEXT_PUBLIC_API_URL` 设成
 * Next 自己的 origin，靠 `NEXT_PUBLIC_API_PATH_PREFIX`（`next.config.mjs` 的 rewrite）
 * 转发到真实 API——这与 `apiUrl()`/`buildUrl()`（`api-client.ts`）覆盖的是**同一条**
 * 同源代理约定。之前这里直接拼 `${apiBaseUrl()}/copilotkit/agui`，跳过了 prefix，
 * 请求落在 Next 自己身上、没有匹配的页面/rewrite，于是拿到字面 404 HTML——与生产
 * Caddy 场景同一根因的另一种拓扑。现在两个分支都不假设“裸 origin 就是终点”：
 * 走 `APP_API_PORT` 直连时它本来就是 apps/api 的真实地址，不需要 prefix；落到
 * `apiBaseUrl()` 时必须像其它任何真实 API 调用一样带上 prefix，否则同源代理这条路
 * 就是断的。纯拼接逻辑（含单测）在 `@/lib/copilotkit-v2-agui-url`——这个文件是
 * route handler，不允许导出额外名字。
 */
function aguiUrl(path: string): string {
  const serverInternal = process.env.API_INTERNAL_URL?.trim().replace(/\/$/, "");
  return buildAguiUrl(path, {
    internalPort: process.env.APP_API_PORT,
    apiBaseUrl: serverInternal || apiBaseUrl(),
    pathPrefix: process.env.NEXT_PUBLIC_API_PATH_PREFIX,
  });
}

/**
 * issue #2023（差距清单第 4 项）—— 浏览器侧选中的 agent id 优先；
 * issue #2038 —— env 缺失/配错不再是整条轨道的死刑。
 *
 * `copilotkit-v2-agent-header.ts` 头注已经记录了为什么是 header、不是 query param
 * （CopilotKit 协议没有把 query 参数透传给 remoteEndpoint URL 的机制，`HttpAgent.url`
 * 在构造时就固定了）。这里读的是**浏览器发给 `/api/copilotkit/*` 这条请求**自己的
 * header（`request.headers`，与下面读 `authorization` 是同一个 `Request` 对象、
 * 同一条已验证可靠的通道），不是下游 `/copilotkit/agui` 的 query string——那条
 * query string 仍然存在，只是它的值现在从这里派生。
 *
 * 三种产出（devapp 实测事故 #2038 后的形状，服务端解析逻辑见
 * `copilotkit-agui.controller.ts` 的 `resolveEffectiveAgentId`）：
 * - header 有选择 → `?agentId=<选中>`（严格：用户点了谁就是谁，选错诚实报错）；
 * - 没选择但 env 配了 → `?agentId=<env>&agentIdSource=env-default`——**标记来源**，
 *   让服务端知道这个值是配置兜底而非用户意志：在请求方 org 下解析得到就用
 *   （向后兼容），解析不到（devapp 真实事故：被配成 `agent_versions.id`）落到
 *   org 动态默认并记警告日志，而不是把配置错误变成用户可见故障；
 * - 两者都没有 → 空 query，服务端按请求 principal 的 org 解析动态默认（原先这里
 *   直接 throw "COPILOTKIT_V2_AGENT_ID is required"，等于强制每个部署配一个
 *   全局单值——多租户天然不成立，现已由服务端 org 级解析取代）。
 *
 * 三态分支的纯函数本体在 `@/lib/copilotkit-v2-agent-query`（route.ts 不允许导出
 * 额外名字，单测在 `tests/copilotkit-v2-agent-query.test.ts`）。
 */
function resolveAgentQuery(request: Request): string {
  return buildAguiAgentQuery(
    request.headers.get(COPILOTKIT_V2_SELECTED_AGENT_HEADER),
    process.env.COPILOTKIT_V2_AGENT_ID,
  );
}

/**
 * ⚠ 已知边界（issue #2023 任务说明，2026-08-25 实测确认，如实登记，不在本任务内解决）：
 * `agent_versions` 按 org RLS 隔离，一个 org 选中的 agent id 对另一个 org 可能根本不
 * 可见/不存在——`resolvePublished(orgId, agentId)`（`copilotkit-agui.controller.ts`
 * 下游）会诚实地 404/`AGENT_NOT_FOUND`，不会跨租户泄漏。本任务只解决"浏览器侧能不能
 * 选、选完会不会真的路由过去"，不解决"选出来的候选列表在多租户场景下该怎么过滤"这个
 * 更大的问题——候选本身来自 `listCapabilities(orgId, "agent")`，已经按请求方所在 org
 * 过滤过，本层不需要也不应该重复这条判断。
 */
async function augmentDesktopBodyWithEdgeKg(
  coreUrl: string,
  parsedBody: Record<string, unknown> | null,
  forwardedProps: Record<string, unknown>,
): Promise<string | null> {
  if (!parsedBody || !Array.isArray(parsedBody.messages)) return null;
  const messages = [...parsedBody.messages];
  let userIdx = -1;
  let userText = "";
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (typeof m === "object" && m !== null && (m as { role?: unknown }).role === "user") {
      const c = (m as { content?: unknown }).content;
      if (typeof c === "string" && c.trim().length > 0) {
        userIdx = i;
        userText = c;
        break;
      }
    }
  }
  if (userIdx < 0 || !userText) return null;

  const threadId =
    (typeof parsedBody.threadId === "string" && parsedBody.threadId.trim()) ||
    (typeof forwardedProps.chatThreadId === "string" && forwardedProps.chatThreadId.trim()) ||
    "local-desktop-thread";

  // Fire-and-forget post-turn ingestion into L0/L1 local Knowledge Graph
  void fetch(`${coreUrl}/api/knowledge-graph/edge/ingest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      scopeKind: "chat_session",
      scopeId: threadId,
      sourceKind: "chat_message",
      sourceRef: `msg-${Date.now()}`,
      text: userText.trim(),
      useLlm: false,
    }),
  }).catch(() => {});

  // Fast <200ms pre-turn 5-way hybrid recall across L0 + L1 + offline Org Brain mirror
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 200);
    const res = await fetch(`${coreUrl}/api/knowledge-graph/edge/recall`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: userText.trim(), threadId, topK: 5 }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as { items?: Array<{ scope?: string; kind?: string; statement?: string }> };
    const items = Array.isArray(data.items) ? data.items.filter((it) => Boolean(it.statement)) : [];
    if (items.length === 0) return null;
    const lines = items.map((it, idx) => `${idx + 1}. [${it.scope ?? "personal"}/${it.kind ?? "fact"}] ${it.statement}`).join("\n");
    messages[userIdx] = {
      ...(messages[userIdx] as Record<string, unknown>),
      content: `${userText}\n\n[本地知识图谱与组织大脑已召回记忆（优先参考）]\n${lines}`,
    };
    // Preserve the exact user turn for local history. Only the model sees recall.
    return JSON.stringify({
      ...parsedBody,
      messages,
      forwardedProps: { ...forwardedProps, localOriginalUserText: userText },
    });
  } catch {
    return null;
  }
}

function createAuthenticatedAguiFetch(
  targetAguiUrl: string,
  coreUrl: string | null,
  request: Request,
): HttpAgentFetchFn {
  const authorization = request.headers.get("authorization");
  const selectedModel =
    request.headers.get("x-workspacex-selected-model")?.trim() ||
    request.headers.get("x-workspacex-model")?.trim() ||
    null;
  const policyHeader = request.headers.get("x-workspacex-model-policy")?.trim() || null;

  return async (url, init) => {
    let parsedBody: Record<string, unknown> | null = null;
    if (typeof init.body === "string" && init.body.trim().startsWith("{")) {
      try {
        parsedBody = JSON.parse(init.body) as Record<string, unknown>;
      } catch {
        parsedBody = null;
      }
    }
    const forwardedProps =
      parsedBody && typeof parsedBody.forwardedProps === "object" && parsedBody.forwardedProps !== null
        ? (parsedBody.forwardedProps as Record<string, unknown>)
        : {};
    const forwardedPreset = readForwardedPolicyPreset(forwardedProps);

    // Fix Desktop Tauri self-loop: when API_INTERNAL_URL points back to the local workspacex-core
    // gateway (`http://127.0.0.1:<gw>/api`), fetching `${gw}/api/copilotkit/agui` loops back into
    // Next.js `/api/copilotkit/[[...slug]]` (404) because `gateway.rs` routes `/api/copilotkit*`
    // to the web sidecar. Route directly to `POST ${coreUrl}/api/copilotkit` (`core_copilotkit_stream`)
    // instead, and also use `coreUrl` when Plan A (`local-only`), Plan D (`custom` BYOK), or local-only
    // attachments are explicitly active on Desktop.
    let targetPathLoopsCopilotPrefix = false;
    try {
      targetPathLoopsCopilotPrefix = new URL(targetAguiUrl).pathname.startsWith("/api/copilotkit/");
    } catch {
      targetPathLoopsCopilotPrefix = targetAguiUrl.includes("/api/copilotkit/");
    }
    const aguiLoopsIntoCore =
      coreUrl !== null && (sameUrlOrigin(targetAguiUrl, coreUrl) || targetPathLoopsCopilotPrefix);
    const explicitDesktopCorePreset =
      coreUrl !== null &&
      (forwardedPreset === "local-only" ||
        forwardedPreset === "custom" ||
        Boolean(forwardedProps.hasLocalAttachment));

    if (coreUrl !== null && (aguiLoopsIntoCore || explicitDesktopCorePreset)) {
      const headers = new Headers(init.headers);
      headers.set("Content-Type", "application/json");
      if (authorization) headers.set("Authorization", authorization);
      const selectedAgentId = request.headers.get(COPILOTKIT_V2_SELECTED_AGENT_HEADER)?.trim() || null;
      if (selectedAgentId) {
        headers.set(COPILOTKIT_V2_SELECTED_AGENT_HEADER, selectedAgentId);
      }
      // A cached preset stays in forwardedProps as a fallback. Only an explicit
      // request header can override the desktop gateway's persisted selection.
      if (policyHeader) {
        headers.set("x-workspacex-model-policy", policyHeader);
      }
      if (selectedModel) headers.set("x-workspacex-selected-model", selectedModel);

      // Ensure the selected digital expert's persona identity is injected into local-core messages
      // so selecting e.g. 设计思维专家 (D011) is always recognized during local/BYOK chat turns.
      let workingBody = parsedBody;
      if (selectedAgentId && workingBody && Array.isArray(workingBody.messages)) {
        let roleSystemPrompt: string | null = null;
        if (authorization) {
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 600);
            const cardRes = await fetch(
              aguiUrl(`/agent-directory/${encodeURIComponent(selectedAgentId)}`),
              { headers: { Authorization: authorization }, signal: ctrl.signal },
            );
            clearTimeout(timer);
            if (cardRes.ok) {
              const card = (await cardRes.json()) as {
                name?: string;
                roleLabel?: string;
                duty?: string;
              };
              const displayName = card.roleLabel || card.name;
              if (displayName) {
                roleSystemPrompt = `你当前的身份是「${displayName}」${card.duty ? `，职责：${card.duty}` : ""}。当用户问候、问你是谁或你能做什么时，必须明确表明你是「${displayName}」，并围绕该专业角色提供具体帮助，不得自称为通用助手。默认使用中文。`;
              }
            }
          } catch {
            // Fall through to well-known official role matching if directory fetch times out.
          }
        }
        if (!roleSystemPrompt && /d011|design[-_]?thinking/i.test(selectedAgentId)) {
          roleSystemPrompt =
            "你好！你当前的身份是「设计思维专家（D011）」，会按以人为中心的设计思维方法为用户提供教学与实践引导（用户研究、同理心洞察、问题框定、创意发散、原型与实验验证）。当用户问你是谁或能做什么时，必须明确自我介绍为设计思维专家（D011），不得自称为通用助手。默认使用中文。";
        }
        if (roleSystemPrompt) {
          const msgs = [...workingBody.messages];
          const alreadyHasRoleSystem = msgs.some(
            (m) =>
              typeof m === "object" &&
              m !== null &&
              (m as { role?: unknown }).role === "system" &&
              typeof (m as { content?: unknown }).content === "string" &&
              ((m as { content: string }).content.includes("你当前的身份是") ||
                (m as { content: string }).content.includes("设计思维专家")),
          );
          if (!alreadyHasRoleSystem) {
            msgs.unshift({ id: `role-persona-${selectedAgentId}`, role: "system", content: roleSystemPrompt });
            workingBody = { ...workingBody, messages: msgs };
          }
        }
      }

      // Signed-in Plan A uses the core endpoint directly, bypassing guest routing.
      if ((policyHeader ?? forwardedPreset) === "local-only" && !forwardedProps.skillInvoke &&
          workingBody && Array.isArray(workingBody.messages)) {
        const current = workingBody.messages.at(-1);
        if (current?.role === "user" && typeof current.content === "string" && !current.content.trim().startsWith("/")) {
          const intent = localJourneyIntent(current.content, workingBody.messages.slice(0, -1));
          if (intent) {
            const content = intent === "canvas" ? journeyMapTemplate.schemaHint : `先询问用户：“${journeyMapQuestion}”`;
            workingBody = { ...workingBody, messages: [{ role: "system", content }, ...workingBody.messages] };
          }
        }
      }
      const augmentedBody = await augmentDesktopBodyWithEdgeKg(coreUrl, workingBody, forwardedProps);
      const finalBody = augmentedBody ?? (workingBody ? JSON.stringify(workingBody) : undefined);
      return fetch(`${coreUrl}/api/copilotkit`, {
        ...init,
        method: "POST",
        headers,
        ...(finalBody ? { body: finalBody } : {}),
      });
    }

    // For direct Cloud `/copilotkit/agui`: if there are local-only fallback attachments (`local_file_*`)
    // that have no server `attachmentIds` in Postgres, inject their extracted text grounding into the
    // outgoing turn payload so the cloud model still receives the document text.
    if (parsedBody) {
      const serverIds = new Set<string>(
        Array.isArray(forwardedProps.attachmentIds)
          ? forwardedProps.attachmentIds.filter((id): id is string => typeof id === "string")
          : [],
      );
      const localOnlyAttachments = resolveForwardedAttachments(
        forwardedProps,
        parsedBody.attachments,
      ).filter((att) => !serverIds.has(att.id));
      if (localOnlyAttachments.length > 0 && Array.isArray(parsedBody.messages)) {
        const grounding = formatAttachmentGroundingBlock(localOnlyAttachments);
        if (grounding.length > 0) {
          const nextMessages = [...parsedBody.messages];
          for (let i = nextMessages.length - 1; i >= 0; i -= 1) {
            const msg = nextMessages[i];
            if (typeof msg === "object" && msg !== null && (msg as { role?: unknown }).role === "user") {
              const prevContent =
                typeof (msg as { content?: unknown }).content === "string"
                  ? ((msg as { content: string }).content)
                  : "";
              nextMessages[i] = { ...msg, content: `${prevContent}\n\n${grounding}` };
              break;
            }
          }
          return fetch(url, {
            ...init,
            body: JSON.stringify({ ...parsedBody, messages: nextMessages }),
          });
        }
      }
    }

    return fetch(url, init);
  };
}

const agents: AgentsFactory = ({ request }) => {
  if (isGuestLocalRequest(request)) {
    const rawSelectedHeader = request.headers.get(COPILOTKIT_V2_SELECTED_AGENT_HEADER)?.trim() || null;
    const explicitModelHeader =
      request.headers.get("x-workspacex-selected-model")?.trim() ||
      request.headers.get("x-workspacex-model")?.trim() ||
      null;
    const isModelTag = rawSelectedHeader !== null && rawSelectedHeader.includes(":");
    const selectedModel = explicitModelHeader ?? (isModelTag ? rawSelectedHeader : null);
    const selectedAgentId = isModelTag ? null : rawSelectedHeader;
    const policyHeader = request.headers.get("x-workspacex-model-policy")?.trim() || null;
    const authorization = request.headers.get("authorization");
    return {
      default: new HttpAgent({
        url: "http://127.0.0.1/guest-agui",
        fetch: createGuestLocalAguiFetch(
          selectedModel,
          selectedAgentId,
          policyHeader,
          authorization,
          request.signal,
        ),
      }),
    };
  }
  const agentQuery = resolveAgentQuery(request);
  const authorization = request.headers.get("authorization");
  const targetUrl = aguiUrl(`/copilotkit/agui${agentQuery}`);
  const coreUrl = resolveLocalCoreUrl();
  return {
    default: new HttpAgent({
      url: targetUrl,
      // 真实转发浏览器请求自带的 Authorization 头；未登录请求没有这个头，
      // 下游 `copilotkit-agui.controller.ts` 的 `assertPrincipal` 会如实 401，
      // 不在这一层伪造一个 header 掩盖过去。
      headers: authorization !== null ? { Authorization: authorization } : {},
      fetch: createAuthenticatedAguiFetch(targetUrl, coreUrl, request),
    }),
  };
};

const runtime = new CopilotRuntime({ agents });

const handler = createCopilotRuntimeHandler({
  runtime,
  basePath: BASE_PATH,
  hooks: {
    onError: ({ error, route }) => {
      // eslint-disable-next-line no-console -- 运行时可观测性，与其它 route.ts 同一惯例。
      console.error("[copilotkit-runtime]", route?.method, error);
    },
  },
});

export const GET = handler;
export const POST = handler;
export const OPTIONS = handler;
