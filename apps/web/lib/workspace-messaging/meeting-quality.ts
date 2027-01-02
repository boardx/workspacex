// A meeting sends a separate copy to each peer. Limit the aggregate target,
// leaving room per destination for speech and packet overhead. These are
// ceilings, not target rates: WebRTC can adapt below them independently.
const upload = 6_000_000;
const voiceAllowance = 64_000;
const maxVideo = 2_500_000;
const headroom = 0.1;
const lowRate = 260_000;
const sampleMs = 2_000;
type Pressure = 0 | 1 | 2 | 3;
type Source = "voice" | "camera" | "screen";

interface Reception {
  expected: () => boolean;
  sync: () => void;
  stalled: (value: boolean, neverReceived: boolean) => void;
}

function videoBudget(destinations: number, pressure: Pressure) {
  const share = Math.floor(upload / Math.max(1, destinations)) - voiceAllowance;
  const normal = Math.min(maxVideo, Math.max(90_000, share));
  // Reduce even when fan-out has already put us below the absolute cap.
  if (pressure === 3) return Math.min(125_000, Math.floor(normal * 0.4));
  if (pressure === 2) return Math.min(180_000, Math.floor(normal * 0.55));
  if (pressure === 1) return Math.min(600_000, Math.floor(normal * 0.7));
  return normal;
}

function encoding(source: Source, track: MediaStreamTrack, budget: number, sharing: boolean, camera: boolean, direct: boolean) {
  if (source === "voice") return { priority: "high" } as const;
  const screen = source === "screen";
  const inset = Math.min(350_000, Math.floor(budget / 5));
  const maxBitrate = screen ? Math.min(2_150_000, budget - (camera ? inset : 0))
    : sharing ? inset : Math.min(1_250_000, budget);
  // Spend fewer pixels on a small camera tile to preserve motion. Leave
  // the largest frame for slides, even when both encoders are running.
  const [edge, maxFramerate] = screen
    ? maxBitrate < 75_000 ? [640, 3] : maxBitrate < 160_000 ? [800, 6]
      : maxBitrate < 400_000 ? [960, 10] : maxBitrate < 900_000 ? [1280, 15] : [direct ? 1920 : 1600, 24]
    : maxBitrate < 40_000 ? [160, 5] : maxBitrate < 90_000 ? [176, 8] : maxBitrate < 300_000 ? [384, 12]
      : maxBitrate < 850_000 ? [640, 15] : [1280, 24];
  let edgeIn = 0;
  try {
    const { width = 0, height = 0 } = track.getSettings?.() ?? {};
    edgeIn = Math.max(width, height);
  } catch {
    // Track metadata can disappear during a device change.
  }
  return {
    maxBitrate, maxFramerate,
    scaleResolutionDownBy: Math.max(1, edgeIn / edge),
    priority: screen ? "medium" : "low",
  } as const;
}

type Feedback = {
  type: string; timestamp?: number; id: string;
  fractionLost?: number; roundTripTime?: number;
  selectedCandidatePairId?: string; qualityLimitationReason?: string;
  kind?: string; bytesSent?: number; targetBitrate?: number;
};

type ReceiverSample = { timestamp: number; pressure: Pressure; holdUntil: number };

function networkPressure(loss = 0, rtt = 0): Pressure {
  if (loss >= 0.12 || rtt >= 0.65) return 3;
  if (loss >= 0.04 || rtt >= 0.32) return 1;
  return 0;
}

