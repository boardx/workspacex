import { NotificationPreferences, type NotificationKind } from "@repo/contracts/notifications";
import {
  BURST_COALESCE_WINDOW_MS,
  buildNotificationEmailPayload,
  evaluateNotificationStrategy,
  isDndWindowActive,
  isWithinQuietHours,
} from "../../domain/notifications/notification-strategy";
import {
  workspaceNotificationTarget,
  type NotificationCenter,
  type NotificationViewer,
  type PublishNotificationInput,
  type SupersedeNotificationsInput,
} from "./notification-center";
import type { TransactionalMailTransport } from "./transactional-mail-ports";
import type { WorkspacePresenceRegistry } from "../workspace-messaging/presence-registry";

export const NOTIFICATION_PREFERENCES = Symbol("NotificationPreferences");

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = NotificationPreferences.parse({});

export interface NotificationPreferencesStore {
  get(viewer: NotificationViewer): Promise<NotificationPreferences>;
  update(viewer: NotificationViewer, input: NotificationPreferences): Promise<NotificationPreferences>;
}

export interface NotificationEmailEscalationDeps {
  readonly mail: TransactionalMailTransport;
  readonly recipients: { emailForUserId(userId: string): Promise<string | null> };
  readonly appPublicUrl?: () => string;
  readonly now?: () => Date;
  readonly log?: (message: string, detail: Record<string, unknown>) => void;
}

export function isNotificationSuppressed(
  prefs: NotificationPreferences,
  kind: NotificationKind,
  now = new Date(),
  options?: { actionable?: boolean; title?: string; localHour?: number },
): boolean {
  const decision = evaluateNotificationStrategy(
    {
      kind,
      title: options?.title ?? "",
      body: "",
      actionable: options?.actionable,
    },
    {
      prefs,
      isConnected: true,
      presence: "online",
      now,
      ...(options?.localHour !== undefined ? { localHour: options.localHour } : {}),
    },
  );
  return !decision.deliverRealtimePush;
}

export { isDndWindowActive, isWithinQuietHours };

/**
 * Decorator around `NotificationCenter` that applies the Slack/Zoom Notification Strategy
 * (priority tiers, DND & scheduled quiet hours with P0 urgent breakthrough, active-room focus
 * suppression, 30s burst coalescing, and presence-aware email escalation via Aliyun DirectMail /
 * configured transactional mail provider) without altering `PgNotificationCenter`'s strict
 * 5-method / 5-query SQL boundary.
 */
export class RealtimeNotificationCenter implements NotificationCenter {
  private readonly recentBursts = new Map<string, number[]>();
  private readonly lastEmailSentAt = new Map<string, number>();

  constructor(
    private readonly inner: NotificationCenter,
    private readonly presence: WorkspacePresenceRegistry,
    private readonly preferences?: NotificationPreferencesStore,
    private readonly emailEscalation?: NotificationEmailEscalationDeps,
  ) {}

  private countAndRecordBurst(bucketKey: string, nowMs: number): number {
    const cutoff = nowMs - BURST_COALESCE_WINDOW_MS;
    const prev = (this.recentBursts.get(bucketKey) ?? []).filter((ts) => ts >= cutoff && ts <= nowMs);
    const count = prev.length;
    prev.push(nowMs);
    this.recentBursts.set(bucketKey, prev);
    if (this.recentBursts.size > 2048) {
      for (const [key, timestamps] of this.recentBursts) {
        if (timestamps.every((ts) => ts < cutoff)) this.recentBursts.delete(key);
      }
    }
    return count;
  }

