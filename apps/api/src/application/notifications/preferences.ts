import { NotificationPreferences, type NotificationKind } from "@repo/contracts/notifications";
import { workspaceNotificationTarget, type NotificationCenter, type NotificationViewer, type PublishNotificationInput, type SupersedeNotificationsInput } from "./notification-center";
import type { WorkspacePresenceRegistry } from "../workspace-messaging/presence-registry";

export const NOTIFICATION_PREFERENCES = Symbol("NotificationPreferences");

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = NotificationPreferences.parse({});

export interface NotificationPreferencesStore {
  get(viewer: NotificationViewer): Promise<NotificationPreferences>;
  update(viewer: NotificationViewer, input: NotificationPreferences): Promise<NotificationPreferences>;
}

export function isNotificationSuppressed(prefs: NotificationPreferences, kind: NotificationKind, now = new Date()): boolean {
  if (prefs.mutedKinds.includes(kind)) return true;
  if (!prefs.dndEnabled) return false;
  if (!prefs.dndUntil) return true;
  return new Date(prefs.dndUntil).getTime() > now.getTime();
}

/**
 * Decorator around `NotificationCenter` that pushes realtime Yjs notification
 * signals to connected peers without altering `PgNotificationCenter`'s strict
 * 5-method / 5-query SQL boundary.
 */
export class RealtimeNotificationCenter implements NotificationCenter {
  constructor(
    private readonly inner: NotificationCenter,
    private readonly presence: WorkspacePresenceRegistry,
    private readonly preferences?: NotificationPreferencesStore,
  ) {}

  async publish(input: PublishNotificationInput): Promise<void> {
    if (this.preferences && input.orgId) {
      try {
        const prefs = await this.preferences.get({ orgId: input.orgId, userId: input.userId });
        if (isNotificationSuppressed(prefs, input.kind)) {
          // Still persist actionable/system receipts; skip noisy realtime chime/push when DND or muted.
          await this.inner.publish(input);
          return;
        }
      } catch {
        // Fallback to normal publish if preferences lookup fails.
      }
    }
    await this.inner.publish(input);
    if (input.orgId) {
      const target = workspaceNotificationTarget(input.sourceKey);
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
