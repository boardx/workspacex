import { Body, Controller, Delete, Get, HttpException, Inject, Param, Patch, Post } from "@nestjs/common";
import { workspaceMessagingAi as AI } from "@repo/contracts";
import {
  WORKSPACE_MESSAGING_AI,
  type WorkspaceMessagingAiService,
} from "../../application/workspace-messaging/ai-assistant";
import { WorkspaceMessagingError, type WorkspaceMessagingErrorCode } from "../../application/workspace-messaging/messaging";
import type { Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";

const ops = AI.aiOperations;

const statusByError: Record<WorkspaceMessagingErrorCode, number> = {
  NO_ORGANIZATION_ACCESS: 403,
  COLLEAGUE_NOT_FOUND: 404,
  SELF_TARGET: 400,
  ROOM_NOT_FOUND: 404,
  MEETING_ALREADY_JOINED: 409,
  MESSAGE_NOT_FOUND: 404,
  MESSAGE_ID_CONFLICT: 409,
  SEQUENCE_OUT_OF_RANGE: 400,
  CHANNEL_NAME_CONFLICT: 409,
  FORBIDDEN: 403,
};

@Controller()
export class WorkspaceMessagingAiController {
  constructor(@Inject(WORKSPACE_MESSAGING_AI) private readonly ai: WorkspaceMessagingAiService) {}

  @Post(ops.summarizeRoom.path)
  summarizeRoom(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = ops.summarizeRoom.in.parse({ ...body, roomId });
    return this.respond(() => this.ai.summarizeRoom(principal, parsed));
  }

  @Post(ops.extractActions.path)
  extractActions(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = ops.extractActions.in.parse({ ...body, roomId });
    return this.respond(() => this.ai.extractActions(principal, parsed));
  }

  @Post(ops.suggestReplies.path)
  suggestReplies(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = ops.suggestReplies.in.parse({ ...body, roomId });
    return this.respond(() => this.ai.suggestReplies(principal, parsed));
  }

  @Post(ops.rewriteDraft.path)
  rewriteDraft(@Body() body: Record<string, unknown>) {
    const parsed = ops.rewriteDraft.in.parse(body ?? {});
    return this.respond(() => this.ai.rewriteDraft(parsed));
  }

  @Post(ops.translateText.path)
  translateText(@Body() body: Record<string, unknown>) {
    const parsed = ops.translateText.in.parse(body ?? {});
    return this.respond(() => this.ai.translateText(parsed));
  }

  @Post(ops.askRoomAgent.path)
  askRoomAgent(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = ops.askRoomAgent.in.parse({ ...body, roomId });
    return this.respond(() => this.ai.askRoomAgent(principal, parsed));
  }

  @Get(ops.listActionItems.path)
  listActionItems(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string) {
    const parsed = ops.listActionItems.in.parse({ roomId });
    return this.respond(() => this.ai.listActionItems(principal, parsed.roomId));
  }

  @Post(ops.createActionItem.path)
  createActionItem(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = ops.createActionItem.in.parse({ ...body, roomId });
    return this.respond(() => this.ai.createActionItem(principal, parsed));
  }

  @Patch(ops.updateActionItem.path)
  updateActionItem(
    @CurrentPrincipal() principal: Principal,
    @Param("roomId") roomId: string,
    @Param("actionId") actionId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = ops.updateActionItem.in.parse({ ...body, roomId, actionId });
    return this.respond(() => this.ai.updateActionItem(principal, parsed));
  }

  @Get(ops.listScheduledMessages.path)
  listScheduledMessages(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string) {
    const parsed = ops.listScheduledMessages.in.parse({ roomId });
    return this.respond(() => this.ai.listScheduledMessages(principal, parsed.roomId));
  }

  @Post(ops.scheduleMessage.path)
  scheduleMessage(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = ops.scheduleMessage.in.parse({ ...body, roomId });
    return this.respond(() => this.ai.scheduleMessage(principal, parsed));
  }

  @Delete(ops.cancelScheduledMessage.path)
  cancelScheduledMessage(
    @CurrentPrincipal() principal: Principal,
    @Param("roomId") roomId: string,
    @Param("scheduledId") scheduledId: string,
  ) {
    const parsed = ops.cancelScheduledMessage.in.parse({ roomId, scheduledId });
    return this.respond(() => this.ai.cancelScheduledMessage(principal, parsed.roomId, parsed.scheduledId));
  }

  @Get(ops.listPolls.path)
  listPolls(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string) {
    const parsed = ops.listPolls.in.parse({ roomId });
    return this.respond(() => this.ai.listPolls(principal, parsed.roomId));
  }

  @Post(ops.createPoll.path)
  createPoll(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = ops.createPoll.in.parse({ ...body, roomId });
    return this.respond(() => this.ai.createPoll(principal, parsed));
  }

  @Post(ops.votePoll.path)
  votePoll(
    @CurrentPrincipal() principal: Principal,
    @Param("roomId") roomId: string,
    @Param("pollId") pollId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = ops.votePoll.in.parse({ ...body, roomId, pollId });
    return this.respond(() => this.ai.votePoll(principal, parsed));
  }

  private async respond<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof WorkspaceMessagingError) {
        throw new HttpException({ reasonCode: error.reasonCode }, statusByError[error.reasonCode]);
      }
      throw error;
    }
  }
}
