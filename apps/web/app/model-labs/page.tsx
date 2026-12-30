"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Cpu, Film, Sparkles } from "lucide-react";
import { LOCAL_MODEL_LAB_SPECS } from "@/lib/local-model-lab-specs";

const TIER_SECTIONS = [
  {
    tier: "default" as const,
    title: "基础包（安装包不内置 · 首次使用提示下载）",
    desc: "构成离线对话、纪要、读图与中英语义检索的核心闭环，不打入安装包以保持客户端轻量。",
  },
  {
    tier: "recommended" as const,
    title: "中文与图像增强（建议下载）",
    desc: "录后复转、扫描件与便利贴 OCR 入库、一键去背景可撤销掩膜，纯 CPU 即可高效运行。",
  },
  {
    tier: "optional" as const,
    title: "按设备选装 / 按需下载",
    desc: "FLUX.2 手绘分镜与参考图修改、Qwen3-TTS 原型配音、Depth Anything V2 单图空间分层。",
  },
];

export default function LocalModelsHubPage() {
  return (
    <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6" data-testid="local-models-hub">
      <header className="space-y-2 border-b border-border pb-5">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-3 py-1 text-12 font-medium text-muted-foreground">
          <Cpu className="h-3.5 w-3.5 text-primary" aria-hidden />
          WorkSpaceX 本地模型能力实验室（8 个本地模型 · 独立短视频演示 + 交互实测）
        </div>
        <h1 className="text-24 font-bold tracking-tight text-foreground">本地模型全貌与能力测试中心</h1>
        <p className="max-w-3xl text-14 text-muted-foreground">
          全部 8 个本地模型均配有独立能力研究页、16 秒分镜展示短视频（支持导出 .webm）与交互演示区。基础包同样不内置进安装包，按需提示下载并支持断点续传。
        </p>
      </header>

      {TIER_SECTIONS.map((sec) => {
        const items = LOCAL_MODEL_LAB_SPECS.filter((m) => m.installTier === sec.tier);
        return (
          <section key={sec.tier} className="space-y-3">
            <div>
              <h2 className="text-16 font-semibold text-foreground">{sec.title}</h2>
              <p className="text-12 text-muted-foreground">{sec.desc}</p>
            </div>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {items.map((m) => (
                <Link
                  key={m.id}
                  href={`/model-labs/${m.slug}`}
                  data-testid={`model-lab-card-${m.slug}`}
                  className="group flex flex-col justify-between rounded-xl border border-border bg-card p-4 shadow-sm transition-all hover:border-primary/60 hover:shadow-md"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-11 font-medium text-foreground">
                        {m.installTierLabel}
                      </span>
                      <span className="font-mono text-12 font-semibold text-primary">{m.sizeLabel}</span>
                    </div>
                    <h3 className="text-16 font-bold text-foreground transition-colors group-hover:text-primary">{m.name}</h3>
                    <div className="text-12 font-medium text-foreground/85">{m.capability}</div>
                    <p className="line-clamp-2 text-12 leading-relaxed text-muted-foreground">{m.placementNote}</p>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-3 text-12 font-medium text-primary">
                    <span className="inline-flex items-center gap-1.5">
                      <Film className="h-3.5 w-3.5" aria-hidden />
                      <Sparkles className="h-3.5 w-3.5" aria-hidden />
                      短视频演示 & 交互测试
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </div>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </main>
  );
}
