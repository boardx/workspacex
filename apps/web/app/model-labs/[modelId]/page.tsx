"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Cpu, Download, ShieldAlert, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ModelInteractivePlayground } from "@/components/model-labs/model-interactive-playground";
import { ModelShowcaseVideoPlayer } from "@/components/model-labs/model-showcase-video-player";
import { LOCAL_MODEL_LAB_SPECS, findLocalModelLabSpec } from "@/lib/local-model-lab-specs";
import { fetchCoreModelsStatus, pullCoreModel } from "@/lib/model-routing-policy";

export default function LocalModelLabDetailPage() {
  const params = useParams<{ modelId: string }>();
  const rawModelId = typeof params?.modelId === "string" ? params.modelId : "";
  const spec = findLocalModelLabSpec(rawModelId) ?? LOCAL_MODEL_LAB_SPECS[0]!;

  const [installed, setInstalled] = React.useState(false);
  const [downloading, setDownloading] = React.useState(false);
  const [downloadNotice, setDownloadNotice] = React.useState<string | null>(null);

  const refreshInstallStatus = React.useCallback(async () => {
    try {
      const st = await fetchCoreModelsStatus();
      const catEntry = st.catalog?.find((c) => c.id === spec.id);
      const inOllama = (st.models ?? []).some((m) => m === spec.id || m.startsWith(spec.id));
      setInstalled(Boolean(catEntry?.installed || inOllama));
    } catch {
      setInstalled(false);
    }
  }, [spec.id]);

  React.useEffect(() => {
    setDownloadNotice(null);
    void refreshInstallStatus();
  }, [refreshInstallStatus]);

  const handleInstall = async () => {
    setDownloading(true);
    setDownloadNotice(`正在通过本地 Rust Core 拉取 ${spec.name}（${spec.sizeLabel}，支持断点续传）…`);
    try {
      await pullCoreModel(spec.id);
      setDownloadNotice(`✓ 已发起 ${spec.name} 断点续传下载任务，可在模型管理页查看实时进度。`);
      void refreshInstallStatus();
    } catch {
      setDownloadNotice("未检测到运行中的本地 WorkSpaceX Core，请在桌面客户端中点击下载。");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6" data-testid={`model-lab-page-${spec.slug}`}>
      {/* Top breadcrumb + 8-model quick switcher */}
      <div className="space-y-3 border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/model-labs"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回全部 8 个本地模型
          </Link>
          <div className="flex items-center gap-2">
            {installed ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                本机已安装就绪
              </span>
            ) : (
              <Button type="button" size="sm" disabled={downloading} onClick={() => void handleInstall()}>
                <Download className="mr-1.5 h-3.5 w-3.5" />
                {downloading ? "正在发起下载…" : `下载 ${spec.name} (${spec.sizeLabel})`}
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {LOCAL_MODEL_LAB_SPECS.map((item) => (
            <Link
              key={item.id}
              href={`/model-labs/${item.slug}`}
              className={
                item.id === spec.id
                  ? "rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground"
                  : "rounded-full border border-border bg-muted/40 px-3 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              }
            >
              {item.name}
            </Link>
          ))}
        </div>
      </div>

      {/* Hero Title */}
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
            {spec.installTierLabel}
          </span>
          <span className="rounded-full border border-border bg-muted px-2.5 py-0.5 font-mono text-xs text-foreground">
            {spec.sizeLabel}
          </span>
          <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-xs text-muted-foreground">
            {spec.runtimeEngine}
          </span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {spec.name} · {spec.capability}
        </h1>
        <p className="text-sm text-muted-foreground">{spec.summary}</p>
        {downloadNotice && <p className="text-xs font-medium text-primary">{downloadNotice}</p>}
      </header>

      {/* Short Video Demo + Deep Capability Study */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <ModelShowcaseVideoPlayer spec={spec} />

        <aside className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden />
              模型能力深度研究
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{spec.placementNote}</p>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-xs font-semibold text-foreground">核心优势</h3>
            <ul className="space-y-1 text-xs leading-relaxed text-muted-foreground">
              {spec.strengths.map((s) => (
                <li key={s}>• {s}</li>
              ))}
            </ul>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-xs font-semibold text-foreground">典型使用位置</h3>
            <ul className="space-y-1 text-xs leading-relaxed text-muted-foreground">
              {spec.useCases.map((u) => (
                <li key={u}>✓ {u}</li>
              ))}
            </ul>
          </div>

          <div className="space-y-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
            <h3 className="flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden />
              能力边界与选型建议
            </h3>
            <ul className="space-y-1 text-xs leading-relaxed text-amber-800/90 dark:text-amber-200/90">
              {spec.boundaries.map((b) => (
                <li key={b}>· {b}</li>
              ))}
            </ul>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
            <Cpu className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span>{spec.hardwareAdvice}</span>
          </div>
        </aside>
      </div>

      {/* Interactive Live Playground */}
      <ModelInteractivePlayground
        spec={spec}
        installed={installed}
        onRequestInstall={() => void handleInstall()}
      />
    </main>
  );
}
