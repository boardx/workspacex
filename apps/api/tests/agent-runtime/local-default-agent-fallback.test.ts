import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveDeepAgentModel } from "../../src/infrastructure/agent/pg-default-agent-repository";
import { DEEP_AGENT_PROVIDER_NAME } from "../../src/infrastructure/agent-run/deep-agent-model-provider";
import { PgChatMessageCommandRepository } from "../../src/infrastructure/chat/pg-chat-message-command-repository";
import type { DatabasePort, QueryResult, TenantSession } from "../../src/application/ports/database.port";
import { toOrgId } from "../../src/domain/org-id";

describe("local desktop default chat model fallback (Refs #8293)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("keeps pinning deep-agent in cloud edition even when KERNEL_DEEP_AGENT_BASE_URL is empty", () => {
    expect(
      resolveDeepAgentModel({
        WORKSPACEX_EDITION: "cloud",
        KERNEL_DEEP_AGENT_BASE_URL: "",
        KERNEL_MODEL_PROVIDER: "dashscope",
        KERNEL_DEFAULT_AGENT_MODEL_ID: "qwen3.5-plus",
      }),
    ).toEqual({ provider: DEEP_AGENT_PROVIDER_NAME, modelId: "qwen3.5-plus" });

    expect(
      resolveDeepAgentModel({
        KERNEL_DEEP_AGENT_BASE_URL: "",
        KERNEL_MODEL_PROVIDER: "ollama",
      }),
    ).toEqual({ provider: DEEP_AGENT_PROVIDER_NAME, modelId: "default" });
  });

  it("keeps pinning deep-agent in local edition when deep-agent-service is configured", () => {
    expect(
      resolveDeepAgentModel({
        WORKSPACEX_EDITION: "local",
        KERNEL_DEEP_AGENT_BASE_URL: "http://127.0.0.1:2024",
        KERNEL_MODEL_PROVIDER: "ollama",
        KERNEL_DEFAULT_AGENT_MODEL_ID: "qwen3.5:4b",
      }),
    ).toEqual({ provider: DEEP_AGENT_PROVIDER_NAME, modelId: "qwen3.5:4b" });
  });

  it("falls back to configured local chat provider (ollama) in local edition when deep-agent-service is absent", () => {
    expect(
      resolveDeepAgentModel({
        WORKSPACEX_EDITION: "local",
        KERNEL_DEEP_AGENT_BASE_URL: "",
        KERNEL_MODEL_PROVIDER: "ollama",
        KERNEL_DEFAULT_AGENT_MODEL_ID: "qwen3.5:4b",
      }),
    ).toEqual({ provider: "ollama", modelId: "qwen3.5:4b" });

    expect(
      resolveDeepAgentModel({
        WORKSPACEX_EDITION: "local",
        KERNEL_DEEP_AGENT_BASE_URL: "   ",
        KERNEL_MODEL_PROVIDER: "ollama",
        KERNEL_MODEL_ID: "qwen3.5:4b-mlx",
      }),
    ).toEqual({ provider: "ollama", modelId: "qwen3.5:4b-mlx" });
  });

  it("stays on deep-agent in local edition if no local chat provider is configured", () => {
    expect(
      resolveDeepAgentModel({
        WORKSPACEX_EDITION: "local",
        KERNEL_DEEP_AGENT_BASE_URL: "",
        KERNEL_MODEL_PROVIDER: "",
      }),
    ).toEqual({ provider: DEEP_AGENT_PROVIDER_NAME, modelId: "default" });
  });

  it("writes the local ollama provider into agent_runs for ordinary chat when deep-agent-service is absent", async () => {
    vi.stubEnv("WORKSPACEX_EDITION", "local");
    vi.stubEnv("KERNEL_DEEP_AGENT_BASE_URL", "");
    vi.stubEnv("KERNEL_MODEL_PROVIDER", "ollama");
    vi.stubEnv("KERNEL_DEFAULT_AGENT_MODEL_ID", "qwen3.5:4b");

    let insertedRunParams: readonly unknown[] | undefined;
    const session: TenantSession = {
      async query<R = Record<string, unknown>>(sql: string, params: readonly unknown[] = []): Promise<QueryResult<R>> {
        if (sql.includes("FROM chat_messages m JOIN agent_runs r")) return { rows: [] };
        if (sql.includes("SELECT kind FROM organizations")) return { rows: [{ kind: "organization" } as R] };
        if (sql.includes("FROM org_core_model_selections")) return { rows: [] };
        if (sql.includes("INSERT INTO chat_messages")) return { rows: [{ created_at: new Date("2026-12-14T12:00:00Z") } as R] };
        if (sql.includes("INSERT INTO agent_runs")) {
          insertedRunParams = params;
          return { rows: [] };
        }
        return { rows: [] };
      },
    };
    const db: DatabasePort = {
      withTenant: async (_orgId, fn) => fn(session),
      withoutTenant: async (fn) => fn(session),
      close: async () => {},
    };

    const repo = new PgChatMessageCommandRepository(db);
    const guarded = await repo.accept(toOrgId("org-local-test"), {
      projectId: null,
      threadId: "thr-1",
      actorId: "u-1",
      clientMessageId: "00000000-0000-4000-8000-000000000001",
      text: "你好",
      selectedAgentId: "agent-system-default",
      messageId: "msg-1",
      runId: "run-1",
      snapshot: {
        agentId: "agent-system-default",
        agentVersionId: "av-1",
        skillVersionIds: [],
        modelProvider: DEEP_AGENT_PROVIDER_NAME,
        modelId: "qwen3.5:4b",
        instructions: "你是通用助手",
      },
    });
    expect(guarded).toBeDefined();
    expect(insertedRunParams).toBeDefined();
    // params[7] = model_provider, params[8] = model_id
    expect(insertedRunParams![7]).toBe("ollama");
    expect(insertedRunParams![8]).toBe("qwen3.5:4b");
  });
});
