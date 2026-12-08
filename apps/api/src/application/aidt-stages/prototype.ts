import { isAidtConfirmedHmwSource, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { AIDT_PROTOTYPE_TEXT_FIELDS, aidtPrototypeTextStorageKey } from "@repo/contracts/aidt-prototype-text";
import { studioSketchConfirmation, isAidtPrototypeHandoffConfirmed, readAidtPrototypeEntityDraft, readAidtPrototypeIdeaRounds, readAidtPrototypeInputSelection } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { readAidtPrototypeReference } from "@repo/contracts/aidt-workshop/aidt-prototype-reference";
import { readAidtPrototypeTextConfirmation } from "@repo/contracts/aidt-workshop/aidt-prototype-text-state";
import type { AidtUiStageDraft } from "@repo/contracts/aidt-workshop/types";
import { AidtStageError } from "../../domain/aidt-stages/errors";
import type { AidtPrototypeVersionFacts } from "./ports";

const entityPrefix = "prototypeEntity:";
const handoffField = "aidtPrototypeConfirmedHandoff";
const metadataFields = new Set(["prototypeCardTitle", "prototypeArchived"]);

export function changedPrototypeEntities(next: AidtUiStageDraft, previous?: AidtUiStageDraft) {
  const keys = new Set([...Object.keys(next.fields), ...Object.keys(previous?.fields ?? {})]);
  const changes = [];
  const handoff = next.fields.prototypeHandoffEntity;
  for (const key of keys) {
    if (!key.startsWith(entityPrefix)) continue;
    const id = key.slice(entityPrefix.length);
    const newlySelected = Boolean(handoff === id && handoff !== previous?.fields.prototypeHandoffEntity);
    const changed = newlySelected || next.fields[key] !== previous?.fields[key]
      || AIDT_PROTOTYPE_TEXT_FIELDS.some(field => {
        const textKey = aidtPrototypeTextStorageKey(id, field);
        return next.fields[textKey] !== previous?.fields[textKey];
      });
    if (!changed) continue;
    const draft = readAidtPrototypeEntityDraft(next, id);
    if (!draft) throw new AidtStageError("AIDT_STAGE_INVALID");
    const prior = previous && readAidtPrototypeEntityDraft(previous, id);
    const fields = new Set([...Object.keys(draft.fields), ...Object.keys(prior?.fields ?? {})]);
    const substantive = [...fields].some(field => !metadataFields.has(field) && draft.fields[field] !== prior?.fields[field]);
    const confirms = newlySelected || Boolean(draft.fields[handoffField] && (draft.fields[handoffField] !== prior?.fields[handoffField]
      || (!prior || !isAidtPrototypeHandoffConfirmed(prior)) && isAidtPrototypeHandoffConfirmed(draft)));
    if (draft.fields.prototypeArchived === "true" && !substantive && !newlySelected) continue;
    if (draft.fields.prototypeArchived === "true") throw new AidtStageError("AIDT_STAGE_INVALID");
    if (!substantive && !confirms && draft.fields.prototypeArchived === prior?.fields.prototypeArchived) continue;
    changes.push({ id, draft, confirms, selectsVersion: Boolean(draft.fields.prototypeReference && draft.fields.prototypeReference !== prior?.fields.prototypeReference) });
  }
  if (handoff && handoff !== previous?.fields.prototypeHandoffEntity && !changes.some(change => change.id === handoff)) {
    throw new AidtStageError("AIDT_STAGE_INVALID");
  }
  return changes;
}

export function requireCurrentPrototypeSource(
  draft: AidtUiStageDraft,
  stage4: SharedStageValue | undefined,
  definitionAt: (revision: number) => Promise<SharedStageValue | null>,
) {
  const selection = readAidtPrototypeInputSelection(draft);
  if (!stage4 || !selection?.brainstormId || selection.revision !== stage4.revision) throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
  const round = readAidtPrototypeIdeaRounds(stage4).find(value => value.stableId === selection.brainstormId);
  if (!round || !selection.ideaIds.every(ideaId => round.ideas.some(idea => idea.id === ideaId))) throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
  return definitionAt(round.source.revision).then(definition => {
    if (definition?.projectId !== stage4.projectId || !isAidtConfirmedHmwSource(definition, round.source)) throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
  });
}

export async function requirePrototypeVersion(
  draft: AidtUiStageDraft, projectId: string, id: string, confirms: boolean,
  versionAt: (versionId: string) => Promise<AidtPrototypeVersionFacts | null>,
) {
  const reference = readAidtPrototypeReference(draft);
  if (!reference || reference.designId !== id) throw new AidtStageError("AIDT_STAGE_INVALID");
  if (confirms) {
    const text = readAidtPrototypeTextConfirmation(draft);
    if (!isAidtPrototypeHandoffConfirmed(draft) || (!studioSketchConfirmation(draft) && (text?.projectId !== projectId || text.designId !== id))) throw new AidtStageError("AIDT_STAGE_INVALID");
  }
  const version = await versionAt(reference.versionId);
  if (!version || !version.generatedFrameCount || version.seq !== reference.seq || version.source !== reference.source
    || version.summary !== reference.summary || version.createdAt !== reference.createdAt
    || version.frameCount !== reference.frameCount || version.generatedFrameCount !== reference.generatedFrameCount) {
    throw new AidtStageError("AIDT_STAGE_INVALID");
  }
}
