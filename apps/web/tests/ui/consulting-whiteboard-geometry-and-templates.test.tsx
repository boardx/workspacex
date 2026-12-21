import { describe, expect, it } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { templateToModel, getTemplate } from "@repo/fabric-markdown";
import { buildInitialDemoWorkbench } from "@/lib/consulting-demo-sandbox";
import {
  CONSULTING_STICKY_H,
  CONSULTING_STICKY_W,
  buildConsultingWhiteboardScene,
} from "@/components/consulting/consulting-whiteboard-projection";
import {
  CONSULTING_FABRIC_TEMPLATE_CATALOG,
  buildConsultingTemplateMarkdown,
  ensureConsultingFabricTemplatesRegistered,
} from "@/components/consulting/consulting-fabric-templates";
import {
  analyzeConsultingBoardReasoning,
  runInteractiveAiReasoningTurn,
} from "@/components/consulting/consulting-ai-reasoning-engine";
import { ConsultingIoWorkbench } from "@/components/consulting/consulting-io-workbench";

describe("B11-B13 Consulting Whiteboard Fixed 4:3 Stickies, Bus Connectors & fabric-markdown Templates", () => {
  it("enforces exact fixed 4:3 sticky dimensions (280x210) and renders complete body text without premature truncation across all 3 lenses", () => {
    const wb = buildInitialDemoWorkbench("demo-hotel-h17");
    const tpl = wb.templates[0]!;
    const stickies = wb.stickies.filter((s) => s.templateId === tpl.templateId);
    const edges = wb.edges.filter((e) => e.templateId === tpl.templateId);

    for (const lens of [
      "io_swimlane",
      "impact_risk_matrix",
      "evidence_conflict_graph",
    ] as const) {
      const scene = buildConsultingWhiteboardScene({
        isZh: true,
        template: tpl,
        lens,
        stickies,
        edges,
        highlightedStickyIds: [],
        rookieBlindMode: false,
      });

      const stickyObjs = scene.canonicalObjects.filter(
        (o) => o.kind === "sticky",
      );
      expect(stickyObjs.length).toBeGreaterThan(0);

      for (const obj of stickyObjs) {
        expect(obj.geometry.width).toBe(CONSULTING_STICKY_W);
        expect(obj.geometry.height).toBe(CONSULTING_STICKY_H);
        expect(obj.geometry.width / obj.geometry.height).toBeCloseTo(4 / 3, 4);
        const lines = obj.text.split("\n");
        expect(lines.length).toBeLessThanOrEqual(9);
        // Real consulting sticky bodies (~40-80 CJK chars) must display completely without "…" ellipsis
        expect(obj.text).not.toContain("…");
      }
    }
  });

  it("routes skip-lane connectors cleanly above lane headers via orthogonal elbow bus tracks with zero duplicate pairs", () => {
    const wb = buildInitialDemoWorkbench("demo-hotel-h17");
    const tpl = wb.templates[0]!;
    const stickies = wb.stickies.filter((s) => s.templateId === tpl.templateId);
    const edges = wb.edges.filter((e) => e.templateId === tpl.templateId);

    // Inject a duplicate edge to prove deduplication
    const edgesWithDup = edges[0] ? [...edges, { ...edges[0], id: "dup-edge" }] : edges;

    const scene = buildConsultingWhiteboardScene({
      isZh: true,
      template: tpl,
      lens: "io_swimlane",
      stickies,
      edges: edgesWithDup,
      highlightedStickyIds: [],
      rookieBlindMode: false,
      selectedStickyId: stickies[0]?.id ?? null,
    });

    const frames = scene.canonicalObjects.filter((o) => o.kind === "frame");
    const minFrameTopY = Math.min(...frames.map((f) => f.geometry.y));
    const connectors = scene.canonicalObjects.filter(
      (o) => o.kind === "connector",
    );

    expect(connectors.length).toBe(edges.length);

    for (const conn of connectors) {
      expect(conn.connector?.type).toBe("elbow");
      expect(conn.connector?.route?.kind).toBe("elbow");
      const waypoints =
        conn.connector?.route?.kind === "elbow"
          ? conn.connector.route.waypoints
          : [];
      expect(waypoints.length).toBeGreaterThanOrEqual(2);
      // Skip-lane connectors (4 waypoints) must route their horizontal track strictly ABOVE lane titles
      if (waypoints.length === 4) {
        expect(waypoints[1]!.y).toBeLessThan(minFrameTopY - 20);
        expect(waypoints[2]!.y).toBeLessThan(minFrameTopY - 20);
      }
    }
  });

  it("registers all 6 consulting stage templates in @repo/fabric-markdown and compiles valid ```canvas markdown for all 11 templates", () => {
    ensureConsultingFabricTemplatesRegistered();
    const wb = buildInitialDemoWorkbench("demo-mfg-s03");
    const tpl = wb.templates[0]!;
    const stickies = wb.stickies.filter((s) => s.templateId === tpl.templateId);

    expect(CONSULTING_FABRIC_TEMPLATE_CATALOG.length).toBe(11);

    for (const item of CONSULTING_FABRIC_TEMPLATE_CATALOG) {
      const spec = getTemplate(item.key);
      expect(spec, `Template ${item.key} must be registered`).toBeDefined();

      const md = buildConsultingTemplateMarkdown({
        templateKey: item.key,
        projectTitle: wb.title,
        industryLabel: "装备制造",
        stageQuestion: tpl.summary.zh,
        stickies,
      });
      expect(md.startsWith("```canvas\n")).toBe(true);
      expect(md.endsWith("\n```")).toBe(true);

      const code = md.replace(/^```canvas\n/, "").replace(/\n```$/, "");
      const model = templateToModel(code);
      expect(model.kind).toBe("template");
      expect(model.nodes.length).toBeGreaterThan(0);
    }
  });

  it("allows switching between Interactive Whiteboard and Markdown Templates Studio inside /consulting", () => {
    render(<ConsultingIoWorkbench projectId="demo-retail-s04" />);

    expect(screen.getByTestId("canvas-mode-whiteboard")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByTestId("consulting-whiteboard-stage")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("canvas-mode-fabric-markdown"));
    expect(
      screen.getByTestId("consulting-fabric-markdown-studio"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("fabric-tpl-swot"));
    fireEvent.click(screen.getByTestId("toggle-fabric-markdown-source"));
    const textarea = screen.getByTestId(
      "fabric-markdown-source-textarea",
    ) as HTMLTextAreaElement;
    expect(textarea.value).toContain("template: swot");
    expect(textarea.value).toContain("## 优势");
  });

  it("keeps connectors dynamically attached when a sticky is dragged to customPositions and verifies AI-Native reasoning + 3-Expert Council", () => {
    const wb = buildInitialDemoWorkbench("demo-mfg-s03");
    const tpl = wb.templates[0]!;
    const stickies = wb.stickies.filter((s) => s.templateId === tpl.templateId);
    const edges = wb.edges.filter((e) => e.templateId === tpl.templateId);
    const targetEdge = edges[0]!;

    const beforeScene = buildConsultingWhiteboardScene({
      isZh: true,
      template: tpl,
      lens: "io_swimlane",
      stickies,
      edges,
      highlightedStickyIds: [],
      rookieBlindMode: false,
    });
    const afterScene = buildConsultingWhiteboardScene({
      isZh: true,
      template: tpl,
      lens: "io_swimlane",
      stickies,
      edges,
      highlightedStickyIds: [],
      rookieBlindMode: false,
      customPositions: {
        [targetEdge.toStickyId]: { x: 980, y: 80 },
      },
    });

    const movedSticky = afterScene.canonicalObjects.find(
      (o) => o.kind === "sticky" && o.id === targetEdge.toStickyId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 110),
    );
    expect(movedSticky?.geometry.x).toBe(980);
    expect(movedSticky?.geometry.y).toBe(80);

    const connBefore = beforeScene.canonicalObjects.find(
      (o) => o.kind === "connector",
    );
    const connAfter = afterScene.canonicalObjects.find(
      (o) => o.kind === "connector",
    );
    const wpBefore =
      connBefore?.connector?.route?.kind === "elbow"
        ? connBefore.connector.route.waypoints
        : [];
    const wpAfter =
      connAfter?.connector?.route?.kind === "elbow"
        ? connAfter.connector.route.waypoints
        : [];
    expect(wpAfter).not.toEqual(wpBefore);
    // Final waypoint y must match the moved sticky's new vertical center (80 + CONSULTING_STICKY_H / 2)
    expect(wpAfter[wpAfter.length - 1]!.y).toBe(80 + CONSULTING_STICKY_H / 2);

    // AI-Native Reasoning Engine assertions
    const reasoning = analyzeConsultingBoardReasoning({
      isZh: true,
      projectTitle: wb.title,
      sectorName: "装备制造",
      sectorGuardrail: "禁止 AI 写回 BOM 主数据",
      template: tpl,
      stickies,
      edges,
    });
    expect(reasoning.reasoningSteps.length).toBe(4);
    expect(reasoning.council.length).toBe(3);
    expect(reasoning.socraticQuestions.length).toBe(3);

    const turn = runInteractiveAiReasoningTurn({
      isZh: true,
      prompt: "不用 AI 怎么做最简单？",
      sectorName: "装备制造",
      sectorGuardrail: "禁止 AI 写回 BOM 主数据",
      stageTitle: tpl.title.zh,
      stickies,
    });
    expect(turn.proposal?.isNonAiBaseline).toBe(true);
    expect(turn.reasoningTrace?.length).toBeGreaterThanOrEqual(3);
  });

  it("redacts Chinese mobile, ID card, bank account, and email PII and seeds all 6 stages for both Big-Four companies", async () => {
    const { redactConsultingPii, auditWorkbenchPrivacy } = await import(
      "@/lib/consulting-privacy-guard"
    );
    const masked = redactConsultingPii(
      "联系人 13912345678 身份证 310101199001011234 银行卡 6222021001123456789 邮箱 cfo@oceansmart.cn",
    );
    expect(masked.redactedCount).toBe(4);
    expect(masked.sanitized).not.toContain("13912345678");
    expect(masked.sanitized).not.toContain("310101199001011234");
    expect(masked.sanitized).not.toContain("6222021001123456789");
    expect(masked.sanitized).toContain("139****5678");
    expect(masked.sanitized).toContain("c***@oceansmart.cn");

    const trade = buildInitialDemoWorkbench("demo-trade-s05");
    const dining = buildInitialDemoWorkbench("demo-dining-s06");
    for (const wb of [trade, dining]) {
      const stagesWithData = new Set(wb.stickies.map((s) => s.templateId));
      expect(stagesWithData.size).toBe(6);
      const audit = auditWorkbenchPrivacy(
        wb.stickies.flatMap((s) => [s.title, s.body]),
      );
      expect(audit.clean).toBe(true);
    }
  });

  it("synthesizes domain-accurate, non-duplicated strategic reasoning for PESTEL, SWOT, AI Strategy, BMC, and MVP canvases with zero stray colons", () => {
    const wb = buildInitialDemoWorkbench("demo-hotel-h17");
    const tpl = wb.templates[0]!;
    const baseStickies = wb.stickies.filter(
      (s) => s.templateId === tpl.templateId,
    );
    // Reproduce the exact [AI ...] bracket-only title that previously rendered "- ：针对..."
    const stickies = [
      ...baseStickies,
      {
        ...baseStickies[0]!,
        id: "ai-challenge-bracket-only",
        title: "[AI 反例与非 AI 基线质询]",
        body: "针对渠道条款与延退边界，请先验证非 AI 速查卡是否已能覆盖 80% 场景。",
        teamTag: "ai_candidate" as const,
        ioRole: "cocreation" as const,
      },
    ];

    const pestelMd = buildConsultingTemplateMarkdown({
      templateKey: "pestel",
      projectTitle: wb.title,
      industryLabel: "酒店住宿",
      stageQuestion: tpl.summary.zh,
      stickies,
    });

    expect(pestelMd).not.toMatch(/^- [：:]/m);
    const pestelBullets = pestelMd
      .split("\n")
      .filter((line) => line.startsWith("- "));
    expect(pestelBullets.length).toBe(12);
    expect(new Set(pestelBullets).size).toBe(pestelBullets.length);

    // Verify each PESTEL section carries genuine macro-environment concepts
    const sectionBlocks = new Map<string, string>();
    let currentSection = "";
    for (const line of pestelMd.split("\n")) {
      if (line.startsWith("## ")) {
        currentSection = line.slice(3).trim();
        sectionBlocks.set(currentSection, "");
      } else if (currentSection) {
        sectionBlocks.set(
          currentSection,
          `${sectionBlocks.get(currentSection) ?? ""}\n${line}`,
        );
      }
    }
    expect(sectionBlocks.get("政治因素")).toMatch(/监管|合规|治理/);
    expect(sectionBlocks.get("经济因素")).toMatch(/成本|ROI|投入产出/);
    expect(sectionBlocks.get("社会因素")).toMatch(/预期|信任|采纳/);
    expect(sectionBlocks.get("技术因素")).toMatch(/系统|只读|回退/);
    expect(sectionBlocks.get("环境因素")).toMatch(/耗材|能耗|绿色/);
    expect(sectionBlocks.get("法律因素")).toMatch(/PII|隐私|签核|追责/);

    // Verify all 5 strategic canvases compile cleanly with zero stray colons and zero bracket-only blank titles
    for (const key of ["pestel", "swot", "ai-strategy", "bmc", "mvp"] as const) {
      const md = buildConsultingTemplateMarkdown({
        templateKey: key,
        projectTitle: wb.title,
        industryLabel: "酒店住宿",
        stageQuestion: tpl.summary.zh,
        stickies,
      });
      expect(md, `${key} must not have stray leading colons`).not.toMatch(
        /^- [：:]/m,
      );
      const code = md.replace(/^```canvas\n/, "").replace(/\n```$/, "");
      const model = templateToModel(code);
      expect(model.kind).toBe("template");
      expect(model.nodes.length).toBeGreaterThan(0);
    }

    // Also verify all 6 consulting stage canvases produce stage-accurate reasoning even when previewed from Stage 1
    for (const stageKey of [
      "consulting-s1-boundary",
      "consulting-s2-diagnosis",
      "consulting-s3-tradeoff",
      "consulting-s4-raci",
      "consulting-s5-pilot",
      "consulting-s6-handover",
    ] as const) {
      const md = buildConsultingTemplateMarkdown({
        templateKey: stageKey,
        projectTitle: wb.title,
        industryLabel: "酒店住宿",
        stageQuestion: tpl.summary.zh,
        stickies,
        currentStageOrder: 1,
      });
      expect(md, `${stageKey} must not have stray leading colons`).not.toMatch(
        /^- [：:]/m,
      );
      expect(md, `${stageKey} must not fall back to generic empty hint`).not.toContain(
        "待结合现场依据补充",
      );
      const code = md.replace(/^```canvas\n/, "").replace(/\n```$/, "");
      const model = templateToModel(code);
      expect(model.kind).toBe("template");
      expect(model.nodes.length).toBeGreaterThan(0);

      if (stageKey === "consulting-s1-boundary") {
        expect(md).toContain("AI 反例与非 AI 基线质询");
      } else if (stageKey === "consulting-s4-raci") {
        expect(md).toContain("证据检索与比对");
        expect(md).toContain("最终签核责任");
        expect(md).toContain("零写回技术铁律");
      } else if (stageKey === "consulting-s5-pilot") {
        expect(md).toContain("300 秒回滚实测");
      } else if (stageKey === "consulting-s6-handover") {
        expect(md).toContain("7 天纯独立运行演练");
        expect(md).toContain("顾问权限 100% 回收");
      }
    }
  });

  it("renders Gemini-generated Apple HIG visual illustrations and animated 3-step micro-flow across all 6 consulting stages", () => {
    render(<ConsultingIoWorkbench projectId="demo-hotel-h17" />);

    const stageIds = [
      ["TPL-01", "/images/consulting/stage-1-charter.jpg"],
      ["TPL-02", "/images/consulting/stage-2-diagnosis.jpg"],
      ["TPL-03", "/images/consulting/stage-3-tradeoff.jpg"],
      ["TPL-04", "/images/consulting/stage-4-raci.jpg"],
      ["TPL-05", "/images/consulting/stage-5-pilot.jpg"],
      ["TPL-06", "/images/consulting/stage-6-handover.jpg"],
    ] as const;

    for (const [stageId, expectedSrc] of stageIds) {
      fireEvent.click(screen.getByTestId(`template-tab-${stageId}`));
      const img = screen.getByTestId(
        `stage-illustration-${stageId}`,
      ) as HTMLImageElement;
      expect(img).toBeInTheDocument();
      expect(img.getAttribute("src")).toBe(expectedSrc);
      expect(screen.getByTestId("stage-animated-microflow")).toBeInTheDocument();
      expect(screen.getByTestId("stage-microstep-1")).toBeInTheDocument();
      expect(screen.getByTestId("stage-microstep-2")).toBeInTheDocument();
      expect(screen.getByTestId("stage-microstep-3")).toBeInTheDocument();
    }

    // Verify compact mode toggle collapses & re-expands the visual hero card cleanly
    fireEvent.click(screen.getByTestId("toggle-stage-visual-hero-btn"));
    expect(screen.queryByTestId("stage-visual-hero-card")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("toggle-stage-visual-hero-btn"));
    expect(screen.getByTestId("stage-visual-hero-card")).toBeInTheDocument();
  });
});