function pressureOf(report: RTCStatsReport, receivers: Map<string, ReceiverSample>, level: Pressure,
  lastBytes: number | undefined, budget: number) {
  let nominated: RTCIceCandidatePairStats | null | undefined;
  let selected: RTCIceCandidatePairStats | undefined;
  let pressure = 0, cpu = false, measured = false;
  let videoBytes = 0, target = 0;
  const now = Date.now();
  report.forEach((row: Feedback) => {
    if (row.type === "transport" && row.selectedCandidatePairId) {
      selected = report.get(row.selectedCandidatePairId);
    } else if (row.type === "candidate-pair") {
      const pair = row as RTCIceCandidatePairStats;
      if (pair.nominated && pair.state === "succeeded") nominated = nominated === undefined ? pair : null;
    } else if (row.type === "remote-inbound-rtp") {
      const current = networkPressure(row.fractionLost, row.roundTripTime);
      if (row.timestamp !== undefined) {
        if (receivers.get(row.id)?.timestamp === row.timestamp) return;
        receivers.set(row.id, { timestamp: row.timestamp, pressure: current, holdUntil: now + 3 * sampleMs });
      }
      if (row.fractionLost !== undefined || row.roundTripTime !== undefined) measured = true;
      pressure = Math.max(pressure, current);
    } else if (row.type === "outbound-rtp") {
      if (row.qualityLimitationReason === "cpu") cpu = true;
      if (row.kind === "video") {
        videoBytes += row.bytesSent ?? 0;
        target += row.targetBitrate ?? 0;
      }
    }
  });
  const pair = selected ?? nominated;
  const rate = pair?.availableOutgoingBitrate ?? Infinity;
  const rtt = pair?.currentRoundTripTime ?? 0;
  // A severe backoff can leave the estimate below 300 kbps. Probe at
  // 260/400 kbps and leave a dead band before backing off again.
  const below = (step: Pressure, threshold: number) => rate < threshold * (level >= step ? 1 : 1 - headroom);
  // A sender capped by the app can itself depress the bandwidth estimate.
  // A low-motion track can report "none" on a narrow path. Only probe
  // if the encoder has targeted the reduced cap, RTP is flowing
  // and there is no independent indication of pressure.
  // A CPU-limited encoder is already scaling down. Reduce its budget too,
  // but only suspend a track for transport or speech pressure. Otherwise a
  // busy presenter can drop a healthy camera for an entire recovery cycle.
  const transportPressure = Math.max(pressure, networkPressure(0, rtt));
  const pressureNow = Math.max(transportPressure, cpu ? 1 : 0);
  const probe = budget < maxVideo && target >= budget * 0.9 &&
    !pressureNow && rtt > 0 && lastBytes !== undefined && videoBytes > lastBytes;
  const limits = probe ? 0 : below(3, lowRate) ? 3 : below(2, 400_000) ? 2 : 0;
  const current = Math.max(pressureNow, limits);
  // RTCP feedback can be slower than polling. A weaker signal must not
  // reset a recent, stronger one, nor count it as a second bad sample.
  for (const row of receivers.values()) {
    if (row.holdUntil > now && row.pressure > current) return "hold";
  }
  if (!current && !measured && !rtt && !Number.isFinite(rate)) return;
  return { pressure: current as Pressure, rate, probe, videoBytes, transportPressure };
}

type Caps = ReturnType<typeof encoding>;

interface DirectPriority {
  voicePressure(): number;
  pause(camera: boolean, screen: boolean): void;
}

// Pausing a sender replaces its track only for this viewer. Never disable the
// shared capture, or tear down a voice connection to recover a video track.
class VisualBackoff {
  private level = 0;
  private streak = 0;
  private pausedFor = 0;

  constructor(readonly priority: DirectPriority) {}

  get paused() { return this.level !== 0; }

  sample(stats: ReturnType<typeof pressureOf>, sendingVideo: boolean) {
    const voice = this.priority.voicePressure();
    if (this.paused) this.pausedFor++;
    if (!voice && (!stats || stats === "hold") && this.pausedFor < 6) return;
    const reading = stats && stats !== "hold" ? stats : undefined;
    const rate = reading?.rate ?? Infinity;
    const pressure = reading?.transportPressure ?? 0;
    const critical = voice === 2 || pressure >= 3 || rate < 145_000;
    // The 260–400 kbps band already limits both encoders to a small
    // aggregate budget. Keep the thumbnail unless speech, loss or RTT
    // requires the bandwidth. A paused sender can freeze the estimate.
    const constrained = voice > 0 || pressure > 0 || rate < lowRate;
    // Without video a browser can freeze its estimate at the last low rate.
    // Allow one low-rate probe, starting with slides, only if speech is healthy.
    const probe = !sendingVideo && this.paused && !voice && !pressure && this.pausedFor >= 6;
    const target = probe ? this.level - 1 : critical ? 2 : constrained ? 1 : 0;
    this.streak = target > this.level ? Math.max(0, this.streak) + 1 :
      target < this.level ? Math.min(0, this.streak) - 1 : 0;
    if (this.streak >= 2 || this.streak <= -4) {
      this.level += this.streak > 0 ? 1 : -1;
      this.streak = this.pausedFor = 0;
      this.priority.pause(this.level >= 1, this.level >= 2);
    }
  }
}

