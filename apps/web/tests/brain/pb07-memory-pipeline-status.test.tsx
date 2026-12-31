import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { knowledgeGraph, type KgRecalledMemory } from "@repo/contracts/chat-knowledge-graph";
import { I18nProvider } from "@/lib/i18n/provider";
import { EditionProvider } from "@/lib/edition";
import { ChatEntryContext } from "@/components/chat/chat-entry-layout";
import { AnswerKnowledgeFooter } from "@/components/chat/knowledge/answer-knowledge-footer";
import { BrainView } from "@/components/brain/brain-screen";

vi.mock("@/components/brain/about-me", () => ({ AboutMe: () => null }));
vi.mock("@/components/brain/personal-memory", () => ({ PersonalMemory: () => null }));
vi.mock("@/components/brain/consolidation-history", () => ({ ConsolidationHistory: () => null }));

afterEach(cleanup);

describe("PB07 /brain extraction & index status and compact per-channel degradation notice", () => {
  const personal = knowledgeGraph.getPersonalKnowledge.out.parse({
    scope: { kind: "personal", id: "u-local" },
    revision: 1,
    claims: [],
    objects: [],
    edges: [],
    replaced: [],
  });

  it("renders extraction 3-switch state, 1024-dim vector index state, graph unavailability, and zero cloud fallback on /brain", () => {
    const overview = knowledgeGraph.getBrainOverview.out.parse({
      threads: [],
      personalOrigins: [],
      pipelineStatus: {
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
          indexedClaims: 7,
          pendingOutbox: 0,
        },
        graph: { available: false },
        cloudFallbackAllowed: false,
      },
    });

    render(
      <EditionProvider edition="local">
        <I18nProvider initialLocale="zh-CN">
          <BrainView
            state={{ status: "ready", personal, overview }}
            reload={vi.fn()}
            refresh={async () => personal}
          />
        </I18nProvider>
      </EditionProvider>,
    );

    const panel = screen.getByTestId("brain-memory-pipeline-status");
    expect(panel).toBeVisible();
    expect(screen.getByTestId("brain-extraction-status")).toHaveTextContent("组织开关已关闭");
    expect(screen.getByTestId("brain-extraction-status")).toHaveTextContent("qwen3.5:4b-mlx");
    expect(screen.getByTestId("brain-vector-status")).toHaveTextContent("qwen3-embedding:0.6b");
    expect(screen.getByTestId("brain-vector-status")).toHaveTextContent("local-1");
    expect(screen.getByTestId("brain-vector-status")).toHaveTextContent("1024");
    expect(screen.getByTestId("brain-graph-status")).toHaveTextContent("图检索不可用");
    expect(screen.getByTestId("brain-cloud-fallback-status")).toHaveTextContent("禁云端回退");
  });

  it("explicitly names degraded channels in compact chat even when recalled memory has 0 explicit citation chips (GAP-PB04-05)", () => {
    const ftsMemory: KgRecalledMemory = {
      claimId: "clm-1",
      statement: "星河项目客户验收改到周四 15:00 到 16:00",
      kind: "decision",
      triState: "pending",
      scope: "personal",
      saidAt: "2026-12-30T10:00:00Z",
      channels: ["fts"],
      retrievalReasons: ["recall"],
      score: 0.02,
      graphPath: null,
    };

    render(
      <I18nProvider initialLocale="zh-CN">
        <ChatEntryContext.Provider value={{ sidebar: null, title: null, showConversation: vi.fn() }}>
          <AnswerKnowledgeFooter
            recalled={[ftsMemory]}
            cited={[]}
            recallDegraded
            degradedChannels={["graph", "vector"]}
          />
        </ChatEntryContext.Provider>
      </I18nProvider>,
    );

    const notice = screen.getByTestId("kg-recall-degraded");
    expect(notice).toBeVisible();
    expect(notice).toHaveTextContent("关联");
    expect(notice).toHaveTextContent("相似");
  });
});
