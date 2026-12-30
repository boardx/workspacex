import { listProjects } from "./live-projects";
import { isAidtProject } from "./project-aidt";

/** Only writable general projects in the actor's full membership list. Home previews are capped. */
export async function writableProjectOptions(orgId: string, userId: string) {
  return (await listProjects(orgId))
    .filter(
      (p) =>
        p.kind === "general" &&
        !isAidtProject(p) &&
        p.status === "active" &&
        p.readOnlyReason === null &&
        (!p.members || p.members.some((m) => m.userId === userId)),
    )
    .map((p) => ({ value: p.id, label: p.name }));
}
