// Gather only categories. SDP, ICE strings, local addresses and browser error
// messages must never leave the signaling path in a diagnostic.
export function inspectIce(pc) {
  let local = 0, remote = 0, stunCode = 0, rejected = 0;
  // A host address alone is not evidence of NAT (it may be public IPv6).
  const classify = line => /\btyp srflx\b/i.test(line) ? 2
    : /\btyp prflx\b/i.test(line) ? 4
    : /\btyp host\b/i.test(line) ? (line.split(/\s+/)[4]?.includes(":") ? 8 : 1) : 0;
  function candidate(value, incoming = false) {
    if (!value?.candidate) return;
    const kind = classify(value.candidate);
    if (incoming) remote |= kind;
    else local |= kind;
  }
  function snapshot(reason) {
    for (const line of pc.remoteDescription?.sdp?.match(/^a=candidate:.*$/gm) ?? []) remote |= classify(line);
    for (const line of pc.localDescription?.sdp?.match(/^a=candidate:.*$/gm) ?? []) local |= classify(line);
    const ice = pc.iceConnectionState;
    const established = ice === "completed" || ice === "connected";
    const cause = !pc.remoteDescription ? "no_remote_sdp"
      : established ? pc.connectionState && pc.connectionState !== "connected" ? "transport_pending" : "audio_stalled"
      : !local ? "no_local_candidate" : !remote ? "no_remote_candidate"
      : rejected ? "ice_rejected" : (local | remote) === 1 ? "host_only" : "no_selected_pair";
    return {reason:reason ?? cause, ice, state:pc.connectionState, gathering:pc.iceGatheringState,
      local, remote, stunCode, rejected};
  }
  return {snapshot, candidate, reset() { local = remote = stunCode = rejected = 0; },
    reject() { rejected++; }, error(code) { if (Number.isInteger(code)) stunCode = code; }};
}

// The same policy is used by the voice, bundled A/V and visual-only paths.
// Keep one preferred endpoint and vary the remaining STUN lookups on retry.
export function discoveryWindow(servers, attempt) {
  if (servers.length <= 3) return servers;
  const others = servers.slice(1);
  const offset = (attempt * 2) % others.length;
  return [servers[0],others[offset],others[(offset + 1) % others.length]];
}

// A negotiated, empty data channel tests a previously failed edge while a
// working device mix remains audible. It gets no capture or playback access.
// Both seats must independently see a stable channel for this same generation.
export function checkPath({caller, servers, send, queue, wire, live}) {
  let pc, channel, pending, generation = 0, next = 0, stable = 0, confirmed = false;
  let tasks = Promise.resolve(), lastAttempt = -Infinity;
  function close() {
    const old = pc;
    pc = channel = pending = undefined;
    stable = 0;
    confirmed = false;
    old?.close();
  }
  function run(job) {
    tasks = tasks.then(async () => { if (live()) await job(); }).catch(() => close());
  }
  function open(epoch) {
    close();
    generation = epoch;
    const current = pc = new RTCPeerConnection({iceServers:servers(epoch)});
    pending = queue(pc);
    channel = pc.createDataChannel("path", {negotiated:true, id:0});
    current.onicecandidate = ({candidate}) => {
      if (candidate && live() && pc === current) send({type:"signal",check:true,generation:epoch,ice:wire(candidate)});
    };
    return current;
  }
  async function describe(current, offer) {
    const sdp = offer ? await current.createOffer() : await current.createAnswer();
    await current.setLocalDescription(sdp);
    if (live() && current === pc) send({type:"signal",check:true,generation,sdp:pc.localDescription});
  }
  return {
    close,
    tick(now, force = false) {
      if (!live()) return;
      if (channel?.readyState === "open" && ["connected","completed"].includes(pc.iceConnectionState)) {
        stable ||= now;
        if (!confirmed && now - stable >= 3000) {
          confirmed = true;
          send({type:"verified",generation});
        }
        return;
      }
      stable = 0;
      if (!caller || now - lastAttempt < 4000 || (now < next && !force)) return;
      lastAttempt = now;
      next = now + Math.min(60000, 15000 * 2 ** Math.min(2,generation));
      run(() => describe(open(generation + 1),true));
    },
    receive({generation:epoch, sdp, ice}) {
      run(async () => {
        if (!Number.isSafeInteger(epoch) || epoch < 1 || epoch < generation ||
            (caller && epoch !== generation)) return;
        if (!caller && epoch > generation) open(epoch);
        if (!pc) return;
        if (ice) return pending.add(ice,epoch);
        if (!sdp || sdp.type !== (caller ? "answer" : "offer") || pc.remoteDescription ||
            /^m=(?!application )/im.test(sdp.sdp) || /\btyp\s+relay\b/i.test(sdp.sdp)) return;
        const current = pc;
        await current.setRemoteDescription(sdp);
        if (!live() || current !== pc) return;
        await pending.applied(epoch);
        if (!caller) await describe(current,false);
      });
    },
  };
}
