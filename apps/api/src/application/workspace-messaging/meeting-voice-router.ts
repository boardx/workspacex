type Packet = Record<string, unknown>;
interface Candidate { id: number; volunteer: boolean; consent: boolean; health: number }
type Plan = { id: number; mode: "mesh" | "desk" | "leaf"; local: number[]; buses: number[] };
interface Seat extends Candidate {
  probe: boolean;
  checks: Map<number, number>;
  lastDiagnostic?: number;
  lastAudioRefresh?: number;
  resumeId?: string;
  membership?: () => boolean;
  parkedUntil?: number;
  bundle: boolean;
  partner?: number;
  userId?: string;
  handoff: boolean;
  desk: boolean;
  weakSamples: number;
  key: string;
  neighbors: Set<number>;
  send: (packet: Packet) => void;
  live: () => boolean;
}

// Only the coordinator decides which edges may exchange SDP and ICE.
export function route(members: Candidate[], size = 10, blocked: number[][] = []): Plan[] {
  if (!Number.isInteger(size) || size < 2 || size > 10) throw new Error("组大小应为 2 到 10");
  const ids = members.map(m => m.id);
  const can = (a: number, b: number) => !blocked.some(([x, y]) =>
    (a === x && b === y) || (a === y && b === x));
  if (ids.length <= size && blocked.length === 0) {
    return ids.map(id => ({ id, mode: "mesh", local: ids.filter(x => x !== id), buses: [] }));
  }

  const count = Math.ceil(ids.length / size);
  if (count > 10) throw new Error("超过十组的实验上限");
  if (members.some(m => !m.consent)) throw new Error("分组需要所有参会者同意经其他设备混音");
  const nodes = members.filter(m => m.volunteer)
    .sort((a, b) => b.health - a.health || a.id - b.id);
  const desks: number[] = [];
  // Conservative admission. A candidate must reach every seat. No silent
  // fallback to a relay, and no promotion of a device without permission.
  for (const {id} of nodes) {
    if (ids.every(x => can(x, id))) desks.push(id);
    if (desks.length === count) break;
  }
  if (desks.length !== count) throw new Error("没有足够的可用混音设备");
  const groups = desks.map(id => [id]);
  ids.filter(x => !desks.includes(x)).forEach((id, i) => groups[i % count]!.push(id));
  return groups.flatMap<Plan>(group => {
    const leader = group[0]!;
    const rest = group.slice(1);
    return [
      { id: leader, mode: "desk", local: rest, buses: desks.filter(id => id !== leader) },
      ...rest.map(id => ({ id, mode: "leaf" as const, local: [leader], buses: [] })),
    ];
  });
}

// One instance per live meeting. Only the gateway may identify a seat.
// Browser-supplied ids, plan updates or readiness reports never grant access.
export class VoiceRoom {
  private seats = new Map<string, Seat>();
  private failed: number[][] = [];
  private sequence = 0;
  private revision = 0;
  private mesh = false;
  private waiting?: Set<number>;
  private lastRebalance = 0;
  private readonly size: number;

  private readonly preferSmallGroups: boolean;
  private readonly diagnosticId = crypto.randomUUID().slice(0, 12);

  constructor(size = 10, preferSmallGroups = false) {
    this.preferSmallGroups = preferSmallGroups;
    route([], size);
    this.size = size;
  }

  get empty() { return !this.seats.size; }

  private layout(members: Seat[]) {
    // Video competes for the same uplink. Prefer two small audio groups
    // when two consenting desks can actually serve the call. Never deny
    // admission merely because this optional optimization is unavailable.
    if (this.preferSmallGroups && members.length > 5 && members.length <= this.size &&
        members.filter(m => m.volunteer).length >= 2) {
      try { return route(members, 5, this.failed); } catch { /* Use the normal admission policy. */ }
    }
    try { return route(members, this.size, this.failed); }
    catch (err) {
      // A failed direct pair must not knock healthy callers offline while
      // waiting for an eligible volunteer. Keep their existing mesh intact.
      if (this.mesh && this.failed.length && members.length <= this.size) return route(members, this.size);
      throw err;
    }
  }

