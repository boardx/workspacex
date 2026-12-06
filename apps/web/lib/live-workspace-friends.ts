import { workspaceMessaging as C } from "@repo/contracts";
import type { z } from "zod";
import { apiRequest } from "./api-client";

const { listColleagues, listFriends, requestFriend, resolveFriendRequest } = C.operations;
export type WorkspaceColleague = z.infer<typeof C.Colleague>;
export type WorkspaceFriend = z.infer<typeof C.FriendRelation>;
export type WorkspaceFriendDecision = z.infer<typeof resolveFriendRequest.in>["decision"];

export async function readWorkspaceColleagues(sessionToken: string, query: string, cursor: string | undefined, signal: AbortSignal) {
  const response = await apiRequest<unknown>(listColleagues.path, { sessionToken, query: { query, cursor }, signal });
  return listColleagues.out.parse(response);
}

export async function readWorkspaceFriends(sessionToken: string, signal: AbortSignal): Promise<WorkspaceFriend[]> {
  const items: WorkspaceFriend[] = [];
  const visited = new Set<string>();
  let cursor: string | undefined;
  do {
    const response = await apiRequest<unknown>(listFriends.path, { sessionToken, query: { cursor, limit: "100" }, signal });
    const page = listFriends.out.parse(response);
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
    if (cursor && visited.has(cursor)) throw new Error("Workspace friend cursor repeated");
    if (cursor) visited.add(cursor);
  } while (cursor);
  return items;
}

export async function requestWorkspaceFriend(sessionToken: string, peerUserId: string) {
  const response = await apiRequest<unknown>(requestFriend.path, {
    method: requestFriend.method, sessionToken, body: requestFriend.in.parse({ peerUserId }),
  });
  return requestFriend.out.parse(response);
}

export async function decideWorkspaceFriend(sessionToken: string, friend: WorkspaceFriend, decision: WorkspaceFriendDecision) {
  const { relationId, ...body } = resolveFriendRequest.in.parse({ relationId: friend.relationId, decision, expectedVersion: friend.version });
  const path = resolveFriendRequest.path.replace(":relationId", encodeURIComponent(relationId));
  const response = await apiRequest<unknown>(path, { method: resolveFriendRequest.method, sessionToken, body });
  return resolveFriendRequest.out.parse(response);
}