  async publish(input: PublishNotificationInput): Promise<void> {
    const now = this.emailEscalation?.now?.() ?? new Date();
    const nowMs = now.getTime();
    const target = workspaceNotificationTarget(input.sourceKey);

    // Always persist durable in-app notification receipt first.
    await this.inner.publish(input);

    if (!input.orgId) {
      return;
    }

    let prefs = DEFAULT_NOTIFICATION_PREFERENCES;
    if (this.preferences) {
      try {
        prefs = await this.preferences.get({ orgId: input.orgId, userId: input.userId });
      } catch {
        prefs = DEFAULT_NOTIFICATION_PREFERENCES;
      }
    }

    const isConnected = this.presence.isConnected(input.orgId, input.userId);
    const presenceRecord = this.presence.getPresence(input.orgId, input.userId);
    const presenceState = isConnected ? (presenceRecord?.presence ?? "online") : "offline";
    const burstBucket = `${input.orgId}:${input.userId}:${input.kind}:${target.roomId ?? input.threadId ?? "global"}`;
    const recentBurstCount = this.countAndRecordBurst(burstBucket, nowMs);
    const emailBucket = `${input.orgId}:${input.userId}:${input.kind}:${target.roomId ?? input.threadId ?? "global"}`;
    const lastEmailSentAtMs = this.lastEmailSentAt.get(emailBucket) ?? null;

    const decision = evaluateNotificationStrategy(
      {
        kind: input.kind,
        title: input.title,
        body: input.body,
        actionable: input.actionable,
        threadId: input.threadId ?? null,
        roomId: target.roomId ?? null,
        huddleId: target.huddleId ?? null,
        sourceKey: input.sourceKey ?? null,
      },
      {
        prefs,
        isConnected,
        presence: presenceState,
        activeRoomId: presenceRecord?.activeRoomId ?? null,
        recentBurstCount,
        lastEmailSentAtMs,
        now,
      },
    );

    if (decision.deliverRealtimePush) {
      this.presence.emit(
        input.orgId,
        {
          type: "notification-pushed",
          kind: input.kind,
          title: input.title,
          roomId: target.roomId ?? null,
          ...(target.huddleId && { huddleId: target.huddleId }),
        },
        [input.userId],
      );
    }

    if (decision.escalateToEmail && this.emailEscalation) {
      this.lastEmailSentAt.set(emailBucket, nowMs);
      void this.dispatchEscalationEmail(input, target);
    }
  }

  private async dispatchEscalationEmail(
    input: PublishNotificationInput,
    target: Pick<{ roomId?: string; huddleId?: string }, "roomId" | "huddleId">,
  ): Promise<void> {
    if (!this.emailEscalation) return;
    try {
      const to = await this.emailEscalation.recipients.emailForUserId(input.userId);
      if (!to || !to.trim()) return;
      let publicUrl: string | undefined;
      try {
        publicUrl = this.emailEscalation.appPublicUrl?.();
      } catch {
        publicUrl = undefined;
      }
      const payload = buildNotificationEmailPayload(
        {
          kind: input.kind,
          title: input.title,
          body: input.body,
          actionable: input.actionable,
          threadId: input.threadId ?? null,
          roomId: target.roomId ?? null,
          huddleId: target.huddleId ?? null,
          sourceKey: input.sourceKey ?? null,
        },
        publicUrl,
      );
      await this.emailEscalation.mail.send({
        to: to.trim(),
        subject: payload.subject,
        text: payload.text,
        preheader: payload.preheader,
        cta: payload.cta,
        tagName: payload.tagName,
      });
    } catch (err) {
      this.emailEscalation.log?.("notification email escalation failed", {
        userId: input.userId,
        kind: input.kind,
        err,
      });
    }
  }

  supersede(viewer: NotificationViewer, input: SupersedeNotificationsInput): Promise<void> {
    return this.inner.supersede(viewer, input);
  }

  get(viewer: NotificationViewer, id: string) {
    return this.inner.get(viewer, id);
  }

  list(viewer: NotificationViewer) {
    return this.inner.list(viewer);
  }

  markRead(viewer: NotificationViewer, input: Parameters<NotificationCenter["markRead"]>[1]) {
    return this.inner.markRead(viewer, input);
  }
}
