import type { NonWorkshopMemberEntry } from "@/lib/live-project-collaborators";

// The collaborators endpoint falls back to userId when credentials have no display name.
export function groupMemberName(member: NonWorkshopMemberEntry | undefined, en: boolean) {
  const name = member?.displayName.trim();
  return name && name !== member?.userId ? name : (en ? "Unnamed member" : "未命名成员");
}