  // Only a live, authenticated direct session can hold a seat through a
  // transient socket loss. No signaling is accepted or queued while parked.
  park(key: string) {
    const seat = this.seats.get(key);
    if (!seat?.resumeId || !this.mesh || !seat.membership?.() || !seat.live()) return false;
    seat.parkedUntil = Date.now() + 8000;
    return true;
  }

  private publish(plans: Plan[], removed: number[] = []) {
    const direct = plans.every(p => p.mode === "mesh");
    // Established direct links survive unrelated arrivals. Seat numbers
    // are never recycled. A mixer change invalidates every old group bus.
    const change = !direct || !this.mesh;
    const prepare = change && this.revision > 0 && plans.length > 1 &&
      [...this.seats.values()].every(s => s.handoff);
    if (change) this.revision++;
    this.waiting = prepare ? new Set(plans.map(p => p.id)) : undefined;
    this.mesh = direct;
    const seats = new Map(Array.from(this.seats.values(), seat => [seat.id, seat]));
    for (const plan of plans) {
      const seat = seats.get(plan.id)!;
      seat.desk = plan.mode === "desk";
      seat.weakSamples = 0;
      seat.checks.clear();
      // Only the endpoints of a known failed edge can probe it. Limit the
      // experimental mesh upgrade to rooms that could actually go direct.
      if (!direct && seat.probe && plans.length <= this.size &&
          (!this.preferSmallGroups || plans.length <= 5 || plans.filter(p => p.mode === "desk").length < 2)) {
        for (const edge of this.failed) {
          if (!edge.includes(seat.id)) continue;
          const other = edge[0] === seat.id ? edge[1]! : edge[0]!;
          if (seats.get(other)?.probe) seat.checks.set(other, 0);
        }
      }
      seat.neighbors = new Set([...plan.local, ...plan.buses]);
      // Only identify authenticated neighbors for local, per-link voice protection.
      const users = Object.fromEntries([...seat.neighbors].map(id => [id, seats.get(id)?.userId]));
      if (!direct || !seat.neighbors.has(seat.partner ?? -1)) seat.partner = undefined;
      if (!seat.live() || seat.parkedUntil) continue;
      seat.send({ type: "plan", revision: this.revision, ...plan, users, prepare, removed,
        ...(seat.checks.size && { checks: [...seat.checks.keys()] }),
        ...(seat.partner && { bundlePeer: seat.partner }) });
      if (direct && this.failed.some(edge => edge.includes(seat.id))) {
        seat.send({ type: "unreachable", reason: "请切换网络后重试，或等待另一台参会设备协助。" });
      }
    }
  }

  remove(key?: string) {
    const removed = new Set<number>();
    for (const seat of this.seats.values()) {
      if (key !== seat.key && (seat.parkedUntil
        ? seat.parkedUntil > Date.now() && seat.membership?.() : seat.live())) continue;
      this.seats.delete(seat.key);
      removed.add(seat.id);
    }
    if (!removed.size) return;
    this.failed = this.failed.filter(edge => !edge.some(id => removed.has(id)));
    try { this.publish(this.layout([...this.seats.values()]), [...removed]); }
    catch {
      this.revision++;
      this.waiting = undefined;
      for (const m of this.seats.values()) {
        m.desk = false;
        m.neighbors.clear();
        m.send({ type: "paused", reason: "混音设备不足，等待其他可用设备加入" });
      }
    }
  }

