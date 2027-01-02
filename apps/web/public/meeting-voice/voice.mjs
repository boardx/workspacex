import { adapt, stunServers, candidateQueue, wireIce } from "./topology.mjs";

export async function prepareDesk(context) {
  const [module] = await Promise.all([
    WebAssembly.compileStreaming(fetch(new URL("./voice.wasm", import.meta.url))),
    context.audioWorklet.addModule(new URL("./processor.mjs", import.meta.url)),
  ]);
  return module;
}

function deskGraph(ctx, plan, module, monitor, error) {
  const locals = plan.local.length + 1, groups = plan.buses.length;
  const node = new AudioWorkletNode(ctx, "wsx-group-mixer", {
    numberOfInputs: locals + groups, numberOfOutputs: locals + 1,
    channelCount: 1, channelCountMode: "explicit", outputChannelCount: Array(locals + 1).fill(1),
    processorOptions: {locals, groups, module},
  });
  node.onprocessorerror = () => error("混音器已停止，请重新入会");
  node.connect(monitor, 0);
  const destinations = new Map();
  for (let i = 1; i <= locals; i++) {
    if (i === locals && !groups) continue;
    const sink = ctx.createMediaStreamDestination();
    sink.channelCount = 1;
    node.connect(sink, i);
    destinations.set(i, sink.stream.getAudioTracks()[0]);
  }
  const order = [plan.id, ...plan.local, ...plan.buses];
  return {
    wire(id, src) { src.connect(node, 0, order.indexOf(id)); },
    track(id) { return destinations.get(Math.min(order.indexOf(id), locals)); },
    close() {
      node.onprocessorerror = null;
      node.port.postMessage("stop");
      node.disconnect();
      for (const track of destinations.values()) track.stop();
    },
  };
}

