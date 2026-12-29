import * as React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { GuidedResearchSourceWorkspace } from "@/components/research-studio/guided-research-source-workspace";
import { I18nProvider } from "@/lib/i18n/provider";
import { runtimeFixture } from "../guided-runtime-fixture";

function comparisonFixture() {
  const state = runtimeFixture("research");
  const base = state.sources[0]!;
  const url = "https://www.example.org/grid";
  state.sources = [
    { ...base, title: "政策速览", content: "并网申请步骤。" },
    {
      ...base, id: "grid", title: "European grid code", url,
      presentation: { title: "欧洲电网规范", summary: "欧洲政策概览。" },
      document: {
        url, retrievedAt: "2026-09-29T00:00:00Z", contentKind: "html", truncated: false,
        contentHash: "a".repeat(64), text: "申请需附容量证明。", summary: "并网申请要求。",
      },
      verifiedExcerpt: "申请需附容量证明。",
    },
    { ...base, id: "tariff", title: "费率表", url: "https://tariffs.example.com/table" },
    { ...base, id: "manual", url: "https://manual.example.net/1", addedByUser: true },
    { ...base, id: "internal", url: "https://internal.workspacex.local/1" },
    { ...base, id: "excluded", url: "https://excluded.example.net/1", decision: "excluded" },
  ];
  return state;
}

it("counts only browsable material and combines normalized sites with mutually exclusive coverage filters", () => {
  render(<GuidedResearchSourceWorkspace state={comparisonFixture()} actions={null} />);
  const sites = screen.getByRole("combobox", { name: "来源网站" });
  const verified = screen.getByRole("radio", { name: "仅看已核验全文" });
  const snippets = screen.getByRole("radio", { name: "仅摘要" });
  expect(screen.getByText("3 个来源")).toBeVisible();
  expect(screen.getByText("1 份已核验全文")).toBeVisible();
  expect(screen.getByText("2 个域名")).toBeVisible();
  expect(within(sites).getAllByRole("option").map(item => item.textContent))
    .toEqual(["全部网站", "example.org", "tariffs.example.com"]);
  fireEvent.change(sites, { target: { value: "example.org" } });
  expect(screen.getByRole("status")).toHaveTextContent("2 / 3");
  fireEvent.click(snippets);
  expect(screen.getByRole("listitem")).toHaveTextContent("政策速览");
  fireEvent.click(verified);
  expect(snippets).not.toBeChecked();
  expect(screen.getByRole("listitem")).toHaveTextContent(/^2\.\s*欧洲电网规范/);
  expect(screen.getByRole("status")).toHaveTextContent("1 / 3");
  fireEvent.click(snippets);
  expect(verified).not.toBeChecked();
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "容量证明" } });
  expect(screen.getByRole("status")).toHaveTextContent("没有匹配的资料");
  fireEvent.keyDown(search, { key: "Escape", isComposing: true });
  expect(search).toHaveValue("容量证明");
  fireEvent.click(screen.getByRole("button", { name: "清除筛选" }));
  expect(search).toHaveFocus();
  expect(search).toHaveValue("");
  expect(sites).toHaveValue("");
  expect(snippets).not.toBeChecked();
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
});

it("keeps independent summaries linked to the same sources through filtering and closes just the active preview", () => {
  render(<GuidedResearchSourceWorkspace state={comparisonFixture()} actions={null} />);
  const first = screen.getByRole("button", { name: /政策速览/ });
  const second = screen.getByRole("button", { name: /欧洲电网规范/ });
  fireEvent.click(first);
  fireEvent.click(second);
  expect(first).toHaveAttribute("aria-expanded", "true");
  expect(second).toHaveAttribute("aria-expanded", "true");
  const detail = second.getAttribute("aria-controls")!;
  expect(detail).not.toBe(first.getAttribute("aria-controls"));
  const preview = document.getElementById(detail);
  expect(preview).toHaveTextContent("European grid code");
  expect(preview).toHaveTextContent("并网申请要求。");
  expect(preview).toHaveTextContent("申请需附容量证明。");
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "ＧＲＩＤ 容量证明" } });
  expect(screen.getByRole("listitem")).toHaveTextContent("欧洲电网规范");
  expect(screen.getByRole("link", { name: "欧洲电网规范" })).toHaveAttribute("aria-describedby", detail);
  expect(screen.getByRole("button", { name: /欧洲电网规范/ })).toHaveAttribute("aria-controls", detail);
  fireEvent.keyDown(search, { key: "Escape" });
  const current = screen.getByRole("button", { name: /欧洲电网规范/ });
  current.focus();
  fireEvent.keyDown(current, { key: "Escape" });
  expect(current).toHaveFocus();
  expect(current).toHaveAttribute("aria-expanded", "false");
  expect(document.getElementById(detail)).toBeNull();
  expect(screen.getByRole("button", { name: /政策速览/ })).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("并网申请步骤。")).toBeVisible();
});

