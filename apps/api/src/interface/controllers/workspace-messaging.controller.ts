import { Body, Controller, Delete, Get, Header, HttpException, Inject, Param, Patch, Post, Query, Req } from "@nestjs/common";
import { isIP } from "node:net";
import type { Request } from "express";
import { workspaceMessaging as C } from "@repo/contracts";
import type { z } from "zod";
import {
  WORKSPACE_MESSAGING,
  WorkspaceMessagingError,
  type WorkspaceMessaging,
} from "../../application/workspace-messaging/messaging";
import type { Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";
import { AcceptMeetingGuest } from "../guards/principal.guard";
import { Public } from "../public.decorator";
import { ZodBodyPipe } from "../pipes/zod-body.pipe";
import { statusByError } from "./workspace-messaging-errors";

const ops = C.operations;

function validated<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  return new ZodBodyPipe(schema).transform(input) as z.infer<T>;
}

@Controller()
export class WorkspaceMessagingController {
  constructor(@Inject(WORKSPACE_MESSAGING) private readonly messaging: WorkspaceMessaging) {}

  @Get(ops.listDirectRooms.path)
  listDirectRooms(@CurrentPrincipal() principal: Principal, @Query(new ZodBodyPipe(ops.listDirectRooms.in)) query: z.infer<typeof ops.listDirectRooms.in>) {
    return this.respond(() => this.messaging.listDirectRooms(principal, query));
  }

  @Post(ops.openDirectRoom.path)
  openDirectRoom(@CurrentPrincipal() principal: Principal, @Body(new ZodBodyPipe(ops.openDirectRoom.in)) body: z.infer<typeof ops.openDirectRoom.in>) {
    return this.respond(() => this.messaging.openDirectRoom(principal, body.peerUserId));
  }

  @Get(ops.listChannels.path)
  listChannels(@CurrentPrincipal() principal: Principal, @Query(new ZodBodyPipe(ops.listChannels.in)) query: z.infer<typeof ops.listChannels.in>) {
    return this.respond(() => this.messaging.listChannels(principal, query));
  }

  @Post(ops.createChannel.path)
  createChannel(@CurrentPrincipal() principal: Principal, @Body(new ZodBodyPipe(ops.createChannel.in)) body: z.infer<typeof ops.createChannel.in>) {
    return this.respond(() => this.messaging.createChannel(principal, body));
  }

  @Patch(ops.updateChannel.path)
  updateChannel(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = ops.updateChannel.in.parse({ ...body, roomId });
    return this.respond(() => this.messaging.updateChannel(principal, parsed));
  }

  @Post(ops.joinChannel.path)
  joinChannel(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string) {
    const parsed = ops.joinChannel.in.parse({ roomId });
    return this.respond(() => this.messaging.joinChannel(principal, parsed.roomId));
  }

  @Post(ops.leaveChannel.path)
  leaveChannel(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string) {
    const parsed = ops.leaveChannel.in.parse({ roomId });
    return this.respond(() => this.messaging.leaveChannel(principal, parsed.roomId));
  }

  @Get(ops.listChannelMembers.path)
  listChannelMembers(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string) {
    const parsed = ops.listChannelMembers.in.parse({ roomId });
    return this.respond(() => this.messaging.listChannelMembers(principal, parsed.roomId));
  }

  @Post(ops.inviteChannelMember.path)
  inviteChannelMember(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = ops.inviteChannelMember.in.parse({ ...body, roomId });
    return this.respond(() => this.messaging.inviteChannelMember(principal, parsed));
  }

  @Post(ops.setRoomNotificationMode.path)
  setRoomNotificationMode(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = ops.setRoomNotificationMode.in.parse({ ...body, roomId });
    return this.respond(() => this.messaging.setRoomNotificationMode(principal, parsed));
  }

  @Get(ops.listMessages.path)
  listMessages(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Query() query: Record<string, unknown>) {
    const parsed = ops.listMessages.in.parse({ ...query, roomId });
    return this.respond(() => this.messaging.listMessages(principal, parsed));
  }

  @Post(ops.sendMessage.path)
  sendMessage(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = ops.sendMessage.in.parse({ ...body, roomId });
    return this.respond(() => this.messaging.sendMessage(principal, parsed));
  }

  @Patch(ops.editMessage.path)
  editMessage(
    @CurrentPrincipal() principal: Principal,
    @Param("roomId") roomId: string,
    @Param("messageId") messageId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = ops.editMessage.in.parse({ ...body, roomId, messageId });
    return this.respond(() => this.messaging.editMessage(principal, parsed));
  }