  handle(key: string, data: Packet, send: Seat["send"], live: Seat["live"], userId?: string,
    membership?: () => boolean, pairEligible = false) {
    this.remove();
    if (!live()) return;
    const seat = this.seats.get(key);
    if (data.type === "join" && !seat) {
      const resumeId = membership && userId && typeof data.resumeId === "string" &&
        /^[a-f0-9-]{36}$/i.test(data.resumeId) ? data.resumeId : undefined;
      const existing = userId && [...this.seats.values()].find(s => s.userId === userId && s.parkedUntil);
      if (existing) {
        if (resumeId && existing.resumeId === resumeId && this.mesh && existing.membership?.()) {
          this.seats.delete(existing.key);
          this.seats.set(key, { ...existing, key, send, live, membership, parkedUntil: undefined });
          this.publish(this.layout([...this.seats.values()]));
          return;
        }
        this.remove(existing.key);
      }
      const member: Seat = {
        probe: data.probe === true && data.handoff === true && data.consent === true, checks: new Map(),
        membership, resumeId, bundle: this.preferSmallGroups && data.bundle === true,
        id: ++this.sequence, key, send, live, userId, neighbors: new Set(), handoff: data.handoff === true,
        desk: false, weakSamples: 0,
        health: typeof data.health === "number" && Number.isFinite(data.health) ? Math.max(0, Math.min(70, data.health)) : 0,
        consent: data.consent === true, volunteer: data.consent === true && data.volunteer === true,
      };
      let plans;
      try { plans = this.layout([...this.seats.values(), member]); }
      catch (err) {
        send({ type: "denied", reason: err instanceof Error ? err.message : "无法加入语音" });
        return;
      }
      // Negotiate once on creation. A third arrival never renegotiates
      // a running pair. Legacy clients retain separate video connections.
      if (pairEligible && member.bundle && this.seats.size === 1 && plans.every(p => p.mode === "mesh")) {
        const other = [...this.seats.values()][0]!;
        if (other.bundle && !other.parkedUntil) {
          member.partner = other.id;
          other.partner = member.id;
        }
      }
      this.seats.set(key, member);
      this.publish(plans);
      return;
    }
    if (!seat || seat.parkedUntil || data.revision !== this.revision) return;
    // Coordinate the normal cutover across all live seats. A client has a
    // bounded wait if another device cannot acknowledge the replacement.
    if (data.type === "primed") {
      if (this.waiting?.delete(seat.id) && !this.waiting.size) {
        this.waiting = undefined;
        for (const member of this.seats.values()) member.send({ type: "activate", revision: this.revision });
      }
      return;
    }
    if (data.type === "quality" && typeof data.health === "number" && Number.isFinite(data.health)) {
      seat.health = Math.min(100, Math.max(0, data.health));
      if (seat.desk && !this.waiting) {
        seat.weakSamples = seat.health < 45 ? seat.weakSamples + 1 : 0;
        // Avoid chasing noisy scores or moving an equally weak link.
        if (seat.weakSamples >= 3 && Date.now() - this.lastRebalance >= 30000) {
          seat.weakSamples = 0;
          const members = [...this.seats.values()];
          if (!members.every(m => m.handoff)) return;
          const plans = this.layout(members);
          const desks = plans.filter(p => p.mode === "desk");
          if (desks.some(p => p.id === seat.id) || !desks.some(p =>
            members.some(m => m.id === p.id && !m.desk && m.health >= 70))) return;
          this.lastRebalance = Date.now();
          this.publish(plans);
        }
      }
      return;
    }
    if (typeof data.to !== "number") return;
    const target = [...this.seats.values()].find(s => s.id === data.to);
    if (!target || target.parkedUntil || !target.live()) return;
    if (data.check === true || data.type === "verified") {
      if (this.mesh || this.waiting || !seat.checks.has(target.id) || !target.checks.has(seat.id) ||
          typeof data.generation !== "number" || !Number.isSafeInteger(data.generation) || data.generation < 1) return;
      if (data.type === "verified") {
        if ((seat.checks.get(target.id) ?? 0) > data.generation) return;
        seat.checks.set(target.id, data.generation);
        if (target.checks.get(seat.id) !== data.generation) return;
        this.failed = this.failed.filter(edge => !(edge.includes(seat.id) && edge.includes(target.id)));
        seat.checks.delete(target.id);
        target.checks.delete(seat.id);
        // Keep the current mix until all missing direct edges are usable.
        if (!this.failed.length) this.publish(this.layout([...this.seats.values()]));
      } else if (data.type === "signal") {
        const sdp = data.sdp as {sdp?: unknown; type?: unknown} | undefined;
        const ice = data.ice as {candidate?: unknown} | undefined;
        if (sdp && !ice && typeof sdp.sdp === "string" && /^m=application /m.test(sdp.sdp) &&
            !/^m=(?!application )/im.test(sdp.sdp) && !/\btyp\s+relay\b/i.test(sdp.sdp) &&
            sdp.type === (seat.id < target.id ? "offer" : "answer")) {
          target.send({type:"signal", check:true, revision:this.revision, from:seat.id, generation:data.generation,
            sdp:{type:sdp.type, sdp:sdp.sdp}});
        } else if (ice && !sdp && typeof ice.candidate === "string" && !/\btyp\s+relay\b/i.test(ice.candidate)) {
          target.send({type:"signal", check:true, revision:this.revision, from:seat.id, generation:data.generation, ice});
        }
      }
      return;
    }
    if (!seat.neighbors.has(target.id)) return;
    // A repair can reattach the current sender, never open a device.
    // Do not accept any payload, stale revisions, parked or unrelated seats.
    if (data.type === "refresh-audio") {
      if (!this.mesh || seat.partner !== target.id || target.partner !== seat.id ||
          (seat.lastAudioRefresh !== undefined && Date.now() - seat.lastAudioRefresh < 10000)) return;
      seat.lastAudioRefresh = Date.now();
      target.send({ type: "refresh-audio", from: seat.id, revision: this.revision });
      return;
    }
    if (data.type === "diagnostic") {
      if (seat.lastDiagnostic !== undefined && Date.now() - seat.lastDiagnostic < 3000) return;
      // Treat client observations as untrusted. No free text, addresses,
      // SDP, credentials, meeting identifiers or user identifiers in logs.
      const field = (value:unknown, allowed:string[]) =>
        typeof value === "string" && allowed.includes(value) ? value : "unknown";
      const count = (value:unknown) => typeof value === "number" && Number.isSafeInteger(value)
        ? Math.max(0, Math.min(9999, value)) : 0;
      seat.lastDiagnostic = Date.now();
      console.warn(JSON.stringify({event:"meeting.rtc.path", session_id:this.diagnosticId, revision:this.revision,
        seat:seat.id, peer:target.id, generation:count(data.generation), mesh:this.mesh,
        reason:field(data.reason, ["no_remote_sdp","no_local_candidate","no_remote_candidate","ice_rejected",
          "host_only","no_selected_pair","transport_pending","audio_stalled","negotiation_failed","audio_suspended","recovered",
          "audio_refresh","audio_sender_failed","audio_play_blocked","audio_silent","audio_input_muted","audio_resumed"]),
        ice:field(data.ice, ["new","checking","connected","completed","disconnected","failed","closed"]),
        state:field(data.state, ["new","connecting","connected","disconnected","failed","closed"]),
        gathering:field(data.gathering, ["new","gathering","complete"]),
        local:count(data.local),remote:count(data.remote),stunCode:count(data.stunCode),rejected:count(data.rejected),
        error:field(data.error, ["OperationError","InvalidStateError","TypeError","NotSupportedError","InvalidAccessError","NotAllowedError","AbortError"])}));
      return;
    }
    if (data.type === "retry" && seat.id > target.id) {
      target.send({ type: "retry", from: seat.id, revision: this.revision });
    } else if (data.type === "recovered" && this.mesh) {
      this.failed = this.failed.filter(edge => !(edge.includes(seat.id) && edge.includes(target.id)));
    } else if (data.type === "failed") {
      if (this.failed.some(edge => edge.includes(seat.id) && edge.includes(target.id))) return;
      const failed = [...this.failed, [seat.id, target.id]];
      try {
        const plans = route([...this.seats.values()], this.size, failed);
        this.failed = failed;
        this.publish(plans);
      } catch {
        if (this.mesh) this.failed = failed;
        for (const endpoint of [seat, target]) {
          endpoint.send({ type: "unreachable", reason: "请切换网络后重试，或等待另一台参会设备协助。" });
        }
      }
    } else if (data.type === "signal" && (data.sdp || data.ice)) {
      target.send({ type: "signal", from: seat.id, revision: this.revision, sdp: data.sdp, ice: data.ice,
        ...(Number.isSafeInteger(data.generation) && { generation: data.generation }) });
    }
  }
}
