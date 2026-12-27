import type { AidtGroupDetails, AidtGroupSummary, AidtGroupWorkshop } from "@repo/contracts/aidt-groups";
import type { Principal } from "../../domain/principal";
import type { IdentityRepository } from "../identity/ports";
import type { Guarded } from "../security/permission-filter";

export type GroupActor = Principal & { projectId: string };
export type GroupRow = Omit<AidtGroupSummary, "canOpen"> & { creatorId: string | null };
export type GroupDetail = { workshop: AidtGroupWorkshop | null; projectName: string; memberNames: string[] };

export interface GroupTransaction {
  identity: IdentityRepository;
  project: { writable: boolean; aidtAdmin?: boolean } | null;
  canDelegateAssignments(changedIds: string[], allowSelf: boolean): Promise<boolean>;
  summaries(groupId?: string): Promise<Guarded<GroupRow[]>>;
  detail(groupId: string): Promise<Guarded<GroupDetail>>;
  assignment(userId: string): Promise<string | null>;
  validateMembers(groupId: string, ids: string[]): Promise<"ok" | "invalid" | "conflict">;
  create(groupId: string, name: string, details: AidtGroupDetails): Promise<void>;
  setCreator(groupId: string, userId: string): Promise<void>;
  setMembers(groupId: string, ids: string[], change: "create" | "members" | { name: string; details: AidtGroupDetails }): Promise<void>;
  save(groupId: string, revision: number, workshop: AidtGroupWorkshop): Promise<boolean>;
}

export interface AidtGroupRepository {
  inProject<T>(actor: GroupActor, write: boolean, run: (tx: GroupTransaction) => Promise<T>): Promise<T>;
}
