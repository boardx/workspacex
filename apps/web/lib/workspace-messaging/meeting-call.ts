"use client";
import type { MeetingCamera } from "./meeting-camera";
import { MeetingAsr } from "./meeting-asr";
import { MeetingMedia, type MeetingMediaState } from "./meeting-media";
import type { WorkspaceYjsClient } from "./yjs-client";
import { meetingSuccessor, type MeetingModeration } from "@repo/contracts/workspace-messaging";
import {
  appendMeetingSegment,
  endMeeting,
  getMeeting,
  getMeetingIceServers,
  leaveMeeting,
  renameMeeting,
  setMeetingRecording,
  updateMeetingParticipant,
  type HuddleSession,
  type HuddleParticipant,
  type MeetingSegment,
  type MeetingSegmentInput,
  type MeetingParticipantPatch,
} from "./meeting-api";

export interface CallState {
  session: HuddleSession;
  media: MeetingMediaState;
  record: boolean;
  listening: boolean;
  interim: string;
  // Local only. A muted hypothesis must never be sent as a caption or counted as saved.
  confirming?: { text: string; segmentId?: string };
  segments: MeetingSegment[];
  notice: string;
  hostNotice?: string;
  asrError: string;
  unsaved: number;
  busy: boolean;
  closing: boolean;
  ended: boolean;
}

const REQUEST_TIMEOUT_MS = 8_000;
const RECONNECT_LIMIT_MS = 30_000;
const RECONNECT_NOTICE = "正在重连会议服务，成员和设备状态可能延迟更新。";
const REVOKE_NOTICE = "本机转录已关闭，正在重试同步转录设置。";
const DEVICE_NOTICE = "正在重试同步麦克风、摄像头和共享状态。";
const HAND_NOTICE = "举手状态未能同步，请重试。";
type FinishMode = "leave" | "end" | "ended" | "left";

// Owns the microphone and ASR across minimize, chat navigation and the final ASR acknowledgement.
export class MeetingCall {
  private state: CallState;
  private listeners = new Set<() => void>();
  private disposed = false;
  private timer?: ReturnType<typeof setTimeout>;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private unavailable = new Set<"api" | "socket">();
  private requests = new Set<AbortController>();
  private poll?: AbortController;
  private unsubscribe: () => void;
  private asr?: MeetingAsr;
  private track?: MediaStreamTrack;
  private queued = new Map<string, MeetingSegmentInput>();
  private upload?: AbortController;
  private writes?: Promise<void>;
  private updates = Promise.resolve();
  private deviceSync = "";
  private applyingStop = false;
  private hostNoticeTimer?: ReturnType<typeof setTimeout>;
  private revision = 0;
  private after = 0;
  private pendingRevoke = false;
  private finishMode?: FinishMode;
  private readonly joinedAt: string;
  private relay?: { refreshAt: number; servers: RTCIceServer[] };
  private relayRequest?: Promise<RTCIceServer[] | undefined>;
  readonly media: MeetingMedia;

  constructor(
    private token: string,
    readonly selfId: string,
    private client: WorkspaceYjsClient,
    session: HuddleSession,
    stream: MediaStream,
    record: boolean,
    private finished: (id?: string, reason?: string) => void,
    camera?: MeetingCamera,
    avatarPreset?: string,
    voiceDesk?: boolean,
  ) {
    const { huddleId, roomId } = session;
    const self = session.participants.find((p) => p.userId === selfId);
    if (!self || !session.active) {
      stream.getTracks().forEach((track) => track.stop());
      throw new Error("会议已结束或你已离会。");
    }
    this.joinedAt = self.joinedAt;
    this.state = {
      session,
      media: { local: stream, remote: new Map(), mic: false, cam: false, sharing: false, error: null },
      record: record && self.record === true,
      listening: false,
      interim: "",
      segments: [],
      notice: "",
      asrError: "",
      unsaved: 0,
      busy: false,
      closing: false,
      ended: false,
    };
    this.media = new MeetingMedia({
      camera,
      avatarV2: session.avatarV2,
      avatarPreset,
      ...(session.distributedVoice && { voiceSeat: { joinedAt: self.joinedAt, volunteer: voiceDesk === true, visuals: session.mode === "video" } }),
      iceServers: session.distributedVoice ? undefined : (relayOnly) => this.iceServers(relayOnly),
      client,
      roomId,
      meetingId: huddleId,
      selfId,
      onChange: (media) => {
        if (this.disposed || this.finishMode) return;
        this.patch({ media });
        this.syncCapture();
        this.syncDevices();
      },
    });
    this.unsubscribe = this.bindAttendance(client, roomId, huddleId);
    void this.media.start(
      stream,
      session.participants.map((p) => p.userId),
      session.participants.filter((p) => p.screenSharing).map((p) => p.userId),
    );
    void this.refresh();
  }