  @Delete(ops.deleteMessage.path)
  deleteMessage(
    @CurrentPrincipal() principal: Principal,
    @Param("roomId") roomId: string,
    @Param("messageId") messageId: string,
  ) {
    const parsed = ops.deleteMessage.in.parse({ roomId, messageId });
    return this.respond(() => this.messaging.deleteMessage(principal, parsed));
  }

  @Post(ops.toggleReaction.path)
  toggleReaction(
    @CurrentPrincipal() principal: Principal,
    @Param("roomId") roomId: string,
    @Param("messageId") messageId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = ops.toggleReaction.in.parse({ ...body, roomId, messageId });
    return this.respond(() => this.messaging.toggleReaction(principal, parsed));
  }

  @Post(ops.pinMessage.path)
  pinMessage(
    @CurrentPrincipal() principal: Principal,
    @Param("roomId") roomId: string,
    @Param("messageId") messageId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = ops.pinMessage.in.parse({ ...body, roomId, messageId });
    return this.respond(() => this.messaging.pinMessage(principal, parsed));
  }

  @Post(ops.toggleSaveMessage.path)
  toggleSaveMessage(
    @CurrentPrincipal() principal: Principal,
    @Param("roomId") roomId: string,
    @Param("messageId") messageId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = ops.toggleSaveMessage.in.parse({ ...body, roomId, messageId });
    return this.respond(() => this.messaging.toggleSaveMessage(principal, parsed));
  }

  @Get(ops.listSavedMessages.path)
  listSavedMessages(@CurrentPrincipal() principal: Principal, @Query(new ZodBodyPipe(ops.listSavedMessages.in)) query: z.infer<typeof ops.listSavedMessages.in>) {
    return this.respond(() => this.messaging.listSavedMessages(principal, query.limit));
  }

  @Get(ops.searchMessages.path)
  searchMessages(@CurrentPrincipal() principal: Principal, @Query(new ZodBodyPipe(ops.searchMessages.in)) query: z.infer<typeof ops.searchMessages.in>) {
    return this.respond(() => this.messaging.searchMessages(principal, query));
  }

  @Post(ops.markRead.path)
  markRead(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = ops.markRead.in.parse({ ...body, roomId });
    return this.respond(() => this.messaging.markRead(principal, parsed));
  }

  @Post(ops.startOrJoinHuddle.path)
  @AcceptMeetingGuest("join")
  startOrJoinHuddle(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = validated(ops.startOrJoinHuddle.in, { ...body, roomId });
    return this.respond(() => this.messaging.startOrJoinHuddle(principal, parsed));
  }

  @Patch(ops.updateHuddleParticipant.path)
  @AcceptMeetingGuest("seat")
  updateHuddleParticipant(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = validated(ops.updateHuddleParticipant.in, { ...body, roomId });
    return this.respond(() => this.messaging.updateHuddleParticipant(principal, parsed));
  }

  @Post(ops.leaveHuddle.path)
  @AcceptMeetingGuest("seat")
  leaveHuddle(@CurrentPrincipal() principal: Principal, @Param("roomId") roomId: string, @Body() body: Record<string, unknown>) {
    const parsed = validated(ops.leaveHuddle.in, { ...body, roomId });
    return this.respond(() => this.messaging.leaveHuddle(principal, parsed.roomId, parsed.expectedId, parsed.expectedJoinedAt));
  }

  @Get(ops.listActiveHuddles.path)
  listActiveHuddles(@CurrentPrincipal() principal: Principal) {
    return this.respond(() => this.messaging.listActiveHuddles(principal));
  }

  @Post(ops.startInstantMeeting.path)
  startInstantMeeting(@CurrentPrincipal() principal: Principal, @Body(new ZodBodyPipe(ops.startInstantMeeting.in)) body: z.infer<typeof ops.startInstantMeeting.in>) {
    return this.respond(() => this.messaging.startInstantMeeting(principal, body));
  }

  @Post(ops.createMeetingGuest.path)
  @Public()
  @Header("Cache-Control", "no-store")
  createMeetingGuest(
    @Req() req: Request,
    @Body(new ZodBodyPipe(ops.createMeetingGuest.in)) body: z.infer<typeof ops.createMeetingGuest.in>,
  ) {
    // Only the configured ingress may supply its overwritten client IP.
    const peer = req.socket.remoteAddress ?? "unknown";
    const trusted = ["127.0.0.1", "::1", "::ffff:127.0.0.1", ...(process.env.TRUSTED_PROXY_IPS ?? "").split(",").map(s => s.trim())];
    const source = req.headers["x-real-ip"];
    const address = trusted.includes(peer) && typeof source === "string" && isIP(source) ? source : peer;
    return this.respond(() => this.messaging.createMeetingGuest(address, body));
  }

