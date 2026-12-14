"use client";

/**
 * 「切到在线正式系统」 —— 本地版里切往在线工作区的入口，且**先把代价说清楚再走**。
 *
 * ## 桌面外壳 vs 纯浏览器部署（Phase 22 F05 / #8104）
 *
 * - **桌面客户端（Electron）**：通过 `window.workspaceXDesktop.switchToOnlineWorkspace`
 *   在同一个桌面窗口内切换到隔离会话（`persist:online`、无本机 preload API）的在线工作区，
 *   保留本机窗口与当前项目状态；在线不可达时留在/可随时返回本机工作区，不再跳出到外部浏览器。
 * - **纯浏览器部署**：没有桌面外壳桥接，沿用标准的新标签页链接（`target="_blank"`）。
 *
 * ## 没配在线地址时不画死按钮
 *
 * `parseCloudUrl` 拿不到合法地址 ⇒ 对话框如实说这份安装包没配，并给出仍然可用的那条路
 * （把成果导出到正式组织）。本仓不许给用户一个点了没反应的按钮
 * （`lint-dead-controls.mjs` 管的正是这件事）。
 */
import * as React from "react";
import { ArrowRightLeft, ArrowUpRight, ExternalLink } from "lucide-react";
import { CAPABILITY_AVAILABILITY_LABEL, CLOUD_SWITCH_NOTES, capabilitiesMissingIn } from "@repo/contracts/deployment";
import { useCloudUrl } from "@/lib/edition";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

/** 本地版切过去能多拿到的能力 = 本地版缺的那些。单一来源是契约的能力矩阵。 */
const GAINED = capabilitiesMissingIn("local");

interface DesktopWorkspaceSwitchResult {
  readonly ok: boolean;
  readonly error?: string;
}

interface DesktopWorkspaceBridge {
  switchToOnlineWorkspace?: (url?: string) => Promise<DesktopWorkspaceSwitchResult | boolean>;
}

function getDesktopWorkspaceBridge(): DesktopWorkspaceBridge | null {
  if (typeof window === "undefined") return null;
  const desktop = (window as unknown as { workspaceXDesktop?: DesktopWorkspaceBridge }).workspaceXDesktop;
  return typeof desktop?.switchToOnlineWorkspace === "function" ? desktop : null;
}

