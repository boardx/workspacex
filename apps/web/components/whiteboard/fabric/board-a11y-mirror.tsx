"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import type { BoardFabricObject } from "./board-fabric-object";

export interface BoardA11yMirrorProps {
  objects: readonly BoardFabricObject[];
  selectedObjectIds: readonly string[];
  onSelect: (objectId: string) => void;
  readOnly: boolean;
}

const KIND_LABEL_KEY: Record<BoardFabricObject["kind"], `wb.a11y.kind.${BoardFabricObject["kind"]}`> = {
  sticky: "wb.a11y.kind.sticky",
  text: "wb.a11y.kind.text",
  rectangle: "wb.a11y.kind.rectangle",
  ellipse: "wb.a11y.kind.ellipse",
  shape: "wb.a11y.kind.shape",
  drawing: "wb.a11y.kind.drawing",
  image: "wb.a11y.kind.image",
  card: "wb.a11y.kind.card",
  panel: "wb.a11y.kind.panel",
  group: "wb.a11y.kind.group",
  connector: "wb.a11y.kind.connector",
  placeholder: "wb.a11y.kind.placeholder",
};

type TranslateFn = ReturnType<typeof useI18n>["t"];

function describeObject(object: BoardFabricObject, t: TranslateFn): string {
  const kindLabel = t(KIND_LABEL_KEY[object.kind]);
  if (object.kind !== "image" || object.boardContent?.type !== "image") return t("wb.a11y.objectType", { kind: kindLabel });
  const imageState = object.boardContent.status === "failed"
    ? t("wb.a11y.imageFailed")
    : object.boardContent.status === "ready" && !object.imageAssetUrl
      ? t("wb.a11y.imageReverify")
      : object.boardContent.status === "ready"
        ? t("wb.a11y.imageVerified")
        : t("wb.a11y.imageUploading");
  return t("wb.a11y.objectTypeWithState", { kind: kindLabel, state: imageState });
}

export const BoardA11yMirror = React.memo(function BoardA11yMirror({ objects, selectedObjectIds, onSelect, readOnly }: BoardA11yMirrorProps) {
  const { t } = useI18n();
  const selected = new Set(selectedObjectIds);
  const byId = new Map(objects.map((object) => [object.id, object]));
  const orderedObjects = [...objects].sort((left, right) => left.orderKey.localeCompare(right.orderKey));
  return (
    <section className="sr-only focus-within:not-sr-only focus-within:absolute focus-within:bottom-4 focus-within:right-4 focus-within:z-30 focus-within:max-h-28 focus-within:w-[min(11rem,calc(100vw-2rem))] focus-within:overflow-y-auto focus-within:rounded-xl focus-within:border focus-within:border-border/80 focus-within:bg-card focus-within:p-2 focus-within:shadow-lg" data-testid="board-a11y-mirror" aria-label={t("wb.a11y.outlineAria")}>
      <h2 className="text-12 font-semibold">{t("wb.a11y.objectsTitle")}</h2>
      <p className="sr-only">{readOnly ? t("wb.a11y.readOnlyHint") : t("wb.a11y.interactiveHint")}</p>
      <ul className="mt-1 space-y-0.5" aria-label={t("wb.a11y.objectsTitle")}>
        {orderedObjects.map((object) => {
          const fallbackKind = t(KIND_LABEL_KEY[object.kind]);
          return (
          <li             data-world-x={object.geometry.x}
            data-world-y={object.geometry.y}
            data-world-width={object.geometry.width}
            data-world-height={object.geometry.height}
            data-world-rotation={object.geometry.rotation}
            key={object.id} data-object-id={object.id} data-object-kind={object.kind} data-object-text={object.content.text} data-file-thumbnail={object.fileThumbnail ? "ready" : undefined} data-geometry={JSON.stringify(object.geometry)} data-parent-id={object.parentId ?? ""} data-z-index={object.zIndex ?? 0}
            data-x={object.geometry.x} data-y={object.geometry.y} data-width={object.geometry.width} data-height={object.geometry.height} data-rotation={object.geometry.rotation}
            data-clip-parent-id={object.parentId && byId.get(object.parentId)?.panel?.clipContent ? object.parentId : undefined}
            data-connector-from={object.connector?.from ?? ""} data-connector-to={object.connector?.to ?? ""}
            data-connector-start={object.connector ? JSON.stringify(object.connector.start) : undefined} data-connector-end={object.connector ? JSON.stringify(object.connector.end) : undefined}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 w-full justify-start truncate px-2 text-12 transition-colors"
              aria-label={t("wb.a11y.graphicLabel", { label: object.content.text || fallbackKind })}
              aria-description={describeObject(object, t)}
              aria-pressed={selected.has(object.id)}
              disabled={object.kind === "placeholder"}
              data-testid={`board-a11y-object-${object.id}`}
              onClick={() => onSelect(object.id)}
            >
              {object.content.text || fallbackKind}
            </Button>
          </li>
          );
        })}
      </ul>
      <p className="sr-only" aria-live="polite" data-testid="board-a11y-selection-announcement">
        {selectedObjectIds.length === 0 ? t("wb.a11y.noneSelected") : t("wb.a11y.selectedCount", { count: selectedObjectIds.length })}
      </p>
    </section>
  );
});
