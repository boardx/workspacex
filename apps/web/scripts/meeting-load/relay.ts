import { spawn, type ChildProcess } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { createSocket, type Socket } from "node:dgram";
import { once } from "node:events";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const loopback = "127.0.0.1";

async function bindLocal() {
  const socket = createSocket("udp4");
  socket.bind(0, loopback);
  await once(socket, "listening");
  return socket;
}

// Probe the actual UDP listener instead of assuming a fixed startup time on CI.
async function waitForTurn(child: ChildProcess, port: number) {
  const probe = await bindLocal();
  const request = Buffer.concat([Buffer.from("000100002112a442", "hex"), randomBytes(12)]);
  let ready = false;
  probe.on("message", (data, from) => {
    if (from.address === loopback && from.port === port && data.length >= 20 &&
        data.readUInt16BE(0) === 0x0101 && data.subarray(4, 20).equals(request.subarray(4))) {
      ready = true;
    }
  });
  try {
    for (let attempt = 0; attempt < 50; attempt++) {
      if (child.exitCode !== null || child.signalCode) throw new Error("coturn exited during startup");
      if (ready) return;
      probe.send(request, port, loopback);
      await sleep(100);
    }
    throw new Error("Local coturn did not respond to STUN");
  } finally {
    probe.close();
  }
}

function delayDownlink(listener: Socket, turnPort: number) {
  const links = new Map<number, Socket>();
  let delay = 0;
  let closed = false;

  // Each browser UDP source needs its own TURN allocation (a distinct 5-tuple).
  function createLink(browserPort: number) {
    const socket = createSocket("udp4");
    const queue: { packet: Buffer; arrived: number; due: number }[] = [];
    let timer: NodeJS.Timeout | undefined;
    function drain() {
      timer = undefined;
      while (!closed && queue.length) {
        const head = queue[0]!;
        const remaining = head.due - performance.now();
        if (remaining > 0) {
          timer = setTimeout(drain, Math.ceil(remaining));
          return;
        }
        queue.shift();
        listener.send(head.packet, browserPort, loopback);
      }
    }
    socket.once("close", () => clearTimeout(timer));
    socket.on("message", (packet, from) => {
      if (closed || from.address !== loopback || from.port !== turnPort) return;
      const previous = queue.at(-1);
      if (!previous && !delay) return listener.send(packet, browserPort, loopback);
      const arrived = performance.now();
      // On recovery, catch up at twice the arrival rate instead of dumping
      // the entire backlog into the browser's UDP buffer in a single burst.
      const earliest = previous ? previous.due + (arrived - previous.arrived) / 2 : arrived;
      queue.push({ packet, arrived, due: Math.max(earliest, arrived + delay) });
      if (!timer) drain();
    });
    socket.bind(0, loopback);
    links.set(browserPort, socket);
    return socket;
  }
  listener.on("message", (packet, from) => {
    if (closed || from.address !== loopback) return;
    const socket = links.get(from.port) ?? createLink(from.port);
    socket.send(packet, turnPort, loopback);
  });
  return {
    setDelay(ms: number) {
      if (!Number.isFinite(ms) || ms < 0 || ms > 10_000) throw new RangeError("Invalid downlink delay");
      delay = ms;
    },
    close() {
      closed = true;
      for (const socket of links.values()) socket.close();
      listener.close();
    },
  };
}

function credentials(port: number, secret: string, transport: "udp" | "tcp" = "udp"): RTCIceServer[] {
  const expiry = Math.floor(Date.now() / 1000) + 1800;
  const username = `${expiry}:${randomBytes(12).toString("hex")}`;
  const credential = createHmac("sha1", secret).update(username).digest("base64");
  return [{ urls: `turn:${loopback}:${port}?transport=${transport}`, username, credential }];
}

/** Ephemeral test-only relay. Caller must await close() in a finally block. */
export async function openRelay({ includeTcp = false } = {}) {
  const reservation = await bindLocal();
  const port = reservation.address().port;
  reservation.close();
  const dir = mkdtempSync(join(tmpdir(), "wsx-turn-load-"));
  const config = join(dir, "turn.conf");
  const secret = randomBytes(32).toString("hex");
  let child: ChildProcess | undefined;
  let proxy: ReturnType<typeof delayDownlink> | undefined;
  const forceStop = () => {
    if (child && child.exitCode === null && !child.signalCode) child.kill("SIGKILL");
    rmSync(dir, { recursive: true, force: true });
  };
  const interrupt = () => process.exit(130);
  const terminate = () => process.exit(143);
  process.once("exit", forceStop);
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", terminate);
  async function stop() {
    proxy?.close();
    if (child?.pid && child.exitCode === null && !child.signalCode) {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      const timer = setTimeout(() => child?.kill("SIGKILL"), 1000);
      try {
        await exited;
      } finally {
        clearTimeout(timer);
      }
    }
    forceStop();
    process.off("exit", forceStop);
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", terminate);
  }
  let closing: Promise<void> | undefined;
  const close = () => closing ??= stop();
  try {
    // Neither the shared secret nor any issued credentials go to argv or logs.
    writeFileSync(config, [
      `listening-ip=${loopback}`, `relay-ip=${loopback}`, `listening-port=${port}`,
      // A TCP client can still request a UDP allocation. Keep peer-side TCP disabled.
      ...(includeTcp ? [] : ["no-tcp"]), "no-tcp-relay", "no-tls", "no-dtls", "no-cli", "no-multicast-peers",
      "relay-threads=1", "realm=only-local.invalid", "fingerprint", "use-auth-secret",
      `static-auth-secret=${secret}`, "allow-loopback-peers", `allowed-peer-ip=${loopback}`,
      "denied-peer-ip=0.0.0.0-127.0.0.0", "denied-peer-ip=127.0.0.2-255.255.255.255",
      "denied-peer-ip=::-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
      `userdb=${join(dir, "turn.db")}`, `pidfile=${join(dir, "turn.pid")}`,
      "log-file=stdout", "simple-log", "",
    ].join("\n"), { mode: 0o600 });
    child = spawn(process.env.TURN_SERVER_BIN || "turnserver", ["-c", config], {
      cwd: dir, stdio: "ignore",
    });
    await once(child, "spawn");
    await waitForTurn(child, port);
    unlinkSync(config);
    const listener = await bindLocal();
    proxy = delayDownlink(listener, port);
    return {
      servers: credentials(port, secret),
      tcpServers: includeTcp ? credentials(port, secret, "tcp") : [],
      delayedServers: credentials(listener.address().port, secret),
      setDelay: proxy.setDelay,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
