import type { project } from "@repo/contracts";
import type { z } from "zod";
import type { Principal } from "../../domain/principal";
import { authorize, type AuthorizeDeps } from "../identity/authorize";
import { discloseDecided, isDisclosed, type Guarded } from "../security/permission-filter";
import { ProjectError } from "./errors";
import { MANAGE_SETTINGS_ACTION } from "./member-authorization";

export type AidtProjectEdit = z.infer<typeof project.operations.updateAidtProject.in>;
type EditedAidtProject = z.infer<typeof project.operations.updateAidtProject.out>;
export interface AidtProjectEditor {
  update(actor: Principal, input: AidtProjectEdit): Promise<Guarded<EditedAidtProject> | "not-found" | "tag-limit">;
}
export const AIDT_PROJECT_EDITOR = Symbol("AidtProjectEditor");

export async function updateAidtProject(
  auth: AuthorizeDeps, editor: AidtProjectEditor, actor: Principal, input: AidtProjectEdit,
): Promise<EditedAidtProject> {
  const { projectId } = input;
  const decision = await authorize(auth, {
    ...actor, projectId, object: { kind: "project", id: projectId }, action: MANAGE_SETTINGS_ACTION,
  }).catch(() => { throw new ProjectError("AUTH_SERVICE_UNAVAILABLE"); });
  if (!decision.allowed) throw new ProjectError("PROJECT_ROLE_INSUFFICIENT");

  const result = await editor.update(actor, input);
  if (result === "not-found") throw new ProjectError("PROJECT_NOT_FOUND");
  if (result === "tag-limit") throw new ProjectError("PROJECT_TAG_LIMIT_EXCEEDED");
  const visible = discloseDecided(result, decision);
  if (!isDisclosed(visible)) throw new ProjectError("PROJECT_ROLE_INSUFFICIENT");
  return visible.payload;
}
