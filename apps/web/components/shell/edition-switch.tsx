"use client";

/**
 * Switch to Cloud Workspace entry point from the Local Edition, with upfront trade-off disclosure.
 */
import * as React from "react";
import { ArrowRightLeft, ArrowUpRight, ExternalLink } from "lucide-react";
import { CLOUD_SWITCH_NOTES } from "@repo/contracts/deployment";
import { useDesktopAccountService } from "@/lib/desktop-account-service";
import { useCloudUrl } from "@/lib/edition";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const SWITCH_NOTE_KEYS: Record<(typeof CLOUD_SWITCH_NOTES)[number]["id"], MessageKey> = {
  "data-stays": "shell.editionSwitch.note.data-stays",
  "separate-account": "shell.editionSwitch.note.separate-account",
  "network-required": "shell.editionSwitch.note.network-required",
  "local-stays-running": "shell.editionSwitch.note.local-stays-running",
};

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

export function EditionSwitch({ compact = false }: { compact?: boolean } = {}): React.ReactElement {
  const configuredUrl = useCloudUrl();
  const { service } = useDesktopAccountService();
  const cloudUrl = service?.origin ?? configuredUrl;
  const { t, locale } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [hasDesktopSwitch, setHasDesktopSwitch] = React.useState(false);
  const [switching, setSwitching] = React.useState(false);
  const [switchErrorDetail, setSwitchErrorDetail] = React.useState<string | null>(null);
  const [hasSwitchError, setHasSwitchError] = React.useState(false);

  React.useEffect(() => {
    setHasDesktopSwitch(getDesktopWorkspaceBridge() !== null);
  }, []);

  const handleOpenChange = (nextOpen: boolean): void => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setHasSwitchError(false);
      setSwitchErrorDetail(null);
      setSwitching(false);
    }
  };

  const handleDesktopSwitch = async (): Promise<void> => {
    if (cloudUrl === null) return;
    const bridge = getDesktopWorkspaceBridge();
    if (!bridge?.switchToOnlineWorkspace) return;
    setSwitching(true);
    setHasSwitchError(false);
    setSwitchErrorDetail(null);
    try {
      const result = await bridge.switchToOnlineWorkspace(cloudUrl);
      const ok = typeof result === "boolean" ? result : Boolean(result?.ok);
      if (ok) {
        setOpen(false);
        return;
      }
      const detail =
        typeof result === "object" && result !== null && typeof result.error === "string" && result.error.trim()
          ? result.error.trim()
          : null;
      setSwitchErrorDetail(detail);
      setHasSwitchError(true);
    } catch (err) {
      const detail = err instanceof Error && err.message.trim() ? err.message.trim() : null;
      setSwitchErrorDetail(detail);
      setHasSwitchError(true);
    } finally {
      setSwitching(false);
    }
  };

  const switchErrorMessage = hasSwitchError
    ? switchErrorDetail
      ? t("shell.editionSwitch.errorWithDetail", { detail: switchErrorDetail })
      : t("shell.editionSwitch.errorPlain")
    : null;

  return (
    <>
      <Button
        size="xs"
        variant="ghost"
        data-testid="edition-switch-open"
        onClick={() => handleOpenChange(true)}
        className="gap-1 text-11 font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        {t(compact ? "shell.editionSwitch.openCompact" : "shell.editionSwitch.open")}
        {hasDesktopSwitch ? (
          <ArrowRightLeft aria-hidden className="h-3 w-3" />
        ) : (
          <ArrowUpRight aria-hidden className="h-3 w-3" />
        )}
      </Button>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent data-testid="edition-switch-dialog" className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("shell.editionSwitch.open")}</DialogTitle>
            <DialogDescription>
              {hasDesktopSwitch
                ? t("shell.editionSwitch.descDesktop")
                : t("shell.editionSwitch.descBrowser")}
            </DialogDescription>
          </DialogHeader>

          <ul data-testid="edition-switch-notes" className="space-y-1.5">
            {CLOUD_SWITCH_NOTES.map((note) => (
              <li key={note.id} data-testid={`edition-switch-note-${note.id}`} className="text-12 text-muted-foreground">
                {t(SWITCH_NOTE_KEYS[note.id])}
              </li>
            ))}
          </ul>

          <div className="rounded-card border border-border-subtle bg-muted/40 p-2.5">
            <p className="mb-1.5 text-11 font-medium text-card-foreground">
              {t("shell.editionSwitch.gainedHeading")}
            </p>
            <ul data-testid="edition-switch-gains" className="space-y-1 text-11 text-muted-foreground">
              <li>
                {locale === "en"
                  ? "Official cloud reasoning & image models directly inside the desktop client (Plan B / Plan C, zero BYOK)"
                  : "在桌面客户端内直接启用官方云端模型（模式 B / C，无需自带 Key）"}
              </li>
              <li>
                {locale === "en"
                  ? "Cross-device cloud sync for chats, AIDT workshops, projects, surveys, and whiteboards"
                  : "对话、AIDT 工作坊、项目大脑、问卷与白板的跨端云同步"}
              </li>
              <li>
                {locale === "en"
                  ? "Team collaboration, member invitations, organization RBAC, and shared knowledge graph"
                  : "多人实时协同、成员邀请、组织权限管理与共享组织大脑"}
              </li>
            </ul>
          </div>

          {switchErrorMessage !== null && (
            <p
              role="alert"
              data-testid="edition-switch-error"
              className="rounded-card border border-warning-tint-foreground/30 bg-warning-tint px-2 py-1.5 text-11 text-warning-tint-foreground"
            >
              {switchErrorMessage}
            </p>
          )}

          <DialogFooter>
            <Button variant="ghost" onClick={() => handleOpenChange(false)} data-testid="edition-switch-cancel">
              {t("shell.editionSwitch.stayLocal")}
            </Button>
            {cloudUrl === null ? (
              <p
                data-testid="edition-switch-unconfigured"
                className="rounded-card border border-warning-tint-foreground/30 bg-warning-tint px-2 py-1.5 text-11 text-warning-tint-foreground"
              >
                {t("shell.editionSwitch.unconfigured")}
              </p>
            ) : hasDesktopSwitch ? (
              <Button
                type="button"
                data-testid="edition-switch-confirm"
                disabled={switching}
                onClick={() => void handleDesktopSwitch()}
              >
                {switching
                  ? t("shell.editionSwitch.switchingDesktop")
                  : t("shell.editionSwitch.confirmDesktop")}
                <ArrowRightLeft aria-hidden className="ml-1 h-3 w-3" />
              </Button>
            ) : (
              <Button asChild data-testid="edition-switch-confirm">
                <a href={cloudUrl} target="_blank" rel="noopener noreferrer">
                  {t("shell.editionSwitch.confirmBrowser")}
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
