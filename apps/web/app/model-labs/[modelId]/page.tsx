"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Cpu, Download, ShieldAlert, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ModelInteractivePlayground } from "@/components/models/model-interactive-playground";
import { ModelShowcaseVideoPlayer } from "@/components/models/model-showcase-video-player";
import { LOCAL_MODEL_LAB_SPECS, findLocalModelLabSpec, type LocalModelLabSpec } from "@/lib/local-model-lab-specs";
import { fetchCoreModelsStatus, fetchCorePullStatus, isCloudWebRuntime, pullCoreModel } from "@/lib/model-routing-policy";

export default function LocalModelLabDetailPage() {
  const params = useParams<{ modelId: string }>();
  const rawModelId = typeof params?.modelId === "string" ? params.modelId : "";
  const spec = findLocalModelLabSpec(rawModelId);
  if (!spec) {
    return <main className="p-6">未找到模型。<Link className="underline" href="/model-labs">返回模型列表</Link></main>;
  }
  return <ModelLab key={spec.id} spec={spec} />;
}

function ModelLab({ spec }: { readonly spec: LocalModelLabSpec }) {
  const [installed, setInstalled] = React.useState(false);
  const [canInstall, setCanInstall] = React.useState(false);
  const [downloading, setDownloading] = React.useState(false);
  const [downloadNotice, setDownloadNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (isCloudWebRuntime()) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      const status = await fetchCoreModelsStatus();
      if (!active) return;
      if (!status || status.ok === false) {
        if (downloading) {
          setDownloadNotice("无法读取下载状态，请在模型管理中查看。");
          setDownloading(false);
        }
        return;
      }
      const entry = status.catalog?.find((item) => item.id === spec.id);
      const ready = Boolean(
        entry?.installed || entry?.ready || entry?.status === "installed" ||
        status.installed?.includes(spec.id) || status.models?.includes(spec.id)
      );
      setInstalled(ready);
      setCanInstall(!status.isolated_mode);
      if (ready) {
        setDownloadNotice(null);
        setDownloading(false);
      } else if (downloading) {
        const pull = (await fetchCorePullStatus())[spec.id];
        if (!active) return;
        if (pull && ["error", "paused", "cancelled"].includes(pull.status)) {
          setDownloadNotice("下载已停止，请在模型管理中查看详情。");
          setDownloading(false);
        } else {
          timer = setTimeout(refresh, 3000);
        }
      }
    };
    if (downloading) timer = setTimeout(refresh, 3000);
    else void refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [spec.id, downloading]);

  const handleInstall = async () => {
    if (!canInstall || downloading || isCloudWebRuntime()) return;
    setDownloading(true);
    setDownloadNotice(`正在下载 ${spec.name}，可在模型管理中查看进度。`);
    const result = await pullCoreModel(spec.id);
    if (!result.ok) {
      setDownloading(false);
      setDownloadNotice(result.error || "下载失败，请检查本地服务后重试。");
    }
  };

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6" data-testid={`model-lab-page-${spec.slug}`}>
      {/* Top breadcrumb + 8-model quick switcher */}
      <div className="space-y-3 border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/model-labs"
            className="inline-flex items-center gap-1.5 text-12 font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回全部 8 个本地模型
          </Link>
          <div className="flex items-center gap-2">
            {installed ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-success px-3 py-1 text-12 font-semibold text-success-foreground">
                <CheckCircle2 className="h-3.5 w-3.5" />
                本机已安装
              </span>
            ) : canInstall ? (
              <Button type="button" size="sm" className="h-auto whitespace-normal py-1" disabled={downloading} onClick={() => void handleInstall()}>
                <Download className="mr-1.5 h-3.5 w-3.5" />
                {downloading ? "正在下载…" : `下载 ${spec.name} (${spec.sizeLabel})`}
              </Button>
            ) : (
              <span className="text-12 text-muted-foreground">请在桌面客户端安装并测试模型</span>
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
                  ? "rounded-full bg-primary px-3 py-1 text-12 font-semibold text-primary-foreground"
                  : "rounded-full border border-border bg-muted/40 px-3 py-1 text-12 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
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
          <span className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-12 font-semibold text-primary">
            {spec.installTierLabel}
          </span>
          <span className="rounded-full border border-border bg-muted px-2.5 py-0.5 font-mono text-12 text-foreground">
            {spec.sizeLabel}
          </span>
          <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-12 text-muted-foreground">
            {spec.runtimeEngine}
          </span>
        </div>
        <h1 className="text-24 font-bold tracking-tight text-foreground">
          {spec.name} · {spec.capability}
        </h1>
        <p className="text-14 text-muted-foreground">{spec.summary}</p>
        {downloadNotice && <p className="text-12 font-medium text-primary">{downloadNotice}</p>}
      </header>

      {/* Short Video Demo + Deep Capability Study */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <ModelShowcaseVideoPlayer spec={spec} />

        <aside className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm">
          <div>
            <h2 className="flex items-center gap-1.5 text-14 font-semibold text-foreground">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden />
              模型能力深度研究
            </h2>
            <p className="mt-1 text-12 leading-relaxed text-muted-foreground">{spec.placementNote}</p>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-12 font-semibold text-foreground">核心优势</h3>
            <ul className="space-y-1 text-12 leading-relaxed text-muted-foreground">
              {spec.strengths.map((s) => (
                <li key={s}>• {s}</li>
              ))}
            </ul>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-12 font-semibold text-foreground">典型使用位置</h3>
            <ul className="space-y-1 text-12 leading-relaxed text-muted-foreground">
              {spec.useCases.map((u) => (
                <li key={u}>✓ {u}</li>
              ))}
            </ul>
          </div>

          <div className="space-y-1.5 rounded-lg border border-border bg-warning-tint p-3">
            <h3 className="flex items-center gap-1 text-12 font-semibold text-warning-tint-foreground">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden />
              能力边界与选型建议
            </h3>
            <ul className="space-y-1 text-12 leading-relaxed text-warning-tint-foreground">
              {spec.boundaries.map((b) => (
                <li key={b}>· {b}</li>
              ))}
            </ul>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-12 text-muted-foreground">
            <Cpu className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span>{spec.hardwareAdvice}</span>
          </div>
        </aside>
      </div>

      {/* Interactive Live Playground */}
      <ModelInteractivePlayground
        spec={spec}
        installed={installed}
      />
    </main>
  );
}