  private bindAttendance(client: WorkspaceYjsClient, roomId: string, huddleId: string) {
    const offEvent = client.onEvent((e) => {
      if (e.type !== "huddle-updated" || e.roomId !== roomId || this.disposed || this.finishMode) return;
      if (!e.huddle || e.huddle.huddleId !== huddleId) void this.finish("ended");
      else this.accept(e.huddle);
    });
    const offState = client.onState((state) => {
      this.connection("socket", state === "connected");
      if (state === "connected" && !this.disposed && !this.finishMode) {
        client.meetingAttendance(roomId, huddleId, this.joinedAt, "attach");
        void this.refresh();
      }
    });
    client.meetingAttendance(roomId, huddleId, this.joinedAt, "attach");
    return () => {
      offEvent();
      offState();
    };
  }

  // Re-authenticate the existing seat. Never leave/rejoin or recreate media
  // while the same user switches workspace or refreshes their login token.
  rebind(token: string, client: WorkspaceYjsClient, linkedRoomId?: string) {
    if (this.disposed) return;
    const { session } = this.state;
    const roomId = linkedRoomId ?? session.huddleId;
    this.unsubscribe();
    this.revision++;
    for (const request of this.requests) request.abort();
    // Its finally block must not cancel or delay the new token's first poll.
    this.poll = undefined;
    this.token = token;
    this.client = client;
    // A previous workspace must never carry its chat into this one. Wait
    // for an authenticated refresh before restoring a linked room.
    this.patch({ session: { ...session, standalone: true, roomName: "会议", roomId } });
    if (this.finishMode) return;
    this.unsubscribe = this.bindAttendance(client, roomId, session.huddleId);
    this.media.bindSignaling(client, roomId);
    this.connection("socket", client.connectionState === "connected");
    if (this.asr) {
      this.asr.changeToken(token);
      if (this.track) {
        void this.asr.stop();
        this.retryAsr();
      }
    }
    void this.refresh();
  }

  snapshot = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  private patch(next: Partial<CallState>) {
    if (this.disposed) return;
    this.state = { ...this.state, ...next };
    this.listeners.forEach((fn) => fn());
  }

  // One in-memory grant per seat. New peers and retries share the lookup, even
  // when joining a large call. Never put TURN credentials in shared room state.
  private async iceServers(relayOnly = false): Promise<RTCIceServer[] | undefined> {
    if (this.disposed || this.finishMode) return;
    const now = Date.now();
    // A forced retry may follow a network change or newly enabled TURN.
    // Bypass only negative cache entries, never fan out valid seat grants.
    if (this.relay && now < this.relay.refreshAt && (!relayOnly || this.relay.servers.length)) return this.relay.servers;
    if (this.relayRequest) return this.relayRequest;
    const { huddleId } = this.state.session;
    const pending = this.request(
      (signal) => getMeetingIceServers(this.token, huddleId, this.joinedAt, signal),
      // Keep first contact fast, but a slow network must still have a
      // chance to obtain TURN credentials when the direct route failed.
      new AbortController(), relayOnly ? REQUEST_TIMEOUT_MS : 2500,
    ).then(({ iceServers, ttlSeconds }) => {
      if (this.disposed || this.finishMode) return;
      const refreshAt = now + (ttlSeconds ? ttlSeconds * 1000 * 0.8 : 60_000);
      this.relay = { refreshAt, servers: iceServers };
      return iceServers;
    }).catch(() => undefined); // Direct connections still work on older servers.
    this.relayRequest = pending;
    try {
      return await pending;
    } finally {
      this.relayRequest = undefined;
    }
  }