// Parameter updates may race replaceTrack and SDP negotiation. Keep only the
// newest request, always using a fresh transactionId. Failure here must never
// trigger a media reconnect or mute a track.
class SenderLimit {
  private pending?: Caps;
  private applying = false;
  private last?: Caps;
  private bitrateOnly = false;

  constructor(private readonly sender: RTCRtpSender, private readonly retry: () => void) {}

  set(next: Caps) {
    if (this.last && next.priority === this.last.priority && next.maxBitrate === this.last.maxBitrate &&
        next.scaleResolutionDownBy === this.last.scaleResolutionDownBy) return;
    this.last = this.pending = next;
    if (!this.applying) void this.apply();
  }

  private async apply() {
    this.applying = true;
    let fallback = false;
    while (this.pending) {
      const next = this.pending;
      this.pending = undefined;
      try {
        const params = this.sender.getParameters();
        const first = params.encodings[0];
        if (!first) {
          this.last = undefined;
          this.retry();
          break;
        }
        if (this.bitrateOnly || fallback) {
          if (!next.maxBitrate) break;
          first.maxBitrate = next.maxBitrate;
        } else {
          Object.assign(first, next);
        }
        await this.sender.setParameters(params);
        if (fallback) this.bitrateOnly = true;
      } catch {
        if (this.last === next) {
          if (!this.bitrateOnly && !fallback && next.maxBitrate) {
            fallback = true;
            this.pending = next;
            continue;
          }
          // A transient failure should be retried on the next sample.
          this.last = undefined;
          this.retry();
        }
      }
      fallback = false;
    }
    this.applying = false;
  }

  clear() { this.last = this.pending = undefined; }
}

/** One controller per connected peer, never changes a shared capture track. */
export class MeetingQuality {
  private readonly limits = new Map<RTCRtpSender, SenderLimit>();
  private readonly receivers = new Map<string, ReceiverSample>();
  private level: Pressure = 0;
  private streak = 0;
  private ceiling = maxVideo;
  private rateStreak = 0;
  private videoBytes?: number;
  private trialUntil = 0;
  private retryProbeAt = 0;
  private destinations = 1;
  private timer?: number;
  private disposed = false;
  private reading = false;
  private sendingVideo = false;
  private refreshIn = 0;
  private lastPackets?: number;
  private dry = 0;
  private legacySharing = false;

  private readonly backoff?: VisualBackoff;
  constructor(private readonly pc: RTCPeerConnection, private readonly receive?: Reception, direct?: DirectPriority) {
    if (direct) this.backoff = new VisualBackoff(direct);
  }

  update(destinations: number, legacySharing = this.legacySharing) {
    if (this.disposed) return;
    this.destinations = destinations;
    this.legacySharing = legacySharing;
    this.refreshIn = 5;
    const slots = this.pc.getTransceivers();
    const videos = slots.filter((slot) => slot.receiver.track.kind === "video");
    const [first, second, forwarding, backup] = videos;
    const legacy = !second && !!first && this.legacySharing;
    const camera = legacy ? undefined : first?.sender;
    // A volunteer stops assisting before publishing their own share.
    const screen = legacy ? first.sender : this.backoff && forwarding?.sender.track ? forwarding.sender : second?.sender;
    const assisted = this.backoff ? backup?.sender : undefined;
    this.sendingVideo = !!(camera?.track || screen?.track || assisted?.track);
    const voice = slots.find((slot) => slot.receiver.track.kind === "audio")?.sender;
    const budget = Math.min(this.ceiling, videoBudget(this.destinations, this.level));
    const configure = (source: Source, sender?: RTCRtpSender) => {
      if (!sender?.track || !sender.getParameters || !sender.setParameters) return;
      let limit = this.limits.get(sender);
      if (!limit) this.limits.set(sender, limit = new SenderLimit(sender, () => { this.refreshIn = 0; }));
      const split = source === "camera" && camera?.track && assisted?.track;
      limit.set(encoding(source, sender.track, split ? Math.floor(budget / 2) : budget,
        !!screen?.track, !!(camera?.track || assisted?.track), !!this.backoff));
    };
    // The distributed engine owns Opus adaptation on a shared transport.
    if (!this.backoff) configure("voice", voice);
    configure("screen", screen);
    configure("camera", camera);
    configure("camera", assisted);
    if (this.timer === undefined && typeof this.pc.getStats === "function") {
      this.timer = window.setInterval(() => void this.sample(), sampleMs);
    }
  }

