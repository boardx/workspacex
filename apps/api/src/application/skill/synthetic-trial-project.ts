import type { OrgId } from "../../domain/org-id";

export const SYNTHETIC_TRIAL_PROJECT = Symbol("SyntheticTrialProject");

type Actor = { orgId: OrgId; userId: string };

export interface SyntheticTrialProject {
  resolveProject(actor: Actor): Promise<string | null>;
}

/** Optional fixture composition only. Request fields do not confer synthetic context. */
export async function resolveSyntheticTrialActor(
  policy: SyntheticTrialProject | undefined,
  actor: Actor,
): Promise<(Actor & { projectId: string }) | null> {
  try {
    const projectId = await policy?.resolveProject(actor);
    return projectId ? { ...actor, projectId } : null;
  } catch {
    return null;
  }
}
