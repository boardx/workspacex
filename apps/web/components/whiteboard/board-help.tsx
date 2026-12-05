"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { CircleHelp, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import { BOARD_HELP_COMMAND_GROUPS, BOARD_TOOL_SHORTCUTS, shouldHandleBoardShortcut } from "./board-shortcuts";
import { BoardToolPopover } from "./board-tool-popover";

const TOOL_NAME_KEYS = {
  select: "englishCleanup.boardMenuDockSelect",
  hand: "englishCleanup.boardHelpHand",
  sticky: "englishCleanup.boardMenuDockSticky",
  text: "englishCleanup.boardMenuDockText",
  shape: "englishCleanup.boardMenuDockShapes",
  pen: "englishCleanup.boardHelpPen",
  connector: "englishCleanup.boardHelpConnector",
  eraser: "englishCleanup.boardHelpEraser",
} as const;

export function BoardHelp({ shortcutScope }: { shortcutScope?: RefObject<HTMLElement> }) {
  const { t } = useI18n();
  const label = t("englishCleanup.boardHelpTitle");
  const searchLabel = t("englishCleanup.boardHelpSearch");
  const clearLabel = t("englishCleanup.boardHelpClear");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const shortcutOrigin = useRef<HTMLElement | null>(null);
  const restoreOrigin = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!shortcutScope) return;
    function openFromKeyboard(event: KeyboardEvent) {
      if (open || event.key !== "?" || event.ctrlKey || event.metaKey ||
        !shouldHandleBoardShortcut(event, shortcutScope?.current ?? null)) return;
      if (!trigger.current) return;
      event.preventDefault();
      shortcutOrigin.current = event.target instanceof HTMLElement ? event.target : null;
      trigger.current.click();
    }
    window.addEventListener("keydown", openFromKeyboard);
    return () => window.removeEventListener("keydown", openFromKeyboard);
  }, [open, shortcutScope]);

  const needle = query.trim().toLocaleLowerCase();
  const groups = [
    {
      label: t("englishCleanup.boardHelpTools"),
      commands: [
        ...Object.entries(BOARD_TOOL_SHORTCUTS).map(([key, tool]) => ({ key: key.toUpperCase(), label: t(TOOL_NAME_KEYS[tool]) })),
        { key: "I", label: t("englishCleanup.boardMenuDockImage") },
      ],
    },
    ...BOARD_HELP_COMMAND_GROUPS.map(group => ({
      label: t(group.label),
      commands: group.commands.map(([label, key]) => ({ key, label: t(label) })),
    })),
  ].map(group => ({
    ...group,
    commands: group.commands.filter(command => `${command.label} ${command.key}`.toLocaleLowerCase().includes(needle)),
  })).filter(group => group.commands.length > 0);

  return (
    <BoardToolPopover
      label={label}
      showChevron={false}
      open={open}
      onOpenChange={next => {
        setOpen(next);
        if (!next) setQuery("");
      }}
      onEscapeKeyDown={event => {
        if (!event.defaultPrevented) restoreOrigin.current = shortcutOrigin.current;
      }}
      onCloseAutoFocus={event => {
        const origin = restoreOrigin.current;
        restoreOrigin.current = null;
        shortcutOrigin.current = null;
        if (origin?.isConnected) {
          event.preventDefault();
          origin.focus({ preventScroll: true });
        }
      }}
      trigger={
        <Button
          ref={trigger}
          data-testid="board-help-open"
          variant="ghost"
          size="icon"
          aria-label={label}
          aria-keyshortcuts={shortcutScope ? "?" : undefined}
          title={shortcutScope ? `${label} (?)` : label}
          className="min-h-[44px] min-w-[44px] rounded-full"
        >
          <CircleHelp aria-hidden="true" className="h-[20px] w-[20px]" />
        </Button>
      }
    >
      <div className="mb-3 flex items-center gap-1">
        <div className="relative min-w-0 grow">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={search}
            type="search"
            data-testid="board-help-search"
            aria-label={searchLabel}
            placeholder={searchLabel}
            value={query}
            onChange={event => setQuery(event.target.value)}
            className="pl-9 [&::-webkit-search-cancel-button]:appearance-none"
          />
        </div>
        {query && (
          <Button type="button" size="icon" variant="ghost" aria-label={clearLabel} title={clearLabel} onClick={() => {
            setQuery("");
            search.current?.focus();
          }}>
            <X aria-hidden="true" className="h-4 w-4" />
          </Button>
        )}
      </div>
      {groups.map(group => (
        <section key={group.label} className="mb-3 border-b border-border-subtle pb-3">
          <h3 className="mb-2 text-13 font-medium">{group.label}</h3>
          <dl className="space-y-2 text-13">
            {group.commands.map(command => (
              <div key={command.label} data-testid="board-help-shortcut" className="flex items-center justify-between gap-2">
                <dt>{command.label}</dt>
                <dd className="shrink-0"><kbd className="rounded border px-1.5">{command.key}</kbd></dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      {groups.length === 0 && (
        <p role="status" className="py-3 text-13 text-muted-foreground">{t("englishCleanup.boardHelpNoResults")}</p>
      )}
      <p className="mt-4 text-13 text-muted-foreground">{t("englishCleanup.boardHelpTip")}</p>
    </BoardToolPopover>
  );
}
