import * as React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { I18nProvider } from "@/lib/i18n/provider";
import { assignGalleryArtworks, hashWorkSeed, type WorkVisualSpec } from "@/components/home/home-work-card-visual";
import {
  ChatCard,
  InterviewCard,
  ProjectCard,
  ResearchCard,
  SurveyCard,
} from "@/components/home/home-work-cards";

afterEach(cleanup);

function renderZh(node: React.ReactElement) {
  return render(<I18nProvider initialLocale="zh-CN">{node}</I18nProvider>);
}

describe("继续你的工作 — 五类任务卡片数据驱动可视化封面 (#8912)", () => {
  it("五类卡片均在顶部渲染装饰性可视化封面且不污染无障碍文本或链接路由", () => {
    renderZh(
      <div>
        <ChatCard
          thread={{
            id: "th-1",
            title: "录音波形异常与麦克风选择",
            subtitle: "排查采样率与输入源切换",
            badges: [],
            pinned: false,
            status: "done",
            artifactCount: 1,
            visibilityScope: "private",
            lastActivityAt: "2026-12-22T10:00:00Z",
          }}
        />
        <ResearchCard
          item={{
            sessionId: "rs-1",
            title: "研究未来的工作，AI 与设计思维",
            status: "active",
            progress: 80,
            stage: "research",
            updatedAt: "2026-12-20T10:00:00Z",
          }}
        />
        <InterviewCard
          item={{
            interviewId: "iv-1",
            name: "售后分诊岗位专家访谈",
            status: "completed",
            kind: "batch",
            expertCount: 1,
            completedExpertCount: 1,
            href: "/itv/iv-1/report",
            updatedAt: "2026-12-21T10:00:00Z",
          }}
        />
        <SurveyCard
          item={{
            id: "sv-1",
            title: "企业 AI 成熟度评估问卷",
            status: "published",
            collecting: true,
            updatedAt: "2026-12-23T10:00:00Z",
          }}
        />
        <ProjectCard
          project={{
            id: "pj-1",
            name: "湖滨店延迟退房人机协同咨询",
            kind: "general",
            tags: ["AI 咨询"],
            collaborators: [{ userId: "u-1", displayName: "李明" }],
          }}
        />
      </div>,
    );

    const covers = screen.getAllByTestId("home-work-card-cover");
    expect(covers).toHaveLength(5);
    expect(covers.map((el) => el.getAttribute("data-work-visual"))).toEqual([
      "chat",
      "research",
      "interview",
      "survey",
      "project",
    ]);
    for (const cover of covers) {
      expect(cover).toHaveAttribute("aria-hidden", "true");
      expect(cover.querySelector("svg")).not.toBeNull();
    }
  });

  it("真实任务数据驱动封面差异：产出物叠卡、研究进度圆弧闭合度、同排项目不同拓扑且哈希确定性稳定", () => {
    expect(hashWorkSeed("project:p1")).toBe(hashWorkSeed("project:p1"));
    expect(hashWorkSeed("project:p1")).not.toBe(hashWorkSeed("project:p2"));

    const { rerender, container } = renderZh(
      <ChatCard
        thread={{
          id: "th-no-art",
          title: "新对话",
          subtitle: "",
          badges: [],
          pinned: false,
          status: "running",
          artifactCount: 0,
          visibilityScope: "private",
          lastActivityAt: "2026-12-29T10:00:00Z",
        }}
      />,
    );
    const noArtHtml = container.querySelector('[data-testid="home-work-card-cover"] svg')!.innerHTML;

    rerender(
      <I18nProvider initialLocale="zh-CN">
        <ChatCard
          thread={{
            id: "th-no-art",
            title: "新对话",
            subtitle: "",
            badges: [],
            pinned: false,
            status: "done",
            artifactCount: 2,
            visibilityScope: "private",
            lastActivityAt: "2026-12-29T10:00:00Z",
          }}
        />
      </I18nProvider>,
    );
    const withArtHtml = container.querySelector('[data-testid="home-work-card-cover"] svg')!.innerHTML;
    expect(withArtHtml).not.toBe(noArtHtml);
    expect(withArtHtml).toContain("rotate(3 34 38)");

    rerender(
      <I18nProvider initialLocale="zh-CN">
        <ResearchCard
          item={{
            sessionId: "rs-low",
            title: "早期探索",
            status: "active",
            progress: 25,
            stage: "plan",
            updatedAt: "2026-12-29T10:00:00Z",
          }}
        />
      </I18nProvider>,
    );
    const lowDash = container.querySelector('circle[transform="rotate(-90)"]')?.getAttribute("stroke-dasharray");

    rerender(
      <I18nProvider initialLocale="zh-CN">
        <ResearchCard
          item={{
            sessionId: "rs-low",
            title: "早期探索",
            status: "completed",
            progress: 100,
            stage: "report",
            updatedAt: "2026-12-29T10:00:00Z",
          }}
        />
      </I18nProvider>,
    );
    const fullDash = container.querySelector('circle[transform="rotate(-90)"]')?.getAttribute("stroke-dasharray");
    expect(lowDash).toBeTruthy();
    expect(fullDash).toBeTruthy();
    expect(fullDash).not.toBe(lowDash);
  });

  it("同屏多张同类卡片（2 语音对话 + 1 工作流对话 + 3 深度研究）封面 100% 零重复", () => {
    const specs: WorkVisualSpec[] = [
      { kind: "chat", seed: "t1:免费多引擎搜索・语音转录", status: "failed", artifactCount: 0 },
      { kind: "chat", seed: "t2:录音波形异常与麦克风选择", status: "done", artifactCount: 1 },
      { kind: "chat", seed: "t3:W027工作流详细解释", status: "done", artifactCount: 0 },
      { kind: "research", seed: "r1:基于NIST AI RMF的AI工单分诊框架", status: "completed", progress: 100, stage: "report" },
      { kind: "research", seed: "r2:OPC-R05 合成研究：人工标签队列分流", status: "failed", progress: 60, stage: "research" },
      { kind: "research", seed: "r3:研究未来的工作，AI和设计思维", status: "active", progress: 80, stage: "research" },
    ];
    const assigned = assignGalleryArtworks(specs);
    expect(assigned).toHaveLength(6);
    expect(new Set(assigned).size).toBe(6);
    for (const src of assigned) {
      expect(src).toMatch(/^\/images\/home\/home-visual-[a-z-]+\.jpg$/);
    }
    // Determinism check
    expect(assignGalleryArtworks(specs)).toEqual(assigned);
  });

  it("封面源码完全走语义 CSS 变量与 color-mix，不含任何硬编码十六进制色值", () => {
    const src = readFileSync(
      resolve(__dirname, "../../components/home/home-work-card-visual.tsx"),
      "utf8",
    );
    const codeWithoutComments = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    expect(codeWithoutComments).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