export function EditionSwitch(): React.ReactElement {
  const cloudUrl = useCloudUrl();
  const [open, setOpen] = React.useState(false);
  const [hasDesktopSwitch, setHasDesktopSwitch] = React.useState(false);
  const [switching, setSwitching] = React.useState(false);
  const [switchError, setSwitchError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setHasDesktopSwitch(getDesktopWorkspaceBridge() !== null);
  }, []);

  const handleOpenChange = (nextOpen: boolean): void => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setSwitchError(null);
      setSwitching(false);
    }
  };

  const handleDesktopSwitch = async (): Promise<void> => {
    if (cloudUrl === null) return;
    const bridge = getDesktopWorkspaceBridge();
    if (!bridge?.switchToOnlineWorkspace) return;
    setSwitching(true);
    setSwitchError(null);
    try {
      const result = await bridge.switchToOnlineWorkspace(cloudUrl);
      const ok = typeof result === "boolean" ? result : Boolean(result?.ok);
      if (ok) {
        setOpen(false);
        return;
      }
      const detail = typeof result === "object" && result !== null && typeof result.error === "string" && result.error.trim()
        ? `（${result.error.trim()}）`
        : "";
      setSwitchError(`在线工作区暂时无法连接${detail}，当前仍保留在本机工作区，你可以继续离线工作或稍后重试。`);
    } catch (err) {
      const detail = err instanceof Error && err.message.trim() ? `（${err.message.trim()}）` : "";
      setSwitchError(`在线工作区暂时无法连接${detail}，当前仍保留在本机工作区，你可以继续离线工作或稍后重试。`);
    } finally {
      setSwitching(false);
    }
  };

  return (
    <>
      <Button
        size="xs"
        variant="ghost"
        data-testid="edition-switch-open"
        onClick={() => handleOpenChange(true)}
        className="gap-1 text-11 font-medium"
      >
        切到在线正式系统
        {hasDesktopSwitch ? (
          <ArrowRightLeft aria-hidden className="h-3 w-3" />
        ) : (
          <ArrowUpRight aria-hidden className="h-3 w-3" />
        )}
      </Button>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent data-testid="edition-switch-dialog" className="max-w-lg">
          <DialogHeader>
            <DialogTitle>切到在线正式系统</DialogTitle>
            <DialogDescription>
              {hasDesktopSwitch
                ? "在线系统会在当前窗口内打开，与本机工作区保持独立会话，随时可切回本机。走之前有四件事要先知道。"
                : "在线系统会在浏览器里打开。走之前有四件事要先知道。"}
            </DialogDescription>
          </DialogHeader>

          <ul data-testid="edition-switch-notes" className="space-y-1.5">
            {CLOUD_SWITCH_NOTES.map((note) => (
              <li key={note.id} data-testid={`edition-switch-note-${note.id}`} className="text-12 text-muted-foreground">
                {note.statement}
              </li>
            ))}
          </ul>

          <div className="rounded-card border border-border-subtle bg-muted/40 p-2">
            <p className="mb-1 text-11 font-medium text-card-foreground">在线系统多出来的能力</p>
            <ul data-testid="edition-switch-gains">
              {GAINED.map((row) => (
                <li key={row.id} data-testid={`edition-switch-gain-${row.id}`} className="text-11 text-muted-foreground">
                  {row.capability}
                  <span className="mx-1 opacity-70">·</span>
                  本地版{CAPABILITY_AVAILABILITY_LABEL[row.local]}
                </li>
              ))}
            </ul>
          </div>

          {switchError !== null && (
            <p
              role="alert"
              data-testid="edition-switch-error"
              className="rounded-card border border-warning-tint-foreground/30 bg-warning-tint px-2 py-1.5 text-11 text-warning-tint-foreground"
            >
              {switchError}
            </p>
          )}

          <DialogFooter>
            <Button variant="ghost" onClick={() => handleOpenChange(false)} data-testid="edition-switch-cancel">
              留在本地版
            </Button>
            {cloudUrl === null ? (
              // 没配地址：说清楚是什么状况 + 还能做什么，而不是一个点了没反应的按钮
              // 2026-09-22 实测修正：这里原本是裸的 `text-warning-foreground`，**没有背景**。
              // `--warning-foreground` 是给实心 `bg-warning` 配的前景色，在浅色主题里它是
              // **白色**——于是这段话是白字白底，用户什么也看不见。
              // ⚠ 而所有几何判据都说它「可见」：`isVisible()` 为真、`getBoundingClientRect`
              //   给出 373×48、`elementFromPoint` 返回它自己。对比度不在它们的判据里。
              //   浏览器面板当时是深色主题，读到的是深棕色，更掩盖了这件事。
              //   改用成对的 tint 档（`bg-warning-tint` + `text-warning-tint-foreground`，
              //   该组合由 `scripts/check-token-contrast.mjs` 看住），与本地版导出面板那条一致。
              <p
                data-testid="edition-switch-unconfigured"
                className="rounded-card border border-warning-tint-foreground/30 bg-warning-tint px-2 py-1.5 text-11 text-warning-tint-foreground"
              >
                这份安装包还没配在线系统的地址，没法直接打开。请向提供这份安装包的人要在线地址。
                本机的成果不受影响：在产出上用「下载」保存下来，之后在在线系统里上传即可。
              </p>
            ) : hasDesktopSwitch ? (
              <Button
                type="button"
                data-testid="edition-switch-confirm"
                disabled={switching}
                onClick={() => void handleDesktopSwitch()}
              >
                {switching ? "正在切换到在线工作区…" : "在当前窗口切换到在线工作区"}
                <ArrowRightLeft aria-hidden className="ml-1 h-3 w-3" />
              </Button>
            ) : (
              <Button asChild data-testid="edition-switch-confirm">
                {/* 纯浏览器部署无桌面外壳，沿用新标签页打开在线系统 */}
                <a href={cloudUrl} target="_blank" rel="noopener noreferrer">
                  在浏览器里打开在线系统
                  <ExternalLink aria-hidden className="ml-1 h-3 w-3" />
                </a>
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