// Every seat uses the same session code. The caller owns capture and playback.
export function join({context, microphone, monitor, module, consent, token, notify, ended, signaling, stun, discovery, capacity = 60, onVoicePressure, bundle}) {
  // Only the standalone loopback lab creates its own WebSocket. WorkspaceX
  // injects the authenticated seat channel it already owns.
  const socket = signaling ? null : new WebSocket(new URL("/signal", location.href.replace(/^http/, "ws")), token);
  let peers = new Map();
  let resumeId = signaling ? crypto.randomUUID() : undefined;
  let hold, offline = false;
  const source = track => context.createMediaStreamSource(new MediaStream([track]));
  let micSource, bus, previous, deadline, probe, primed, unreachable;
  // A warming graph sends normally but its monitor is silent. Keep at most
  // one audible graph, even during a burst of plan revisions.
  function closeLane(lane) {
    if (!lane) return;
    for (const peer of lane.peers.values()) drop(peer, lane.peers);
    lane.micSource?.disconnect();
    lane.graph?.close();
    lane.bus?.disconnect();
  }
  function activate() {
    clearTimeout(deadline);
    clearTimeout(probe);
    if (plan) plan.prepare = false;
    closeLane(previous);
    previous = undefined;
    if (bus) bus.gain.value = 1;
  }
  function checkReady() {
    if (!plan?.prepare || primed || !peers.size) return;
    clearTimeout(probe);
    const preparing = peers;
    const usable = p => p.pc.connectionState === "connected" &&
      p.track?.readyState === "live" && !p.track.muted;
    if (![...peers.values()].every(usable)) return;
    // Track events can precede actual RTP. Do not require nonzero volume:
    // a muted microphone still sends silence to keep its path ready.
    probe = setTimeout(async () => {
      const ready = await Promise.all([...preparing.values()].map(async p => {
        if (!p.pc.getStats) return usable(p);
        try {
          const stats = await p.pc.getStats();
          return [...stats.values()].some(s => s.type === "inbound-rtp" &&
            (s.kind ?? s.mediaType) === "audio" && s.packetsReceived > 0);
        } catch { return usable(p); }
      }));
      if (closed || peers !== preparing || !plan?.prepare || primed) return;
      if (!ready.every(Boolean) || ![...peers.values()].every(usable)) return checkReady();
      primed = true;
      send({type:"primed"});
    }, 120);
  }
  let plan, graph, closed = false, sampling = false;
  function send(message) {
    if (closed || offline) return;
    const packet = {...message, revision: plan?.revision};
    if (signaling) signaling(packet);
    else if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(packet));
  }
  function status(reason) {
    if (closed) return;
    notify({id: plan?.id, revision: plan?.revision, mode: plan?.mode, count: peers.size, reason: reason ?? unreachable,
      receiving: !reason && !unreachable && plan?.mode === "mesh" && peers.size > 0 &&
        [...peers.values()].every(p => p.receiving && p.connected()),
      connected: [...peers.values()].filter(p => p.pc.connectionState === "connected").length});
  }
  function drop(peer, links = peers) {
    links.delete(peer.id);
    if (peer.track) peer.track.onunmute = null;
    clearTimeout(peer.initial);
    clearTimeout(peer.retry);
    peer.source?.disconnect();
    if (peer.sink) peer.sink.srcObject = null;
    peer.detach?.();
    peer.pc.close();
  }
  function clear(keep = false) {
    clearTimeout(deadline);
    clearTimeout(probe);
    const current = {peers, graph, micSource, bus};
    if (keep && !previous && peers.size) previous = current;
    else closeLane(current);
    if (!keep) { closeLane(previous); previous = undefined; }
    peers = new Map();
    graph = micSource = bus = null;
    unreachable = undefined;
  }
  function stop(reason) {
    if (closed) return;
    closed = true;
    clearTimeout(hold);
    clearInterval(timer);
    clear();
    socket?.close();
    ended(reason);
  }

  function link(id) {
    // Discovery URLs come only from the local application. The loopback
    // harness accepts exactly one validated endpoint and never a URL list.
    const iceServers = signaling && discovery ? discovery.slice(0,3).flatMap(stunServers)
      : stunServers(signaling ? stun : plan.stun);
    const user = plan.users?.[id];
    const combined = !!(bundle && user && plan.bundlePeer === id && plan.mode === "mesh");
    const pc = new RTCPeerConnection({iceServers, ...(combined && {bundlePolicy:"max-bundle"})});
    const candidates = candidateQueue(pc);
    let generation = 0;
    const peer = {id, pc, queue: Promise.resolve(), quality: {}, attempts: 0};
    peers.set(id, peer);
    const alive = () => !closed && peers.get(id) === peer;
    const caller = plan.id < id;
    const signal = data => { if (alive()) send({type: "signal", to: id, generation, ...data}); };
    const track = graph ? graph.track(id) : microphone;
    const sender = pc.addTrack(track, new MediaStream([track]));
    peer.sender = sender;
    if (combined) {
      // The offerer reserves camera, display and two single-hop slots. The
      // answerer uses those same transceivers after applying the offer.
      if (caller) for (let i = 0; i < 4; i++) pc.addTransceiver("video", {direction:"sendrecv"});
      peer.detach = bundle(user, pc);
    }
    const enqueue = job => {
      peer.queue = peer.queue.then(async () => { if (alive()) await job(); })
        .catch(() => { if (alive()) status("音频协商失败，请重新入会"); });
    };
    const offer = restart => enqueue(async () => {
      if (offline) return;
      generation++;
      await pc.setLocalDescription(await pc.createOffer({iceRestart: restart}));
      signal({sdp: pc.localDescription});
    });
    pc.onicecandidate = ({candidate}) => { if (candidate) signal({ice: wireIce(candidate)}); };
    pc.ontrack = ({track}) => {
      if (!alive() || track.kind !== "audio") return;
      peer.source?.disconnect();
      // WebViews may not pull WebRTC audio into Web Audio until a media
      // element consumes the remote track. Keep that sink muted. Only the
      // monitor feeds the speakers and it must never play the stream twice.
      peer.sink ??= new Audio();
      peer.sink.muted = true;
      peer.sink.srcObject = new MediaStream([track]);
      void peer.sink.play().catch(() => {});
      peer.source = source(track);
      if (graph) graph.wire(id, peer.source);
      else peer.source.connect(bus);
      peer.track = track;
      track.onunmute = () => { if (alive()) checkReady(); };
      checkReady();
    };
    // Only one end makes offers. The other end can request an ICE restart
    // after a network change, without disrupting its healthy neighbors.
    const connected = peer.connected = () => (pc.connectionState === "connected" ||
      (!pc.connectionState && ["connected","completed"].includes(pc.iceConnectionState))) &&
      !["disconnected","failed"].includes(pc.iceConnectionState);
    const retry = () => {
      if (!alive() || offline || connected()) return;
      if (peer.attempts++ === 0) {
        offer(true);
        peer.retry = setTimeout(retry, 5000);
      } else if (!peer.reported) {
        peer.reported = true;
        send({type: "failed", to: id});
      }
    };
    peer.recover = (requested = false) => {
      if (!alive() || offline || (!requested && connected()) || (peer.nextRetry ?? 0) > performance.now()) return;
      peer.nextRetry = performance.now() + 4000;
      if (!caller) { send({type:"retry",to:id}); return; }
      clearTimeout(peer.initial);
      clearTimeout(peer.retry);
      peer.attempts = 1;
      offer(true);
      peer.retry = setTimeout(retry, 5000);
    };
    pc.oniceconnectionstatechange = pc.onconnectionstatechange = () => {
      if (!alive()) return;
      if (connected()) {
        checkReady();
        if (peer.reported) {
          peer.reported = false;
          send({type:"recovered", to:id});
        }
        if ([...peers.values()].every(p => p.pc.connectionState === "connected")) unreachable = undefined;
        peer.attempts = 0;
        clearTimeout(peer.retry);
      } else if ([pc.connectionState, pc.iceConnectionState].some(s => ["disconnected", "failed"].includes(s)) && !peer.attempts) {
        clearTimeout(peer.retry);
        peer.retry = setTimeout(caller ? retry : () => peer.recover(), 1500);
      }
      status();
    };
    peer.receive = ({sdp, ice, generation: incoming}) => enqueue(async () => {
      if (incoming !== undefined && (!Number.isSafeInteger(incoming) || incoming < generation)) return;
      if (/\btyp\s+relay\b/i.test(sdp?.sdp ?? "") || /\btyp\s+relay\b/i.test(ice?.candidate ?? "")) return;
      if (sdp) {
        if (sdp.type !== (caller ? "answer" : "offer")) return;
        if (caller && (pc.signalingState !== "have-local-offer" ||
            (incoming !== undefined && incoming !== generation))) return;
        if (!caller && incoming !== undefined && incoming === generation && pc.remoteDescription) return;
        if (!caller) generation = incoming ?? 0;
        await pc.setRemoteDescription(sdp);
        if (!alive()) return;
        await candidates.applied(incoming ?? 0);
        if (!caller) {
          if (combined) {
            for (const slot of pc.getTransceivers()) {
              if (slot.receiver.track.kind === "video") slot.direction = "sendrecv";
            }
          }
          await pc.setLocalDescription(await pc.createAnswer());
          signal({sdp: pc.localDescription});
        }
      } else if (ice) {
        await candidates.add(ice, incoming ?? 0);
      }
    });
    if (caller) {
      // A new mesh seat can receive nine offers at once. Spread ICE gathering
      // by caller rank, without delaying the first link or any mixer links.
      const rank = plan.mode === "mesh" && plan.local.length >= 5
        ? plan.local.filter(other => other < plan.id).length : 0;
      const start = () => {
        if (!alive()) return;
        offer(false);
        peer.retry = setTimeout(retry, 7000);
      };
      if (rank) peer.initial = setTimeout(start, 180 * rank);
      else start();
    }
  }

  function configure(next) {
    if (next.mode !== "mesh" && !consent) throw new Error("未授权分组");
    // Mesh seats keep existing connections. Rebuild group buses together
    // on an epoch change so that an old mix cannot leak into a new group.
    if (plan && next.revision < plan.revision) return;
    clearTimeout(hold);
    const resumed = offline;
    offline = false;
    if (next.mode === "mesh" && plan?.mode === "mesh" && plan.revision === next.revision) {
      if (previous) activate();
      for (const peer of peers.values()) if (!next.local.includes(peer.id)) drop(peer);
    } else {
      clear(next.prepare);
      for (const id of next.removed ?? []) {
        const old = previous?.peers.get(id);
        if (old) drop(old, previous.peers);
      }
      bus = context.createGain();
      bus.gain.value = previous ? 0 : 1;
      bus.connect(monitor);
      primed = false;
      if (next.prepare) {
        // Bound the overlap when one seat can never acknowledge. Only
        // promote a usable local replacement or keep listening on the old one.
        deadline = setTimeout(() => {
          if (primed) activate();
          else {
            clearTimeout(probe);
            status("语音切换尚未完成，请检查网络后重试。");
          }
        }, 13000);
      }
    }
    unreachable = undefined;
    plan = next;
    if (plan.mode === "desk") {
      if (!module) throw new Error("设备未开启混音");
      graph = deskGraph(context, plan, module, bus, stop);
      micSource = source(microphone);
      graph.wire(plan.id, micSource);
    }
    for (const id of [...plan.local, ...plan.buses]) {
      if (!peers.has(id)) link(id);
      else if (resumed && !peers.get(id).connected()) peers.get(id).recover();
    }
    status();
  }

  async function sample(peer) {
    const stats = await peer.pc.getStats();
    let inbound, rtt, remote;
    stats.forEach(s => {
      if (s.type === "remote-inbound-rtp" && s.kind === "audio") remote = s;
      if (s.type === "inbound-rtp" && s.kind === "audio") inbound = s;
      if (s.type === "candidate-pair" && s.nominated) rtt = s.currentRoundTripTime;
    });
    if (peers.get(peer.id) !== peer) return;
    const user = plan?.users?.[peer.id];
    if (user && onVoicePressure) {
      const fresh = remote && remote.timestamp !== peer.feedback;
      if (fresh) peer.feedback = remote.timestamp;
      if (fresh || rtt != null) onVoicePressure(user, Math.max(rtt ?? 0, fresh ? remote.roundTripTime ?? 0 : 0),
        fresh ? remote.fractionLost : undefined);
    }
    const packets = inbound?.packetsReceived ?? 0;
    const receiving = packets > (peer.lastPackets ?? 0);
    peer.lastPackets = packets;
    if (!!peer.receiving !== receiving) {
      peer.receiving = receiving;
      status();
    }
    // ICE can remain connected after a network change even when RTP is
    // black-holed. The source emits digital silence for a muted seat.
    peer.dry = !receiving && peer.connected() && !offline && context.state === "running"
      ? (peer.dry ?? 0) + 1 : 0;
    if (peer.dry >= 3 && (peer.nextProbe ?? 0) <= performance.now()) {
      peer.nextProbe = performance.now() + 15000;
      peer.recover(true);
    }
    if (!inbound) return;
    peer.quality = adapt(peer.quality, {received: inbound.packetsReceived, lost: inbound.packetsLost,
      jitter: inbound.jitter ?? 0, rtt: rtt ?? 0}, plan.mode === "desk");
    const params = peer.sender.getParameters();
    const encoding = params.encodings?.[0];
    if (encoding && (encoding.maxBitrate !== peer.quality.kbps * 1000 || (!peer.basic && encoding.priority !== "high"))) {
      encoding.maxBitrate = peer.quality.kbps * 1000;
      if (!peer.basic) encoding.priority = "high";
      try { await peer.sender.setParameters(params); } catch { peer.basic = true; }
    }
  }
  const timer = setInterval(async () => {
    if (sampling || !peers.size) return;
    sampling = true;
    try {
      // Some browsers do not allow sender rate overrides.
      await Promise.allSettled([...peers.values()].map(sample));
      const scores = [...peers.values()].map(p => p.quality.health).filter(Number.isFinite);
      if (scores.length) send({type: "quality", health: Math.min(...scores) * 0.8 + capacity * 0.2});
    } finally { sampling = false; }
  }, 2000);

  // Only an already established direct path survives a short control outage.
  // Repeated reconnect attempts must not renew the grace period.
  function suspend() {
    if (closed || offline) return;
    offline = true;
    const expire = () => {
      clear();
      plan = null;
      if (signaling) resumeId = crypto.randomUUID();
      status("本机语音连接已暂停，正在重新连接");
    };
    if (plan?.mode === "mesh" && !previous && [...peers.values()].some(p => p.connected())) {
      hold = setTimeout(expire, 8000);
    } else expire();
  }
  function ready() {
    if (closed) return;
    const packet = {type: "join", consent, volunteer: Boolean(module), handoff:true, health:capacity,
      ...(signaling && {resumeId, bundle: !!bundle})};
    if (signaling) signaling(packet);
    else send(packet);
  }
  function receive(msg) {
    if (closed) return;
    if (msg.type === "plan") {
      // A gateway restart may reset the room counter. Drop the stale local
      // graph if this authenticated rejoin got a different seat or revision.
      if (offline && plan && (msg.id !== plan.id || msg.revision !== plan.revision)) {
        clear();
        plan = null;
      }
      try { configure(msg); } catch (err) { stop(err.message); }
    } else if (msg.type === "signal" && plan?.revision === msg.revision) peers.get(msg.from)?.receive(msg);
    else if (msg.type === "activate" && plan?.revision === msg.revision && primed) activate();
    else if (msg.type === "retry" && plan?.revision === msg.revision && plan.id < msg.from) peers.get(msg.from)?.recover(true);
    else if (msg.type === "paused") { clear(); plan = null; status(msg.reason); }
    else if (msg.type === "denied") stop(msg.reason);
    else if (msg.type === "unreachable") {
      unreachable = "本机无法连接。" + msg.reason;
      status();
    }
  }
  if (socket) {
    socket.onopen = ready;
    socket.onmessage = event => receive(JSON.parse(event.data));
    socket.onclose = () => stop("信令已断开，请重新入会");
  }
  function retry() { for (const peer of peers.values()) peer.recover(peer.dry >= 2); }
  return {ready, suspend, receive, retry, leave: () => stop(), mute: muted => { microphone.enabled = !muted; }};
}