it("disambiguates identical titles even when a legacy source has a malformed URL", () => {
  const state = runtimeFixture("research");
  state.sources.push({ ...state.sources[0]!, id: "legacy", url: "invalid address" });
  render(<GuidedResearchSourceWorkspace state={state} actions={null} />);
  expect(screen.getByRole("link", { name: /^Official policy\s*\(example\.org\)$/ })).toBeVisible();
  const legacy = screen.getAllByRole("listitem")[1]!;
  expect(within(legacy).getByText("Official policy")).toBeVisible();
  expect(within(legacy).queryByRole("link")).toBeNull();
  fireEvent.click(within(legacy).getByRole("button"));
  expect(within(legacy).getByText(state.sources[1]!.content)).toBeVisible();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
});

it.each([
  ["zh-CN", "在新标签页打开《欧洲电网规范》"],
  ["en", "Open 欧洲电网规范 in a new tab"],
] as const)("labels the external action in %s and opens the original safely", (locale, label) => {
  render(<I18nProvider initialLocale={locale}>
    <GuidedResearchSourceWorkspace state={comparisonFixture()} actions={null} />
  </I18nProvider>);
  const link = screen.getByRole("link", { name: label });
  expect(link).toHaveAttribute("title", label);
  expect(link).toHaveAttribute("href", "https://www.example.org/grid");
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

it("uses canonical report numbers, independent coverage filters and exact passages, even after sorting", () => {
  const state = comparisonFixture();
  state.brief.timeRange = "2024 至 2025 年";
  state.sources[0]!.url = "https://tw.trip.com/archive/";
  state.sources[0]!.title = "2026 神仙湖热门景点";
  state.sources[1]!.url = "https://hk.trip.com/grid#map";
  state.questionEvidence = [
    { sourceId: "grid", sectionId: "o1", questionId: "chapter:0/question:0", quote: "申请需附容量证明。", relevance: "direct" },
    { sourceId: state.sources[0]!.id, sectionId: "o1", questionId: "chapter:0/question:0", quote: "周末的湖边", relevance: "context" },
  ];
  const references = [{ number: 1, title: "European grid code", url: "https://hk.trip.com/grid" }];
  render(<GuidedResearchSourceWorkspace state={state} references={references} actions={null} />);
  const rows = screen.getAllByRole("listitem");
  expect(rows[0]).toHaveTextContent("未在本报告中引用");
  expect(rows[0]).toHaveTextContent("标题年份与研究范围不符");
  expect(rows[0]).toHaveTextContent("链接可能指向首页或整期内容");
  expect(rows[1]).toHaveTextContent("trip.com · 共 2 条");
  expect(rows[1]).toHaveTextContent("原题 · European grid code");
  expect(within(rows[1]!).getByLabelText("引用 1")).toBeVisible();
  const usage = screen.getByRole("combobox", { name: "报告引用" });
  fireEvent.change(usage, { target: { value: "cited" } });
  expect(screen.getByRole("listitem")).toHaveTextContent("欧洲电网规范");
  fireEvent.click(screen.getByRole("button", { name: /欧洲电网规范/ }));
  expect(screen.getByRole("listitem")).toHaveTextContent("直接证据 · 有哪些准入要求？");
  fireEvent.change(usage, { target: { value: "uncited" } });
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  fireEvent.change(screen.getByRole("combobox", { name: "与研究问题的关系" }), { target: { value: "context" } });
  expect(screen.getByRole("listitem")).toHaveTextContent("神仙湖");
  fireEvent.click(screen.getByRole("button", { name: "清除筛选" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
});
