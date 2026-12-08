import { Body, Controller, Get, HttpException, Inject, Param, Post, Query } from "@nestjs/common";
import { workspaceMessaging as C } from "@repo/contracts";
import type { z } from "zod";
import {
  WORKSPACE_FRIENDS, WorkspaceFriendsError, type FriendErrorCode, type ListColleaguesIn,
  type ListFriendsIn, type ResolveFriendIn, type WorkspaceFriends,
} from "../../application/workspace-messaging/friends";
import type { Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";
import { ZodBodyPipe } from "../pipes/zod-body.pipe";

const { listColleagues, listFriends, requestFriend, resolveFriendRequest } = C.operations;
const resolveBody = resolveFriendRequest.in.omit({ relationId: true });
const resolveInput = new ZodBodyPipe(resolveFriendRequest.in);
const status: Record<FriendErrorCode, number> = {
  NO_ORGANIZATION_ACCESS: 403,
  COLLEAGUE_NOT_FOUND: 404,
  RELATION_NOT_FOUND: 404,
  SELF_TARGET: 400,
  VERSION_CHANGED: 409,
  INVALID_TRANSITION: 409,
};

@Controller()
export class WorkspaceFriendsController {
  constructor(@Inject(WORKSPACE_FRIENDS) private readonly friends: WorkspaceFriends) {}

  @Get(listColleagues.path)
  colleagues(@CurrentPrincipal() principal: Principal, @Query(new ZodBodyPipe(listColleagues.in)) query: ListColleaguesIn) {
    return this.respond(() => this.friends.colleagues(principal, query));
  }

  @Get(listFriends.path)
  list(@CurrentPrincipal() principal: Principal, @Query(new ZodBodyPipe(listFriends.in)) query: ListFriendsIn) {
    return this.respond(() => this.friends.list(principal, query));
  }

  @Post(requestFriend.path)
  request(@CurrentPrincipal() principal: Principal, @Body(new ZodBodyPipe(requestFriend.in)) input: z.infer<typeof requestFriend.in>) {
    return this.respond(() => this.friends.request(principal, input.peerUserId));
  }

  @Post(resolveFriendRequest.path)
  resolve(
    @CurrentPrincipal() principal: Principal,
    @Param("relationId") relationId: string,
    @Body(new ZodBodyPipe(resolveBody)) body: z.infer<typeof resolveBody>,
  ) {
    const input = resolveInput.transform({ relationId, ...body }) as ResolveFriendIn;
    return this.respond(() => this.friends.resolve(principal, input));
  }

  private async respond<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof WorkspaceFriendsError) {
        throw new HttpException({ reasonCode: error.reasonCode }, status[error.reasonCode]);
      }
      throw error;
    }
  }
}
