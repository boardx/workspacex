import { adapt, stunServers } from "./topology.mjs";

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
export function join({context, microphone, monitor, module, consent, token, notify, ended, signaling, stun, onVoicePressure}) {
  // Only the standalone loopback lab creates its own WebSocket. WorkspaceX
  // injects the authenticated seat channel it already owns.
  const socket = signaling ? null : new WebSocket(new URL("/signal", location.href.replace(/^http/, "ws")), token);
  const peers = new Map();
  const source = track => context.createMediaStreamSource(new MediaStream([track]));
  const micSource = source(microphone);
  let unreachable;
  let plan, graph, closed = false, sampling = false;
  function send(message) {
    if (closed) return;
    const packet = {...message, revision: plan?.revision};
    if (signaling) signaling(packet);
    else if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(packet));
  }
  function status(reason) {
    if (closed) return;
    notify({id: plan?.id, revision: plan?.revision, mode: plan?.mode, count: peers.size, reason: reason ?? unreachable,
      connected: [...peers.values()].filter(p => p.pc.connectionState === "connected").length});
  }
  function drop(peer) {
    peers.delete(peer.id);
    clearTimeout(peer.initial);
    clearTimeout(peer.retry);
    peer.source?.disconnect();
    if (peer.sink) peer.sink.srcObject = null;
    peer.pc.close();
  }
  function clear() {
    for (const peer of peers.values()) drop(peer);
    micSource.disconnect();
    graph?.close();
    graph = null;
    unreachable = undefined;
  }
  function stop(reason) {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    clear();
    socket?.close();
    ended(reason);
  }

  function link(id) {
    const pc = new RTCPeerConnection({iceServers: stunServers(signaling ? stun : plan.stun)});
    const peer = {id, pc, queue: Promise.resolve(), early: [], quality: {}, attempts: 0};
    peers.set(id, peer);
    const alive = () => !closed && peers.get(id) === peer;
    const caller = plan.id < id;
    const signal = data => { if (alive()) send({type: "signal", to: id, ...data}); };
    const track = graph ? graph.track(id) : microphone;
    const sender = pc.addTrack(track, new MediaStream([track]));
    peer.sender = sender;
    const enqueue = job => {
      peer.queue = peer.queue.then(async () => { if (alive()) await job(); })
        .catch(() => { if (alive()) status("音频协商失败，请重新入会"); });
    };
    const offer = restart => enqueue(async () => {
      await pc.setLocalDescription(await pc.createOffer({iceRestart: restart}));
      signal({sdp: pc.localDescription});
    });
    pc.onicecandidate = ({candidate}) => { if (candidate) signal({ice: candidate}); };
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
      else peer.source.connect(monitor);
    };
    const retry = () => {
      if (!alive() || pc.connectionState === "connected") return;
      if (peer.attempts++ === 0) {
        offer(true);
        peer.retry = setTimeout(retry, 8000);
      } else {
        peer.reported = true;
        send({type: "failed", to: id});
      }
    };
    pc.onconnectionstatechange = () => {
      if (!alive()) return;
      if (pc.connectionState === "connected") {
        if (peer.reported) {
          peer.reported = false;
          send({type:"recovered", to:id});
        }
        if ([...peers.values()].every(p => p.pc.connectionState === "connected")) unreachable = undefined;
        peer.attempts = 0;
        clearTimeout(peer.retry);
      } else if (caller && ["disconnected", "failed"].includes(pc.connectionState) && !peer.attempts) {
        clearTimeout(peer.retry);
        peer.retry = setTimeout(retry, 2000);
      }
      status();
    };
    peer.receive = ({sdp, ice}) => enqueue(async () => {
      if (/\btyp\s+relay\b/i.test(sdp?.sdp ?? "") || /\btyp\s+relay\b/i.test(ice?.candidate ?? "")) return;
      if (sdp) {
        if (sdp.type !== (caller ? "answer" : "offer")) return;
        await pc.setRemoteDescription(sdp);
        for (const c of peer.early.splice(0)) await pc.addIceCandidate(c);
        if (!caller) {
          await pc.setLocalDescription(await pc.createAnswer());
          signal({sdp: pc.localDescription});
        }
      } else if (ice) {
        if (pc.remoteDescription) await pc.addIceCandidate(ice);
        else if (peer.early.length < 64) peer.early.push(ice);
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
        peer.retry = setTimeout(retry, 12000);
      };
      if (rank) peer.initial = setTimeout(start, 180 * rank);
      else start();
    }
  }

  function configure(next) {
    if (next.mode !== "mesh" && !consent) throw new Error("未授权分组");
    // Mesh seats keep existing connections. Rebuild group buses together
    // on an epoch change so that an old mix cannot leak into a new group.
    if (next.mode === "mesh" && plan?.mode === "mesh") {
      for (const peer of peers.values()) if (!next.local.includes(peer.id)) drop(peer);
    } else clear();
    unreachable = undefined;
    plan = next;
    if (plan.mode === "desk") {
      if (!module) throw new Error("设备未开启混音");
      graph = deskGraph(context, plan, module, monitor, stop);
      graph.wire(plan.id, micSource);
    }
    for (const id of [...plan.local, ...plan.buses]) if (!peers.has(id)) link(id);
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
      if (scores.length) send({type: "quality", health: Math.min(...scores)});
    } finally { sampling = false; }
  }, 2000);

  // Media links are scoped to the currently authenticated signaling socket.
  function suspend() {
    if (closed) return;
    clear();
    plan = null;
    status("本机语音连接已暂停，正在重新连接");
  }
  const ready = () => send({type: "join", consent, volunteer: Boolean(module)});
  function receive(msg) {
    if (closed) return;
    if (msg.type === "plan") {
      try { configure(msg); } catch (err) { stop(err.message); }
    } else if (msg.type === "signal" && plan?.revision === msg.revision) peers.get(msg.from)?.receive(msg);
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
  return {ready, suspend, receive, leave: () => stop(), mute: muted => { microphone.enabled = !muted; }};
}
