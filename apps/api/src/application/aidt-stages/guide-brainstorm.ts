import { randomUUID } from "node:crypto";
import { AIDT_SCAMPER_DIMENSIONS, aidtBrainstormRoundCompletionKey, readAidtBrainstorm, type AidtScamperDimension } from "@repo/contracts/aidt-brainstorm";
import { applyAidtGuidedBrainstormAction, readAidtBrainstormSelectionForSession, type AidtGuidedBrainstormAction } from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { invalidateAidtIdeaChatConfirmation } from "@repo/contracts/aidt-workshop/aidt-idea-chat";
import { invalidateAidtIdeaSheets, readAidtIdeaDirectory } from "@repo/contracts/aidt-workshop/aidt-idea-handoff";
import type { AidtUiStageDraft } from "@repo/contracts/aidt-workshop/types";
import { AidtStageError } from "../../domain/aidt-stages/errors";

export function applyGuideBrainstorm(draft: AidtUiStageDraft, id: string, field: string, value: string) {
  const session = readAidtBrainstorm(draft.fields, id);
  const guided = session?.guided;
  const active = new Set(readAidtIdeaDirectory(draft).filter(item => !item.archived).map(item => item.id));
  if (!session && !active.has(id)) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
  let next = draft;
  if (session && guided) {
    const idea = draft.ideas.find(i => session.candidates.includes(i.id) && active.has(i.id)
      && (i.title === value || i.description === value || i.id === value));
    let action: AidtGuidedBrainstormAction | undefined;
    if (field === "sketchIdea" || field === "scamperIdea") {
      const variant = field === "scamperIdea";
      if (idea && guided.variants.some(v => v.ideaId === idea.id) !== variant) throw new AidtStageError("AIDT_STAGE_INVALID");
      if (!idea) {
        // A student's own first line names their idea; the submitted account stays intact.
        const title = value.split(/[。！？\n]/u)[0]!.trim().slice(0, 120);
        action = { kind: variant ? "record-variant" : "record-sketch", idea: { id: randomUUID(), title, description: value } };
      }
    } else if (field === "seedIdea") {
      if (!idea) throw new AidtStageError("AIDT_STAGE_INVALID");
      if (guided.seedIdeaId !== idea.id) action = { kind: "choose-seed", ideaId: idea.id };
    } else if (field === "dimension") {
      const dimension = (Object.keys(AIDT_SCAMPER_DIMENSIONS) as AidtScamperDimension[]).find(key =>
        value.toUpperCase() === key || AIDT_SCAMPER_DIMENSIONS[key].label === value);
      if (!dimension) throw new AidtStageError("AIDT_STAGE_INVALID");
      if (guided.dimension !== dimension) action = { kind: "choose-dimension", dimension };
    } else if (field === "selectedIdea") {
      const selected = readAidtBrainstormSelectionForSession(draft, id);
      if (!idea || !selected?.selectedIds.includes(idea.id)) throw new AidtStageError("AIDT_STAGE_INVALID");
    }
    if (action) {
      next = applyAidtGuidedBrainstormAction(draft, id, action);
      if (next === draft) throw new AidtStageError("AIDT_STAGE_INVALID");
    }
  } else if (!session && field === "usage") {
    next = { ...draft, ideas: draft.ideas.map(idea => idea.id === id ? { ...idea, description: value } : idea) };
  }
  if (!session) next = invalidateAidtIdeaChatConfirmation(next, id);
  const fields = { ...next.fields };
  delete fields[aidtBrainstormRoundCompletionKey(id)];
  // A different session may still be the current handoff. Keep that selection untouched.
  const selected = readAidtBrainstormSelectionForSession(next, id);
  if (session && (!selected || !selected.selectedIds.includes(next.selectedIdeaId)) && !session.candidates.includes(next.selectedIdeaId)) {
    return { ...next, fields };
  }
  return invalidateAidtIdeaSheets({ ...next, fields });
}
