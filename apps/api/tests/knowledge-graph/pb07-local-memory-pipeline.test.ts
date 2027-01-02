import { createServer } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { knowledgeGraph as KG } from "@repo/contracts";
import { buildExtractionBatch, parseExtraction } from "../../src/domain/knowledge-graph/extraction";
import { readVectorRecallTimeoutMs } from "../../src/application/knowledge-graph/recall-knowledge";
import { getBrainOverview } from "../../src/application/knowledge-graph/read-personal-knowledge";
import { langChainEmbeddingClientFromEnv } from "../../src/infrastructure/retrieval/langchain-embedding-client";
import { guard } from "../../src/application/security/permission-filter";
import { personalSpaceRef } from "../../src/infrastructure/knowledge-graph/pg-knowledge-read";
import { toOrgId } from "../../src/domain/org-id";

describe("PB07 local model memory pipeline (I-PB-5, loopback embedding, vector timeout, pipelineStatus)", () => {
  const savedEnv = { ...process.env };
  afterEach(() => {
    for (const k of Object.keys(process.env)) {
      if (!(k in savedEnv)) delete process.env[k];
    }
    Object.assign(process.env, savedEnv);
  });

  it("filters out user commitment/self-intent claims (decision/goal/preference/todo) when authorKind is agent (I-PB-5)", () => {
    let seq = 0;
    const newId = (p: string) => `${p}_${++seq}`;
    const parsed = parseExtraction({
      entities: [{ name: "星河项目", kind: "project", aliases: [] }],
      claims: [
        {
          statement: "星河项目客户验收改到周四 15:00 到 16:00，由用户主持。",
          kind: "decision",
          confidence: 0.9,
          about: ["星河项目"],
          decidedBy: null,
          quote: "星河项目客户验收改到周四 15:00 到 16:00",
        },
        {
          statement: "本季度优先保障已约定的客户验收。",
          kind: "goal",
          confidence: 0.85,
          about: ["星河项目"],
          decidedBy: null,
          quote: "优先保障已约定的客户验收",
        },
      ],
    });

    const agentBatch = buildExtractionBatch({
      threadId: "thr_1",
      messageId: "msg_agent_1",
      messageBody: "收到，已为您记录：星河项目客户验收改到周四 15:00 到 16:00，优先保障已约定的客户验收。",
      authorKind: "agent",
      result: parsed,
      known: [],
      newId,
    });
    expect(agentBatch).toBeNull();

    const humanBatch = buildExtractionBatch({
      threadId: "thr_1",
      messageId: "msg_human_1",
      messageBody: "我们决定星河项目客户验收改到周四 15:00 到 16:00，本季度优先保障已约定的客户验收。",
      authorKind: "human",
      result: parsed,
      known: [],
      newId,
    });
    expect(humanBatch).not.toBeNull();
    expect(humanBatch?.claims.map((c) => c.claimKind)).toEqual(["decision", "goal"]);
  });

  it("embeds directly against loopback Ollama /v1/embeddings when local edition has no deep-agent URL, and fail-closes on non-loopback cloud URLs", async () => {
    const seenRequests: Array<{ url: string | undefined; body: unknown }> = [];
    const server = createServer(async (req, res) => {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      seenRequests.push({ url: req.url, body: JSON.parse(raw) });
      res.setHeader("content-type", "application/json");
      const vec = Array.from({ length: 1024 }, (_, idx) => (idx === 0 ? 0.75 : 0.001));
      res.end(JSON.stringify({
        object: "list",
        model: "qwen3-embedding:0.6b",
        data: [{ object: "embedding", index: 0, embedding: vec }],
      }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");

    try {
      const port = (server.address() as AddressInfo).port;
      process.env.WORKSPACEX_EDITION = "local";
      process.env.KERNEL_MODEL_PROVIDER = "ollama";
      process.env.KERNEL_DEEP_AGENT_BASE_URL = "";
      process.env.KERNEL_MODEL_BASE_URL = `http://127.0.0.1:${port}/v1`;
      process.env.KERNEL_EMBEDDING_MODEL_ID = "qwen3-embedding:0.6b";
      process.env.KERNEL_EMBEDDING_MODEL_VERSION = "local-1";

      const client = langChainEmbeddingClientFromEnv();
      expect(client).not.toBeNull();
      const vec = await client!.embed("甲方交付确认会是谁盯的", {
        kind: "knowledge-index",
        orgId: "org-local",
        operationId: "4f57b512-c877-4d90-8f38-b2c6ed184bfd",
      });
      expect(vec).toHaveLength(1024);
      expect(vec[0]).toBe(0.75);
      expect(seenRequests[0]?.url).toBe("/v1/embeddings");

      // Zero cloud fallback: non-loopback endpoint must fail-closed immediately
      process.env.KERNEL_MODEL_BASE_URL = "https://api.openai.com/v1";
      expect(() => langChainEmbeddingClientFromEnv()).toThrow("embedding_configuration_invalid");
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    }
  });

  it("reads configurable KG_VECTOR_RECALL_TIMEOUT_MS with safe bounds and returns pipelineStatus from getBrainOverview", async () => {
    expect(readVectorRecallTimeoutMs({})).toBe(1200);
    expect(readVectorRecallTimeoutMs({ KG_VECTOR_RECALL_TIMEOUT_MS: "3000" })).toBe(3000);

    const pipelineStatus = {
      extraction: {
        providerConfigured: true,
        deploymentEnabled: true,
        orgEnabled: false,
        active: false,
        modelId: "qwen3.5:4b-mlx",
      },
      vector: {
        configured: true,
        model: "qwen3-embedding:0.6b",
        modelVersion: "local-1",
        dims: 1024,
        indexedClaims: 6,
        pendingOutbox: 0,
      },
      graph: { available: false },
      cloudFallbackAllowed: false,
    };

    const overview = await getBrainOverview(
      {
        repo: {
          findOrgMembership: async () => ({ orgRole: "admin", teamId: null }),
          findBindings: async () => new Map(),
        } as never,
        ids: { next: () => "dec_1" } as never,
        chat: {} as never,
        knowledge: {
          threadKnowledgeSummaries: async () => [],
          personalClaimOrigins: async () => [],
          memoryPipelineStatus: async () => guard(personalSpaceRef("u-1"), pipelineStatus),
        } as never,
      },
      { orgId: toOrgId("org-1"), userId: "u-1" },
    );
    const parsed = KG.knowledgeGraph.getBrainOverview.out.parse(overview);
    expect(parsed.pipelineStatus).toEqual(pipelineStatus);
  });
});
