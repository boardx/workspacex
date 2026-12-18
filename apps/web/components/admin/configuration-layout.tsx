"use client";

import { useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { ChevronDown, Coins, CreditCard, Network, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";

export const configurationGroups = {
  system: ["平台能力与治理", "AI 基础配置", "数据治理"],
  module: ["订阅与套餐", "积分", "支付渠道", "聊天", "Agent 与 Skill", "研究", "访谈", "问卷", "画布", "项目", "知识图谱与检索", "录音与转录", "Workflow", "反馈", "运行诊断", "组织首页"],
} as const;

const english: Record<(typeof configurationGroups)[ConfigurationCategory][number], string> = {
  "平台能力与治理": "Platform governance", "AI 基础配置": "AI defaults", "数据治理": "Data governance",
  "订阅与套餐": "Subscriptions", "积分": "Credits", "支付渠道": "Payment channels", "聊天": "Chat",
  "Agent 与 Skill": "Agents and skills", "研究": "Research", "访谈": "Interviews", "问卷": "Surveys",
  "画布": "Canvas", "项目": "Projects", "知识图谱与检索": "Knowledge graph and retrieval",
  "录音与转录": "Recording and transcription", Workflow: "Workflow", "反馈": "Feedback",
  "运行诊断": "Diagnostics", "组织首页": "Organization home",
};

export type ConfigurationCategory = keyof typeof configurationGroups;
export type ConfigurationSection = (typeof configurationGroups)[ConfigurationCategory][number];

export function configurationGroupName(key: ConfigurationSection, chinese: boolean) {
  return chinese ? key : english[key];
}

export function ConfigurationLayout({
  category, group, onCategory, onGroup, chinese, children,
}: {
  category: ConfigurationCategory;
  group: ConfigurationSection;
  onCategory: (category: ConfigurationCategory) => void;
  onGroup: (group: ConfigurationSection) => void;
  chinese: boolean;
  children: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const normalized = query.normalize("NFKC").trim().toLowerCase();
  const entries = configurationGroups[category];
  const primary = category === "module" ? ["订阅与套餐", "积分", "知识图谱与检索"] : entries;
  const matches = entries.filter(name => [name, english[name]].some(text => text.toLowerCase().includes(normalized)));
  const secondary = matches.filter(key => !primary.some(name => name === key));
  function option(name: (typeof entries)[number]) {
    const index = entries.findIndex(n => n === name);
    const Icon = name === "订阅与套餐" ? CreditCard : name === "积分" ? Coins : name === "知识图谱与检索" ? Network
      : name === "数据治理" ? ShieldCheck : SlidersHorizontal;
    return <Button key={name} data-testid={`configuration-group-${index}`} type="button"
      className="h-auto justify-start gap-2 whitespace-normal px-3 py-2.5 text-left aria-pressed:bg-accent aria-pressed:text-brand-ink"
      aria-pressed={group === name} variant="ghost" onClick={() => onGroup(name)}>
      <Icon aria-hidden className="h-4 w-4 shrink-0" />{configurationGroupName(name, chinese)}
    </Button>;
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap gap-6 border-b border-border" aria-label={chinese ? "配置类型" : "Configuration type"} role="group">
        {(["system", "module"] as const).map((key) => (
          <Button key={key} data-testid={`configuration-${key}`} type="button" aria-pressed={category === key}
            variant="ghost" className="h-10 rounded-none border-b-2 border-transparent px-1 aria-pressed:border-brand-ink aria-pressed:text-brand-ink" onClick={() => { if (category !== key) { setQuery(""); onCategory(key); } }}>
            {key === "system" ? (chinese ? "系统配置" : "System settings") : (chinese ? "模块配置" : "Module settings")}
          </Button>
        ))}
      </div>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[11rem_minmax(0,1fr)]">
        <nav aria-label={chinese ? "配置分组" : "Configuration groups"} className="flex min-w-0 flex-wrap gap-1 lg:flex-col">
          {category === "module" && <Input type="search" value={query} className="mb-1 w-full"
            placeholder={chinese ? "搜索模块" : "Search modules"} aria-label={chinese ? "搜索模块" : "Search modules"}
            onChange={event => setQuery(event.target.value)} />}
          {matches.filter(name => primary.some(n => n === name)).map(option)}
          {matches.length === 0 && <div className="grid gap-1 p-2 text-12 text-muted-foreground">
            <span role="status">{chinese ? "没有匹配的模块" : "No matching modules"}</span>
            <Button size="sm" variant="outline" onClick={() => setQuery("")}>{chinese ? "清空搜索" : "Clear search"}</Button>
          </div>}
          {normalized ? secondary.map(option) : secondary.length > 0 && <details open={secondary.some(item => item === group)}
            className="group w-full border-t border-border pt-2">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-control px-3 py-2 text-13 font-medium transition-colors duration-fast hover:bg-muted">
              <ChevronDown aria-hidden className="h-4 w-4 group-open:rotate-180" />{chinese ? "其他分组" : "Other groups"} ({secondary.length})
            </summary>
            <div className="flex flex-wrap gap-1 lg:flex-col">{secondary.map(option)}</div>
          </details>}
        </nav>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