  // Abort the actual fetch and bound even a transport that ignores cancellation.
  private async request<T>(send: (signal: AbortSignal) => Promise<T>, ac = new AbortController(), timeoutMs = REQUEST_TIMEOUT_MS) {
    const { signal } = ac;
    signal.throwIfAborted();
    this.requests.add(ac);
    const timeout = setTimeout(() => ac.abort(), timeoutMs);
    let abort!: () => void;
    const cancelled = new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
    });
    try {
      return await Promise.race([send(signal), cancelled]);
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      this.requests.delete(ac);
    }
  }

  private disconnect(reason: string) {
    if (this.disposed) return;
    const { roomId, huddleId } = this.state.session;
    this.client.meetingAttendance(roomId, huddleId, this.joinedAt, "leave");
    this.dispose();
    this.finished(undefined, reason);
  }
  private lostAccess(error: unknown) {
    const status = (error as { status?: number } | null)?.status;
    if (status !== 401 && status !== 403 && status !== 404) return false;
    this.disconnect(
      status === 401 ? "登录已失效，已断开会议。" : "会议不存在或你已无权访问，已断开会议。",
    );
    return true;
  }
  get serviceReconnecting() {
    return this.unavailable.size > 0;
  }

  retryService() {
    if (this.disposed || this.finishMode) return;
    if (this.unavailable.has("api")) void this.refresh();
    if (this.unavailable.has("socket")) this.client.reconnectNow();
  }

  private connection(source: "api" | "socket", connected: boolean) {
    if (this.disposed || this.finishMode) return;
    if (connected) this.unavailable.delete(source);
    else this.unavailable.add(source);
    if (this.unavailable.size) {
      this.reconnectTimer ??= setTimeout(() => {
        this.abandon();
        this.finished(undefined, "会议连接中断超时，已关闭音视频和转录，请重新入会。");
      }, RECONNECT_LIMIT_MS);
      this.patch({ notice: RECONNECT_NOTICE });
    } else {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
      if (this.state.notice === RECONNECT_NOTICE) this.patch({ notice: "" });
    }
  }

  private newAsr() {
    const { huddleId, startedAt, title } = this.state.session;
    const asr = new MeetingAsr({
      sessionToken: this.token,
      meetingId: huddleId,
      title,
      onInterim: (interim) => {
        if (this.asr === asr) this.patch({ interim });
      },
      onError: (asrError) => {
        if (this.asr === asr)
          this.patch({ asrError, listening: false, interim: "", confirming: undefined });
      },
      onFinal: ({ at, text, id }) => {
        if (this.asr !== asr || this.disposed) return;
        const startMs = Math.max(0, at - Date.parse(startedAt));
        const endMs = Math.max(startMs, Date.now() - Date.parse(startedAt));
        for (let pos = 0; pos < text.length; pos += 8000) {
          const segmentId = pos ? id + "-" + pos : id;
          this.queued.set(segmentId, { segmentId, startMs, endMs, text: text.slice(pos, pos + 8000) });
        }
        if (this.state.record && !this.finishMode) {
          this.patch({ confirming: { text, segmentId: id } });
        }
        void this.flush();
      },
    });
    return asr;
  }
  private syncCapture() {
    if (this.disposed || this.finishMode) return;
    const track = this.state.record ? this.state.media.local.getAudioTracks()[0] : undefined;
    if (this.track === track) return;
    this.track = track;
    const mutedDraft = !track && this.state.record && this.state.interim
      ? { text: this.state.interim }
      : undefined;
    this.patch({
      listening: false, interim: "", asrError: "",
      confirming: mutedDraft ?? this.state.confirming,
    });
    if (!track) {
      void this.asr?.stop().then(() => {
        // A new final, a restart, or a revocation can supersede this specific draft.
        if (mutedDraft && this.state.confirming === mutedDraft)
          this.patch({ confirming: undefined });
      });
      return;
    }
    const asr = (this.asr ??= this.newAsr());
    void asr
      .start(track)
      .then(() => {
        if (this.asr === asr && this.track === track && !this.state.asrError)
          this.patch({ listening: true });
      })
      .catch(() => {
        /* onError supplies the recovery text. */
      });
  }
  retryAsr() {
    this.track = undefined;
    this.syncCapture();
  }

  private discardTranscript() {
    this.track = undefined;
    const asr = this.asr;
    this.asr = undefined;
    asr?.destroy();
    this.upload?.abort();
    this.upload = undefined;
    this.writes = undefined;
    this.queued.clear();
    this.patch({ record: false, listening: false, interim: "", confirming: undefined, unsaved: 0, asrError: "" });
  }
  private accept(session: HuddleSession) {
    if (this.disposed || this.finishMode) return;
    if (!session.active || this.state.session.huddleId !== session.huddleId) {
      void this.finish("ended");
      return;
    }
    const self = session.participants.find((p) => p.userId === this.selfId);
    if (!self || self.joinedAt !== this.joinedAt)
      return this.disconnect("你已不在本次会议中，音视频和转录已关闭。");
    const before = this.state.session.participants.find((p) => p.userId === this.selfId);
    const micChange = (self.micVersion ?? 0) - (before?.micVersion ?? 0);
    const cameraChange = (self.cameraVersion ?? 0) - (before?.cameraVersion ?? 0);
    if (micChange < 0 || cameraChange < 0) return;
    this.revision++;
    // A remote opt-out takes effect immediately. An opt-in elsewhere never starts this device.
    if (self.record === false && (this.state.record || this.asr)) {
      this.discardTranscript();
      this.patch({ notice: "转录授权已撤销，已停止本机转录。" });
    }
    // Losing room membership does not revoke a meeting seat. Switch the
    // signaling address before sending any more media or caption frames.
    if (session.roomId !== this.state.session.roomId) {
      this.unsubscribe();
      this.unsubscribe = this.bindAttendance(this.client, session.roomId, session.huddleId);
      this.media.bindSignaling(this.client, session.roomId);
    }
    this.patch({ session });
    if (micChange || cameraChange) {
      // A stop is a single-use instruction, never a request to turn a device
      // on. Run the ordinary shutdown paths, including pending captures and
      // the camera during a share. Leave screen capture running.
      this.applyingStop = true;
      if (micChange) void this.media.setMic(false);
      if (cameraChange) void this.media.setCamera(false);
      this.applyingStop = false;
      this.syncDevices();
      const hostNotice = micChange && cameraChange ? "主持人已将你静音并关闭你的摄像头"
        : micChange ? "主持人已将你静音" : "主持人已关闭你的摄像头";
      this.patch({ hostNotice });
      clearTimeout(this.hostNoticeTimer);
      this.hostNoticeTimer = setTimeout(() => this.patch({ hostNotice: undefined }), 5000);
    }
    this.media.syncPeers(
      session.participants.map((p) => p.userId),
      session.participants.filter((p) => p.screenSharing).map((p) => p.userId),
      session.participants,
    );
  }

  private mergeSegments(incoming: MeetingSegment[]) {
    const { confirming, segments } = this.state;
    const known = new Set(segments.map((s) => s.sequence));
    const added = incoming.filter((s) => !known.has(s.sequence));
    if (!added.length) return;
    const confirmed = confirming?.segmentId && added.some(
      (s) => s.userId === this.selfId && s.segmentId === confirming.segmentId,
    );
    this.patch({
      confirming: confirmed ? undefined : confirming,
      segments: [...segments, ...added].sort((a, b) => a.startMs - b.startMs || a.sequence - b.sequence),
    });
  }

  private async refresh() {
    if (this.disposed || this.poll || this.finishMode) return;
    const ac = (this.poll = new AbortController());
    const rev = this.revision;
    clearTimeout(this.timer);
    try {
      const detail = await this.request(
        (signal) => getMeeting(this.token, this.state.session.huddleId, signal, this.after),
        ac,
      );
      if (this.disposed || this.finishMode || this.poll !== ac) return;
      if (!detail.session || detail.endedAt) {
        void this.finish("ended");
        return;
      }
      if (rev === this.revision) this.accept(detail.session);
      if (this.disposed || this.finishMode) return;
      this.connection("api", true);
      this.syncDevices();
      const { segments } = detail;
      if (segments.length) {
        // Only the complete poll can advance the cursor. An append receipt may
        // arrive ahead of another participant's lower sequence.
        for (const s of segments) this.after = Math.max(this.after, s.sequence);
        this.mergeSegments(segments);
      }
      if (this.pendingRevoke && !this.state.busy) void this.retryRevoke();
      if (this.queued.size) void this.flush();
    } catch (error) {
      if (this.poll === ac && !this.disposed && !this.finishMode && !this.lostAccess(error))
        this.connection("api", false);
    } finally {
      if (this.poll === ac) {
        this.poll = undefined;
        if (!this.disposed && !this.finishMode) this.timer = setTimeout(() => void this.refresh(), 2500);
      }
    }
  }
  private syncDevices() {
    if (this.applyingStop) return;
    const { mic, cam, sharing } = this.state.media;
    const self = this.state.session.participants.find((p) => p.userId === this.selfId);
    const micVersion = self?.micVersion ?? 0;
    const cameraVersion = self?.cameraVersion ?? 0;
    const next = [mic, cam, sharing, micVersion, cameraVersion].join();
    if (this.deviceSync === next) return;
    this.deviceSync = next;
    this.update({ muted: !mic, cameraOn: cam, screenSharing: sharing, micVersion, cameraVersion, expectedJoinedAt: this.joinedAt }, next);
  }
  private update(patch: MeetingParticipantPatch, devices?: string) {
    const notice = devices ? DEVICE_NOTICE : HAND_NOTICE;
    this.updates = this.updates
      .then(async () => {
        if (this.disposed || this.finishMode) return;
        const rev = this.revision;
        const { roomId, huddleId } = this.state.session;
        const next = await this.request((signal) =>
          updateMeetingParticipant(this.token, roomId, huddleId, patch, signal),
        );
        if (rev === this.revision) this.accept(next);
        if (this.state.notice === notice) this.patch({ notice: "" });
      })
      .catch((error) => {
        if (this.disposed || this.finishMode || this.lostAccess(error)) return;
        if (devices) {
          if (this.deviceSync !== devices) return;
          this.deviceSync = "";
        }
        if (!this.state.notice || this.state.notice === HAND_NOTICE) this.patch({ notice });
      });
  }
  raiseHand() {
    this.update({
      handRaised: !this.state.session.participants.find((p) => p.userId === this.selfId)?.handRaised,
    });
  }

  async moderate(device: MeetingModeration["device"], people: readonly HuddleParticipant[]) {
    const { session } = this.state;
    if (this.disposed || this.finishMode || (session.hostUserId ?? session.startedByUserId) !== this.selfId)
      throw new Error("主持人权限已变更");
    const targets = people.filter((p) => p.userId !== this.selfId && (device === "mic" ? !p.muted : p.cameraOn))
      .map((p) => ({ userId: p.userId, joinedAt: p.joinedAt, version: (device === "mic" ? p.micVersion : p.cameraVersion) ?? 0 }));
    if (!targets.length) return;
    const rev = this.revision;
    const next = await this.request((signal) => updateMeetingParticipant(
      this.token, session.roomId, session.huddleId,
      { moderate: { device, hostJoinedAt: this.joinedAt, targets } }, signal,
    ));
    // Losing host powers or a stale target must not disconnect the host.
    if (rev === this.revision) this.accept(next);
  }

  async rename(title: string) {
    const session = this.state.session;
    const saved = await this.request((signal) =>
      renameMeeting(this.token, session.huddleId, title, signal),
    );
    if (this.disposed || this.finishMode || this.state.session.title !== session.title) return;
    // Ignore older polls, but preserve participant updates received during the save.
    this.revision++;
    this.patch({ session: { ...this.state.session, title: saved } });
  }

  flush(): Promise<void> {
    if (this.writes) return this.writes;
    if (!this.queued.size || this.disposed) return Promise.resolve();
    const ac = (this.upload = new AbortController());
    const { huddleId } = this.state.session;
    // A failing backlog gets one deadline, not one full timeout per phrase.
    this.writes = this.request(async (signal) => {
      for (const [key, segment] of this.queued) {
        signal.throwIfAborted();
        const saved = await appendMeetingSegment(this.token, huddleId, segment, signal);
        signal.throwIfAborted();
        this.queued.delete(key);
        this.mergeSegments([saved]);
      }
    }, ac)
      .catch((error) => {
        if (this.upload === ac) this.lostAccess(error);
      })
      .finally(() => {
        if (this.upload !== ac) return;
        this.upload = undefined;
        this.writes = undefined;
        this.patch({ unsaved: this.queued.size });
      });
    return this.writes;
  }

  private async setRecording(enabled: boolean) {
    const { roomId, huddleId } = this.state.session;
    const revision = this.revision;
    const next = await this.request((signal) =>
      setMeetingRecording(this.token, roomId, huddleId, enabled, signal),
    );
    if (this.disposed || this.finishMode) return;
    if (revision === this.revision) this.accept(next);
    if (this.disposed || this.finishMode) return;
    const self = this.state.session.participants.find((p) => p.userId === this.selfId);
    if (self?.record !== enabled) throw new Error("Recording change not confirmed");
    this.pendingRevoke = false;
    this.patch({ record: enabled, asrError: "" });
    this.syncCapture();
  }
  private async retryRevoke() {
    this.patch({ busy: true });
    try {
      await this.setRecording(false);
      if (this.state.notice === REVOKE_NOTICE) this.patch({ notice: "" });
    } catch (error) {
      if (!this.lostAccess(error)) this.patch({ notice: REVOKE_NOTICE });
    } finally {
      this.patch({ busy: false });
    }
  }
  async toggleRecord() {
    if (this.disposed || this.state.busy || this.finishMode) return;
    if (this.pendingRevoke) {
      await this.retryRevoke();
      if (this.pendingRevoke || this.disposed || this.finishMode) return;
    }
    const record = this.state.record;
    this.patch({ busy: true, notice: "" });
    try {
      if (record) {
        this.patch({ record: false, listening: false, interim: "", confirming: undefined });
        this.track = undefined;
        try {
          await this.asr?.stop().catch(() => {
            this.patch({ notice: "转录收尾失败，最后一句可能不完整。" });
          });
          await this.flush();
        } finally {
          // Revoke even when the tail could not be saved. Never carry a failed
          // draft into a later grant of consent on this or another device.
          const missing = this.queued.size;
          this.discardTranscript();
          if (missing) this.patch({ notice: missing + " 条发言未能同步，已停止转录。" });
          if (!this.disposed && !this.finishMode) {
            this.pendingRevoke = true;
            await this.setRecording(false);
          }
        }
      } else await this.setRecording(true);
    } catch (error) {
      if (this.disposed || this.finishMode || this.lostAccess(error)) return;
      // A timed out opt-in may still have reached the server. Restore the
      // local opt-out on the next successful poll before accepting new speech.
      this.pendingRevoke = true;
      this.patch({ notice: record ? REVOKE_NOTICE : "未能开启会议转录，请重试。" });
    } finally {
      this.patch({ busy: false });
    }
  }

  private async confirmExit(mode: "leave" | "end"): Promise<"left" | "ended" | undefined> {
    const { huddleId, roomId } = this.state.session;
    try {
      await this.request((signal) =>
        mode === "end"
          ? endMeeting(this.token, huddleId, signal).then(() => {})
          : leaveMeeting(this.token, roomId, huddleId, signal, this.joinedAt),
      );
      return mode === "end" ? "ended" : "left";
    } catch (error) {
      if (this.disposed || this.lostAccess(error)) return;
      try {
        const detail = await this.request((signal) =>
          getMeeting(this.token, huddleId, signal, this.after),
        );
        if (detail.endedAt) return "ended";
        if (mode === "leave" && !detail.session?.participants.some((p) => p.userId === this.selfId))
          return "left";
      } catch (checkError) {
        this.lostAccess(checkError);
      }
    }
  }

  // Terminal media callbacks are intentionally ignored. Clear the last
  // published device flags even if the leave request still needs a retry.
  private stoppedMedia(): MeetingMediaState {
    return {
      ...this.state.media, mic: false, cam: false, sharing: false, cameraPending: false, remote: new Map(),
      localScreen: undefined, remoteScreens: new Map(), legacyScreenIds: new Set(),
    };
  }

  async finish(mode: FinishMode, discard = false) {
    if (this.state.closing || this.disposed) return;
    if (mode === "left") return this.disconnect("你已离会，音视频和转录已关闭。");
    this.finishMode = mode;
    const { huddleId } = this.state.session;
    this.patch({ closing: true, notice: "", listening: false, interim: "", confirming: undefined, media: this.stoppedMedia() });
    this.poll?.abort();
    clearTimeout(this.timer);
    clearTimeout(this.reconnectTimer);
    this.track = undefined;
    if (discard) this.discardTranscript();
    const stop = this.asr?.stop();
    this.media.dispose();
    // Host termination must reach the other participants immediately. The API
    // keeps a short finalization window for already authorized speech.
    const ending = mode === "end" ? this.confirmExit("end") : undefined;
    await stop?.catch(() => this.patch({ asrError: "最后一句未能完成转录。" }));
    if (!discard && !this.disposed) await this.flush();
    if (ending) this.finishMode = (await ending) ?? mode;
    if (this.disposed) return;
    if (this.queued.size && !discard) {
      this.patch({
        closing: false,
        ended: true,
        notice: "部分转录未能保存。选择重试，或放弃未保存的发言。",
      });
      return;
    }
    if (mode === "leave") this.finishMode = (await this.confirmExit("leave")) ?? mode;
    if (this.disposed) return;
    if (this.finishMode === "end" || this.finishMode === "leave") {
      this.patch({
        closing: false,
        ended: true,
        notice: "设备已关闭，未能确认离会。请检查网络后重试。",
      });
      return;
    }
    const report = this.finishMode === "ended" || !meetingSuccessor(this.state.session.participants, this.selfId);
    this.dispose();
    this.finished(report ? huddleId : undefined);
  }

  retryFinish(discard = false) {
    if (this.finishMode) void this.finish(this.finishMode, discard);
  }

  abandon(): void {
    if (this.disposed) return;
    const { roomId, huddleId } = this.state.session;
    // A shared notifications socket may survive pagehide. Send both departures
    // before navigation, scoped to this join so a late POST cannot evict a rejoin.
    this.client.meetingAttendance(roomId, huddleId, this.joinedAt, "leave");
    this.dispose();
    void leaveMeeting(this.token, roomId, huddleId, undefined, this.joinedAt).catch(() => {});
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.relay = undefined;
    clearTimeout(this.timer);
    clearTimeout(this.hostNoticeTimer);
    clearTimeout(this.reconnectTimer);
    for (const request of this.requests) request.abort();
    this.unsubscribe();
    this.discardTranscript();
    this.media.dispose();
    this.state = { ...this.state, media: this.stoppedMedia() };
    this.listeners.clear();
  }
}
