import type { workspaceMessaging as C } from "@repo/contracts";
import type { z } from "zod";
import type { Principal } from "../../domain/principal";

export const WORKSPACE_FRIENDS = Symbol("WorkspaceFriends");

export type Colleague = z.infer<typeof C.Colleague>;
export type Relation = z.infer<typeof C.FriendRelation>;
export type ListColleaguesIn = z.infer<typeof C.operations.listColleagues.in>;
export type ListFriendsIn = z.infer<typeof C.operations.listFriends.in>;
export type ResolveFriendIn = z.infer<typeof C.operations.resolveFriendRequest.in>;

type FriendOperation = "listColleagues" | "listFriends" | "requestFriend" | "resolveFriendRequest";
export type FriendErrorCode = Exclude<(typeof C.operations)[FriendOperation]["err"][number], "UNAUTHENTICATED">;

export class WorkspaceFriendsError extends Error {
  constructor(readonly reasonCode: FriendErrorCode) { super(reasonCode); }
}

export interface WorkspaceFriends {
  colleagues(actor: Principal, query: ListColleaguesIn): Promise<z.infer<typeof C.operations.listColleagues.out>>;
  list(actor: Principal, query: ListFriendsIn): Promise<z.infer<typeof C.operations.listFriends.out>>;
  request(actor: Principal, peerUserId: string): Promise<Relation>;
  resolve(actor: Principal, input: ResolveFriendIn): Promise<Relation>;
}

export function decideFriendRequest(relation: Relation, input: ResolveFriendIn): Relation["state"] {
  if (relation.version !== input.expectedVersion) throw new WorkspaceFriendsError("VERSION_CHANGED");
  const initiator = relation.direction === "outgoing";
  if (relation.state !== "pending" || initiator !== (input.decision === "withdraw")) {
    throw new WorkspaceFriendsError("INVALID_TRANSITION");
  }
  const states = { accept: "accepted", decline: "declined", withdraw: "withdrawn" } as const;
  return states[input.decision];
}
