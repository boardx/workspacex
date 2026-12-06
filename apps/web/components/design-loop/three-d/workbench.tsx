"use client";

import * as React from "react";
import Link from "next/link";
import type { designWorkbench as C } from "@repo/contracts";
import { loadSand3D } from "@/lib/live-design-workbench";
import { ArrowLeft, Box, ChevronDown, Download, ExternalLink, Layers3, LocateFixed, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { library, makeVariants, placeAsset, searchLibrary, type Asset, type Part, type Version } from "./catalog";
import type { createViewport, Format, View } from "./scene";
import { ThreeDConversation } from "./conversation";

const defaultDimensions = { width: 38, depth: 28, height: 20, diameter: 12 };
const formatLabels: Record<Format, string> = { glb: "GLB · 材质与装配", obj: "OBJ · 网格（米）", stl: "STL · 网格（毫米）" };

function buildForma(dimensions: C.ThreeDRecipe): Promise<{ glb: ArrayBuffer; triangles: number }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker("/design-3d/forma-worker.js", { type: "module" });
    const deadline = window.setTimeout(() => {
      worker.terminate();
      reject(new Error("生成超时。请重试。"));
    }, 15_000);
    const finish = () => {
      window.clearTimeout(deadline);
      worker.terminate();
    };
    worker.onmessage = ({ data }: MessageEvent<{ error: string } | { glb: ArrayBuffer; triangles: number }>) => {
      finish();
      if ("error" in data) reject(new Error(data.error));
      else resolve(data);
    };
    worker.onerror = () => {
      finish();
      reject(new Error("Forma 未能加载，请重试。"));
    };
    worker.postMessage(dimensions);
  });
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Local3DWorkbench() {
  const [name, setName] = React.useState("未命名 3D 原型");
  const [back, setBack] = React.useState("/studio/design-workbench");
  const [prompt, setPrompt] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [parts, setParts] = React.useState<readonly Part[]>([]);
  const [versions, setVersions] = React.useState<readonly Version[]>([]);
  const [activeVersion, setActiveVersion] = React.useState<number | null>(null);
  const nextVersionId = React.useRef(1);
  const [hidden, setHidden] = React.useState<readonly string[]>([]);
  const [exploded, setExploded] = React.useState(false);
  const [view, setView] = React.useState<View>("iso");
  const [dimensions, setDimensions] = React.useState(defaultDimensions);
  const [building, setBuilding] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const [message, setMessage] = React.useState<{ text: string; error?: boolean } | null>(null);
  const viewer = React.useRef<ReturnType<typeof createViewport> | null>(null);
  const viewport = React.useRef<HTMLDivElement>(null);
  const matches = searchLibrary(prompt, name, parts);
  const selected = matches.find(({ asset }) => asset.id === selectedId)?.asset ?? matches[0]?.asset;
  const current = selected && parts.some((part) => part.id === selected.id);
  const shell = parts.find((part) => part.id === "forma-shell");
  const baseHeight = parts.find((part) => part.kind === "asset" && part.asset.use === "base");
  const shellSeat = baseHeight?.kind === "asset" ? baseHeight.asset.dimensions[1] * baseHeight.scale : 0;

  React.useEffect(() => {
    const launch = new URLSearchParams(window.location.hash.slice(1));
    const title = launch.get("name")?.trim().slice(0, 200);
    if (title) {
      setName(title);
      if (searchLibrary(title, "", []).length) setPrompt(title);
    }
    if (launch.get("from") === "admin") setBack("/platform-admin/design-workbench");
    let disposed = false;
    void import("./scene").then(({ createViewport }) => {
      if (disposed || !viewport.current) return;
      viewer.current = createViewport(viewport.current);
      setReady(true);
    }).catch(() => {
      if (!disposed) setMessage({ text: "无法打开 3D 视口。请确认浏览器支持 WebGL 2。", error: true });
    });
    return () => {
      disposed = true;
      viewer.current?.dispose();
      viewer.current = null;
    };
  }, []);

  React.useEffect(() => {
    if (!ready) return;
    let current = true;
    void viewer.current?.show(parts.filter((part) => !hidden.includes(part.id)), exploded, view).catch(() => {
      if (current) setMessage({ text: "素材加载失败，请重选素材后再试。", error: true });
    });
    return () => { current = false; };
  }, [ready, parts, hidden, exploded, view]);

  function replaceScene(scene: readonly Part[], version: number | null = null) {
    setParts(scene);
    setActiveVersion(version);
    setHidden([]);
    setExploded(false);
  }

  function addAsset() {
    if (!selected || current) return;
    const next = placeAsset(selected, parts);
    replaceScene([
      ...parts.map((part) => part.id === "forma-shell" && selected.use === "base" ? { ...part, y: selected.dimensions[1] } : part),
      next,
    ]);
    setMessage({ text: `已添加 Sand3D ${selected.title}。` });
  }

  function generateVariants() {
    if (!selected || !prompt.trim()) return;
    const alternate = matches.find(({ asset }) =>
      asset.id !== selected.id && asset.use === selected.use && !parts.some((part) => part.id === asset.id)
    )?.asset;
    const candidates = makeVariants(prompt, selected, parts, nextVersionId.current, alternate);
    const first = candidates[0];
    if (!first) return;
    nextVersionId.current += candidates.length;
    setVersions((previous) => [...candidates, ...previous]);
    replaceScene(first.parts, first.id);
    setMessage({ text: `以 ${selected.title} 生成了 3 个方案，保留了当前装配中的其他零件。` });
  }

  async function generateShell(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBuilding(true);
    setMessage({ text: "正在生成并检查壳体…" });
    try {
      const { glb, triangles } = await buildForma({ ...dimensions, shape: "housing", hole: dimensions.diameter, wall: 2 });
      const old = shell;
      const part: Part = {
        kind: "forma", id: "forma-shell", label: "Forma 带孔壳体", glb, parameters: dimensions,
        scale: 1, yaw: 0, x: old?.x ?? 0, y: shellSeat, z: old?.z ?? 0,
      };
      replaceScene([...parts.filter(({ id }) => id !== part.id), part]);
      setMessage({ text: `Forma 生成成功 · ${triangles} 个三角面 · 网格闭合。` });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "壳体生成失败，请重试。", error: true });
    } finally {
      setBuilding(false);
    }
  }

  async function buildConversationPlan(plan: C.ThreeDPlan, reference?: C.Sand3DResult) {
    setBuilding(true);
    setMessage({ text: reference ? "正在导入 Sand3D 模型并生成 Forma 几何…" : "正在生成 Forma 几何…" });
    try {
      let asset: Asset | undefined;
      let referenceFailed = false;
      let referencePart = parts.find((part) => part.id === reference?.assetId);
      if (referencePart?.kind === "asset") asset = referencePart.asset;
      if (reference && !referencePart) {
        try {
          const [{ usda }, { importSand3D }] = await Promise.all([
            loadSand3D({ dataset: reference.dataset, row: reference.row, assetId: reference.assetId }),
            import("./scene"),
          ]);
          const { glb, dimensions: assetSize } = await importSand3D(usda);
          asset = {
            id: reference.assetId, title: reference.title, description: reference.dataset,
            terms: [], use: "object", dimensions: assetSize, url: reference.datasetUrl,
            attribution: reference.attribution, license: reference.sourceLicense, geometry: glb,
          };
          const footprint = Math.max(assetSize[0], assetSize[2]);
          const target = plan.referenceLength ?? Math.max(60, ...plan.variants.map(({ recipe }) => recipe.width * 2));
          referencePart = placeAsset(asset, parts, target / footprint);
        } catch {
          referenceFailed = true;
        }
      }
      const baseline = referencePart && !parts.includes(referencePart) ? [...parts, referencePart] : parts;
      const assetBase = baseline.find((part) => part.kind === "asset" && part.asset.use === "base");
      const firstId = nextVersionId.current;
      const candidates = await Promise.all(plan.variants.map(async (variant, index): Promise<Version> => {
        const { recipe } = variant;
        const generated = await buildForma(recipe);
        const replacing = baseline.find((part) => part.id === variant.replacePartId);
        const anchor = variant.placement === "atop" ? assetBase ?? referencePart : referencePart ?? assetBase;
        const footprint = anchor?.kind === "asset" ? Math.max(anchor.asset.dimensions[0], anchor.asset.dimensions[2]) * anchor.scale : 0;
        const anchorHeight = anchor?.kind === "asset" ? anchor.asset.dimensions[1] * anchor.scale : 0;
        const x = anchor ? anchor.x + (variant.placement === "beside" ? footprint / 2 + recipe.width / 2 + 5 : 0) : 0;
        const part: Part = {
          id: replacing?.id ?? `forma-ai-${firstId + index}`,
          label: `Forma · ${variant.title}`, kind: "forma", glb: generated.glb,
          parameters: { ...recipe, diameter: recipe.hole, ...(plan.scaleDenominator ? { scaleDenominator: plan.scaleDenominator } : {}) },
          scale: 1, yaw: replacing?.yaw ?? 0, z: replacing?.z ?? anchor?.z ?? 0,
          x: replacing?.x ?? x,
          y: replacing?.y ?? (variant.placement === "atop" && anchor ? anchor.y + anchorHeight : 0),
        };
        return {
          id: firstId + index, label: variant.title, asset, detail: variant.why,
          parts: [...baseline.filter((item) => item.id !== part.id), part],
        };
      }));
      const first = candidates[0];
      if (!first) return false;
      nextVersionId.current += candidates.length;
      setVersions((previous) => [...candidates, ...previous]);
      replaceScene(first.parts, first.id);
      const built = `用 Forma 生成了 ${candidates.length} 套不同几何。`;
      setMessage({ text: asset
        ? `已从 Sand3D 导入 ${asset.title}，并${built}`
        : referenceFailed ? `Sand3D 参考模型未能导入。已${built}` : `已${built}` });
      return true;
    } catch {
      setMessage({ text: "未能生成几何。可以继续对话调整模型尺寸。", error: true });
      return false;
    } finally {
      setBuilding(false);
    }
  }

  function moveShell(axis: "x" | "z", value: number) {
    if (!Number.isFinite(value)) return;
    setParts((previous) => previous.map((part) => part.id === "forma-shell" ? { ...part, [axis]: value } : part));
    setActiveVersion(null);
  }

  async function exportCurrent(format: Format) {
    if (!parts.length) return;
    setExporting(true);
    try {
      const { exportModel } = await import("./scene");
      const suffix = activeVersion === null ? "" : `-V${activeVersion}`;
      const filename = name.replace(/[\\/:*?"<>|]/g, "_") + suffix;
      download(await exportModel(parts, format, name), `${filename}.${format}`);
      setMessage({ text: `已导出 ${parts.length} 个零件的装配 ${format.toUpperCase()}。` });
    } catch {
      setMessage({ text: "导出失败，请重试。", error: true });
    } finally {
      setExporting(false);
    }
  }

  function exportCredits() {
    const assets = parts.filter((part) => part.kind === "asset").map((part) => part.asset);
    download(new Blob([assets.map((asset) =>
      [asset.title, asset.attribution, asset.license ?? "", asset.url].filter(Boolean).join("\n")
    ).join("\n\n")], { type: "text/plain;charset=utf-8" }), "sand3d-attribution.txt");
  }

  return (
    <div className="flex min-h-full min-w-0 flex-col bg-background text-background-foreground" data-testid="design-3d-workbench">
      <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2.5">
        <Button asChild variant="ghost" size="sm" data-testid="design-home">
          <Link href={back}><ArrowLeft aria-hidden className="size-4" /> 工作台</Link>
        </Button>
        <h1 className="min-w-0 truncate text-14 font-semibold">{name}</h1>
        <span className="rounded-control bg-muted px-2 py-1 text-10 text-muted-foreground">3D 原型</span>
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden text-11 text-muted-foreground sm:inline">本地草稿 · 刷新前请导出</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" disabled={!parts.length || exporting} data-testid="export-menu">
                <Download aria-hidden className="size-4" /> 导出 <ChevronDown aria-hidden className="size-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {(["glb", "obj", "stl"] as const).map((format) => (
                <DropdownMenuItem key={format} data-testid={`export-${format}`} onSelect={() => void exportCurrent(format)}>
                  {formatLabels[format]}
                </DropdownMenuItem>
              ))}
              {parts.some((part) => part.kind === "asset") && (
                <DropdownMenuItem data-testid="export-attribution" onSelect={exportCredits}>素材署名 TXT</DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <div className="grid min-w-0 flex-1 grid-cols-1 lg:grid-cols-[16rem_minmax(0,1fr)_16rem] xl:grid-cols-[17rem_minmax(0,1fr)_17rem]">
        <aside className="min-w-0 border-border bg-panel p-3 lg:border-r" aria-label="提示词与素材">
          <ThreeDConversation name={name} parts={parts} building={building} onBuild={buildConversationPlan} />
          <details className="mt-4 border-t border-border pt-3" open>
            <summary className="cursor-pointer text-12 font-medium">手动浏览精选素材</summary>
          <div className="mt-2 grid gap-2">
            <label htmlFor="design-3d-prompt" className="flex items-center gap-2 text-13 font-semibold"><Search aria-hidden className="size-4" /> 提示词</label>
            <Textarea
              id="design-3d-prompt" rows={3} placeholder="例如：长 120 mm 的桌面皮卡模型"
              value={prompt} onChange={(event) => { setPrompt(event.target.value); setSelectedId(null); }}
              maxLength={280} data-testid="sand3d-prompt"
            />
            <Button variant="primary" size="sm" disabled={!selected || !prompt.trim() || !ready || building} onClick={generateVariants} data-testid="generate-variants">
              <Layers3 aria-hidden className="size-4" /> 生成 3 个方案
            </Button>
          </div>
          <div className="mb-2 mt-5 flex items-baseline justify-between gap-2">
            <h2 className="text-13 font-semibold">Sand3D 素材</h2>
            <span className="text-10 text-muted-foreground" data-testid="sand3d-match-count">{matches.length} / {library.length} 个精选</span>
          </div>
          {matches.length ? (
            <ul className="grid max-h-64 min-w-0 gap-1.5 overflow-y-auto pr-1">
              {matches.map(({ asset }) => (
                <li key={asset.id}>
                  <button
                    type="button" aria-pressed={selected?.id === asset.id}
                    data-testid={`sand3d-result-${asset.id}`} onClick={() => setSelectedId(asset.id)}
                    className="flex w-full items-center gap-2 rounded-control border border-border bg-card px-2.5 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-ring aria-pressed:bg-muted"
                  >
                    <Box aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0">
                      <span className="block truncate text-12 font-medium">{asset.title}</span>
                      <span className="block truncate text-10 text-muted-foreground">{asset.description}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-control border border-dashed border-border p-3 text-12 text-muted-foreground" data-testid="sand3d-no-match">精选素材中没有匹配项。试试「车子」「灯」或「支架」。</p>
          )}
          {selected && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" disabled={!ready || current || building} onClick={addAsset} data-testid="add-sand3d">
                {current ? "已添加" : selected.use === "base" ? "添加底板" : "添加素材"}
              </Button>
              <a className="inline-flex items-center gap-1 text-11 text-muted-foreground underline" href={selected.url} title={selected.attribution} target="_blank" rel="noreferrer">来源 <ExternalLink aria-hidden className="size-3" /></a>
            </div>
          )}
          </details>
        </aside>
        <section className="relative order-first flex min-h-[24rem] min-w-0 flex-col bg-background lg:order-none lg:min-h-[calc(100dvh-4rem)]" aria-label="3D 视口">
          <div className="absolute inset-x-0 top-0 z-10 flex flex-wrap gap-1 border-b border-border bg-card p-2">
            <Button variant={view === "iso" ? "outline" : "ghost"} size="sm" aria-pressed={view === "iso"} onClick={() => { setView("iso"); viewer.current?.fit("iso"); }} data-testid="view-iso">等轴</Button>
            <Button variant={view === "top" ? "outline" : "ghost"} size="sm" aria-pressed={view === "top"} onClick={() => { setView("top"); viewer.current?.fit("top"); }} data-testid="view-top">俯视</Button>
            <Button variant="ghost" size="sm" disabled={!ready} onClick={() => viewer.current?.fit(view)} data-testid="view-fit"><LocateFixed aria-hidden className="size-4" /> 适应视图</Button>
            <Button variant={exploded ? "outline" : "ghost"} size="sm" disabled={parts.length < 2} aria-pressed={exploded} onClick={() => setExploded(!exploded)} data-testid="view-explode">分解预览</Button>
          </div>
          <div ref={viewport} className="absolute inset-0 bg-background text-background-foreground" data-testid="assembly-viewport" />
          {!parts.length && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center px-4">
              <p className="rounded-control border border-border bg-card px-4 py-2 text-center text-12 text-muted-foreground">输入提示词生成方案，或添加一个 Sand3D 素材。</p>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-3 py-2 text-11 text-muted-foreground">
            <span role="status" data-testid="build-status" className={message?.error ? "text-destructive" : undefined}>{message?.text ?? "拖动旋转 · 滚轮缩放"}</span>
            <span>毫米 · Y 向上</span>
          </div>
        </section>
        <aside className="min-w-0 border-border bg-panel p-3 lg:border-l" aria-label="方案与零件">
          <h2 className="text-13 font-semibold">方案版本</h2>
          {versions.length ? (
            <ul className="mt-2 grid max-h-48 gap-1 overflow-y-auto">
              {versions.map((version) => (
                <li key={version.id}>
                  <Button
                    type="button" variant={activeVersion === version.id ? "outline" : "ghost"}
                    size="sm" className="h-auto w-full justify-between gap-2 whitespace-normal px-2 py-1.5 text-left"
                    aria-pressed={activeVersion === version.id} data-testid={`prototype-version-${version.id}`}
                    disabled={building} onClick={() => { replaceScene(version.parts, version.id); setMessage({ text: `已打开 V${version.id} · ${version.label}。` }); }}
                  >
                    <span className="min-w-0">
                      <span className="block">V{version.id} · {version.label}</span>
                      <span className="block truncate text-10 text-muted-foreground">{version.asset?.title}</span>
                    </span>
                    <span className="max-w-[45%] text-10 text-muted-foreground">{version.detail}</span>
                  </Button>
                </li>
              ))}
            </ul>
          ) : <p className="mt-1 text-11 text-muted-foreground">生成后可在这里切换和导出各版本。</p>}
          <h2 className="mb-2 mt-4 border-t border-border pt-3 text-13 font-semibold">当前零件</h2>
          {parts.length ? (
            <ul className="grid max-h-44 gap-1 overflow-y-auto">
              {parts.map((part) => (
                <li key={part.id} className="flex items-center gap-2">
                  <input
                    type="checkbox" id={`visible-${part.id}`} aria-label={`显示${part.label}`}
                    data-testid={part.kind === "forma" && part.id === "forma-shell" ? "show-shell" : part.kind === "asset" && part.asset.use === "base" ? "show-base" : `show-${part.id}`}
                    checked={!hidden.includes(part.id)} onChange={(event) => {
                      setHidden(event.target.checked ? hidden.filter((id) => id !== part.id) : [...hidden, part.id]);
                    }}
                    className="size-4 accent-primary"
                  />
                  <label htmlFor={`visible-${part.id}`} className="text-12">{part.label}</label>
                </li>
              ))}
            </ul>
          ) : <p className="text-11 text-muted-foreground">还没有零件。</p>}
          <details className="mt-4 border-t border-border pt-3">
            <summary className="cursor-pointer text-13 font-semibold" data-testid="forma-tools">Forma 壳体</summary>
            <form onSubmit={(event) => void generateShell(event)} className="mt-3 grid gap-2">
              <div className="grid grid-cols-2 gap-2">
                {([
                  ["width", "宽", 24, 100], ["depth", "深", 20, 80],
                  ["height", "高", 8, 60], ["diameter", "孔径", 3, 65],
                ] as const).map(([key, label, min, max]) => (
                  <label key={key} className="grid min-w-0 gap-1 text-11 text-muted-foreground">
                    {label}
                    <Input
                      type="number" value={Number.isFinite(dimensions[key]) ? dimensions[key] : ""} min={min} max={max} step="0.5" required
                      onChange={(event) => setDimensions({ ...dimensions, [key]: event.target.value === "" ? NaN : event.target.valueAsNumber })}
                      data-testid={key === "diameter" ? "shell-hole" : `shell-${key}`}
                    />
                  </label>
                ))}
              </div>
              <Button variant="outline" size="sm" type="submit" disabled={building || !ready} data-testid="generate-forma">{shell ? "重新生成壳体" : "生成带孔壳体"}</Button>
            </form>
            {shell && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                {(["x", "z"] as const).map((axis) => (
                  <label key={axis} className="grid min-w-0 gap-1 text-11 text-muted-foreground">
                    {axis.toUpperCase()} 偏移
                    <Input type="number" value={shell[axis]} disabled={building} onChange={(event) => moveShell(axis, event.target.valueAsNumber)} data-testid={`placement-${axis}`} />
                  </label>
                ))}
                <Button
                  className="col-span-2" variant="outline" size="sm" disabled={building}
                  data-testid="seat-shell" onClick={() => {
                    setParts((previous) => previous.map((part) => part.id === "forma-shell" ? { ...part, x: 0, y: shellSeat, z: 0 } : part));
                    setActiveVersion(null);
                    setExploded(false);
                  }}
                >居中贴合底板</Button>
              </div>
            )}
          </details>
        </aside>
      </div>
    </div>
  );
}