  private reception(packets?: number) {
    // A single stalled camera must not interrupt another working track.
    // Confirm device state before escalating six dry samples. A zero
    // lifetime packet count distinguishes startup from a temporary pause.
    const previous = this.dry;
    this.dry = packets !== undefined && packets === this.lastPackets ? this.dry + 1 : 0;
    this.lastPackets = packets;
    if (this.dry === 3) this.receive?.sync();
    if (this.dry === 6 || (previous >= 6 && !this.dry)) this.receive?.stalled(this.dry >= 6, packets === 0);
  }

  // Two poor intervals to back off. Recover one step at a time after four
  // good intervals so a fluctuating link doesn't flap.
  private adjust(next: Pressure | undefined) {
    if (next === undefined || next === this.level) {
      this.streak = 0;
      return;
    }
    this.streak = next > this.level ? Math.max(0, this.streak) + 1 : Math.min(0, this.streak) - 1;
    if (this.streak >= 2 || this.streak <= -4) {
      // Skip the low-bandwidth probe if the estimate already supports more.
      this.level = this.streak > 0 || next === 2 ? next : this.level >= 2 ? 1 : 0;
      this.streak = 0;
    }
  }

  // The selected ICE pair carries speech, camera and screen together.
  // Leave 10% headroom on a constrained path so ordinary estimate jitter
  // doesn't immediately undo a change. Probe upward only with sustained room.
  private adjustRate(rate?: number, probe = false) {
    if (!rate || !Number.isFinite(rate)) {
      this.rateStreak = 0;
      return;
    }
    const available = Math.max(10_000, Math.floor(rate) - voiceAllowance);
    const measured = Math.floor(available * (1 - headroom));
    const target = Math.min(maxVideo, Math.max(measured, probe ? this.ceiling * 2 : 0));
    if (!probe && available < this.ceiling) this.rateStreak = Math.max(0, this.rateStreak) + 1;
    else if (target > this.ceiling * (1 + headroom) || (target === maxVideo && this.ceiling < maxVideo)) {
      this.rateStreak = Math.min(0, this.rateStreak) - 1;
    } else this.rateStreak = 0;
    if (this.rateStreak >= 2 || this.rateStreak <= -4) {
      // If a trial was rolled back, pause speculative probes. A genuine
      // increase in measured capacity can still be used during this pause.
      const now = Date.now();
      if (this.rateStreak > 0 && now <= this.trialUntil) this.retryProbeAt = now + 12 * sampleMs;
      this.trialUntil = target > measured ? now + 4 * sampleMs : 0;
      this.ceiling = target;
      this.rateStreak = 0;
    }
  }

  private async sample() {
    if (this.reading || this.disposed) return;
    this.reading = true;
    try {
      const expected = this.receive?.expected();
      if (!expected) this.reception();
      if (!this.sendingVideo && !expected && !this.backoff?.paused) return;
      const report = await this.pc.getStats();
      if (this.disposed) return;
      if (expected && this.receive?.expected()) {
        let packets = 0, supported = false;
        report.forEach((row) => {
          if (row.type === "inbound-rtp" && Number.isFinite(row.packetsReceived)) {
            packets += row.packetsReceived;
            supported = true;
          }
          if (row.type === "transport" && row.selectedCandidatePairId) supported = true;
        });
        this.reception(supported ? packets : undefined);
      }
      if (!this.sendingVideo && !this.backoff?.paused) return;
      const previous = this.level, ceiling = this.ceiling;
      const next = pressureOf(report, this.receivers, this.level, Date.now() >= this.retryProbeAt ? this.videoBytes : undefined,
        Math.min(ceiling, videoBudget(this.destinations, previous)));
      this.backoff?.sample(next, this.sendingVideo);
      if (next !== "hold") {
        this.videoBytes = next?.videoBytes;
        this.adjust(next?.pressure);
        this.adjustRate(next?.rate, next?.probe);
      }
      // Device and roster changes already call update directly. Re-read
      // dimensions periodically for a shared window resized in place.
      if (previous !== this.level || ceiling !== this.ceiling || --this.refreshIn <= 0) this.update(this.destinations);
    } catch {
      // WebViews may omit statistics, or the peer may have just closed.
      this.streak = this.rateStreak = 0;
    } finally {
      this.reading = false;
    }
  }

  dispose() {
    this.disposed = true;
    if (this.timer !== undefined) window.clearInterval(this.timer);
    for (const limit of this.limits.values()) limit.clear();
  }
}