  @Post(ops.resolveInstantMeeting.path)
  resolveInstantMeeting(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodBodyPipe(ops.resolveInstantMeeting.in)) body: z.infer<typeof ops.resolveInstantMeeting.in>,
  ) {
    return this.respond(() => this.messaging.resolveInstantMeeting(principal, body.code));
  }

  @Get(ops.previewInstantMeeting.path)
  previewInstantMeeting(@CurrentPrincipal() principal: Principal, @Param("huddleId") huddleId: string) {
    const input = validated(ops.previewInstantMeeting.in, { huddleId });
    return this.respond(() => this.messaging.previewInstantMeeting(principal, input.huddleId));
  }

  @Patch(ops.renameMeeting.path)
  renameMeeting(@CurrentPrincipal() principal: Principal, @Param("huddleId") huddleId: string, @Body() body: Record<string, unknown>) {
    const input = validated(ops.renameMeeting.in, { ...body, huddleId });
    return this.respond(() => this.messaging.renameMeeting(principal, input));
  }

  @Get(ops.listMeetingPlans.path)
  listMeetingPlans(@CurrentPrincipal() principal: Principal) {
    return this.respond(() => this.messaging.listMeetingPlans(principal));
  }

  @Post(ops.createMeetingPlan.path)
  createMeetingPlan(@CurrentPrincipal() principal: Principal, @Body(new ZodBodyPipe(ops.createMeetingPlan.in)) body: C.MeetingPlanInput) {
    return this.respond(() => this.messaging.createMeetingPlan(principal, body));
  }

  @Patch(ops.updateMeetingPlan.path)
  updateMeetingPlan(@CurrentPrincipal() principal: Principal, @Param("planId") planId: string, @Body() body: Record<string, unknown>) {
    const input = validated(ops.updateMeetingPlan.in, { ...body, planId });
    return this.respond(() => this.messaging.updateMeetingPlan(principal, input));
  }

  @Delete(ops.cancelMeetingPlan.path)
  cancelMeetingPlan(@CurrentPrincipal() principal: Principal, @Param("planId") planId: string) {
    const input = validated(ops.cancelMeetingPlan.in, { planId });
    return this.respond(() => this.messaging.cancelMeetingPlan(principal, input.planId));
  }

  @Get(ops.listMeetings.path)
  listMeetings(@CurrentPrincipal() principal: Principal, @Query(new ZodBodyPipe(ops.listMeetings.in)) query: z.infer<typeof ops.listMeetings.in>) {
    return this.respond(() => this.messaging.listMeetings(principal, query.roomId));
  }

  @Get(ops.getMeeting.path)
  @AcceptMeetingGuest("seat")
  getMeeting(@CurrentPrincipal() principal: Principal, @Param("huddleId") huddleId: string, @Query() query: Record<string, unknown>) {
    const parsed = validated(ops.getMeeting.in, { ...query, huddleId });
    return this.respond(() => this.messaging.getMeeting(principal, parsed.huddleId, parsed.after));
  }

  @Post(ops.meetingIceServers.path)
  @AcceptMeetingGuest("seat")
  @Header("Cache-Control", "no-store")
  meetingIceServers(@CurrentPrincipal() principal: Principal, @Param("huddleId") huddleId: string, @Body() body: Record<string, unknown>) {
    const input = validated(ops.meetingIceServers.in, { ...body, huddleId });
    return this.respond(() => this.messaging.meetingIceServers(principal, input));
  }

  @Post(ops.appendMeetingSegment.path)
  appendMeetingSegment(@CurrentPrincipal() principal: Principal, @Param("huddleId") huddleId: string, @Body() body: Record<string, unknown>) {
    const input = validated(ops.appendMeetingSegment.in, { ...body, huddleId });
    return this.respond(() => this.messaging.appendMeetingSegment(principal, input));
  }

  @Post(ops.endMeeting.path)
  endMeeting(@CurrentPrincipal() principal: Principal, @Param("huddleId") huddleId: string) {
    const parsed = validated(ops.endMeeting.in, { huddleId });
    return this.respond(() => this.messaging.endMeeting(principal, parsed.huddleId));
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
