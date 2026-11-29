"use client";

import { AlignHorizontalSpaceAround, AlignStartVertical, Group, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";

interface BoardMultiSelectionQuickActionsProps {
  itemCount: number;
  layoutDisabled: boolean;
  groupDisabled: boolean;
  onAlignLeft: () => void;
  onDistribute: () => void;
  onEqualSize: () => void;
  onGroup: () => void;
}

export function BoardMultiSelectionQuickActions({
  itemCount, layoutDisabled, groupDisabled, onAlignLeft, onDistribute, onEqualSize, onGroup,
}: BoardMultiSelectionQuickActionsProps) {
  const { t } = useI18n();
  const alignLabel = t("englishCleanup.boardMenuAlignLeft");
  const distributeLabel = t("englishCleanup.boardMenuDistributeHorizontal");
  const equalSizeLabel = t("englishCleanup.boardMenuEqualSize");
  const groupLabel = t("englishCleanup.boardMenuGroupObjects");

  return <div role="group" aria-label={t("englishCleanup.boardMenuSelectionQuickActions")} className="flex shrink-0 items-center gap-1 border-r border-border pr-1">
    <Button type="button" variant="ghost" size="icon" className="h-11 w-11"
      data-testid="board-layout-quick-align-left" aria-label={alignLabel} title={alignLabel}
      disabled={layoutDisabled} onClick={onAlignLeft}>
      <AlignStartVertical className="h-5 w-5" aria-hidden />
    </Button>
    {itemCount >= 3 && <Button type="button" variant="ghost" size="icon" className="h-11 w-11"
      data-testid="board-layout-quick-distribute-horizontal" aria-label={distributeLabel} title={distributeLabel}
      disabled={layoutDisabled} onClick={onDistribute}>
      <AlignHorizontalSpaceAround className="h-5 w-5" aria-hidden />
    </Button>}
    <Button type="button" variant="ghost" size="icon" className="h-11 w-11"
      data-testid="board-layout-quick-equal-size" aria-label={equalSizeLabel} title={equalSizeLabel}
      disabled={layoutDisabled} onClick={onEqualSize}>
      <Square className="h-5 w-5" aria-hidden />
    </Button>
    <Button type="button" variant="ghost" size="icon" className="h-11 w-11"
      data-testid="board-layout-quick-group" aria-label={groupLabel} title={groupLabel}
      disabled={groupDisabled} onClick={onGroup}>
      <Group className="h-5 w-5" aria-hidden />
    </Button>
  </div>;
}
