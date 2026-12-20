import type { interview } from "@repo/contracts";
import type { z } from "zod";
import type { OrgRole } from "../../domain/identity/roles";
import type { Principal } from "../../domain/principal";
import type { DecisionIdFactory } from "../identity/ports";
import { discloseDecided, isDisclosed, type Guarded } from "../security/permission-filter";
import { NoInterviewAccessError } from "./errors";

export const DIGITAL_INTERVIEW_STUDIO = Symbol("DigitalInterviewStudioStore");
export type StudioSave = z.infer<typeof interview.SaveDigitalInterviewStudio>;
export type StudioView = z.infer<typeof interview.DigitalInterviewStudio>;
export type StudioCard = z.infer<typeof interview.DigitalInterviewStudioCard>;

export interface OwnedStudio<T> {
  readonly orgId: string;
  readonly createdBy: string;
  readonly orgRole: OrgRole | null;
  readonly teamId: string | null;
  readonly item: Guarded<T>;
}

export interface DigitalInterviewStudioStore {
  list(actor: Principal): Promise<OwnedStudio<StudioCard>[]>;
  get(actor: Principal, interviewId: string): Promise<OwnedStudio<StudioView> | null>;
  save(actor: Principal, interviewId: string, input: StudioSave): Promise<OwnedStudio<StudioView> | null>;
}

// Membership and ownership come from the same snapshot as the document.
// Being a project member or interview collaborator alone grants no access.
export function discloseStudio<T>(
  actor: Principal,
  decisions: DecisionIdFactory,
  row: OwnedStudio<T> | null,
  interviewId?: string,
): T {
  if (!row || (interviewId !== undefined && row.item.ref.id !== interviewId)) {
    throw new NoInterviewAccessError(interviewId ?? "");
  }
  const member = row.orgId === actor.orgId && row.orgRole !== null;
  const allowed = member && row.createdBy === actor.userId;
  const result = discloseDecided(row.item, {
    allowed,
    orgLayer: { role: row.orgRole, teamId: row.teamId, passed: member },
    projectLayer: null,
    scopeLayer: { scope: "org-wide", passed: allowed },
    reasonCode: allowed ? null : "ORG_SCOPE_DENIED",
    decisionId: decisions.next(),
  });
  if (!isDisclosed(result)) throw new NoInterviewAccessError(row.item.ref.id);
  return result.payload;
}
