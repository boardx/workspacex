"use client";
import { useI18n } from "@/lib/i18n/provider";
import { tagInputLimits, personalRealtimeTranscription } from "@repo/contracts";
import { StudioMetadataDialog, type HistoryMetadata } from "@/components/studio/studio-history-management";
export function EditTranscriptionDialog(props: {
  open: boolean;
  initialName: string;
  initialTags: readonly string[];
  knownTags?: ReadonlyMap<string, number>;
  onCloseAutoFocus?: (event: Event) => void;
  onOpenChange: (open: boolean) => void;
  onSave: (draft: HistoryMetadata) => void | Promise<void>;
}) {
  const { t } = useI18n();
  const { name, tags } = personalRealtimeTranscription.operations.updatePersonalTranscriptionMetadata.in.shape;
  return <StudioMetadataDialog nameField={name.maxLength ? { limit: name.maxLength, requiredMessage: t("rec.create.emptyName") } : undefined}
    tagLimits={tagInputLimits(tags)} {...props} business={t("rec.business")} prefix="rec" />;
}
