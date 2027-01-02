// Single-room loopback harness. Do not expose it as an application API.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { VoiceRoom } from "../../apps/api/src/application/workspace-messaging/meeting-voice-router.ts";
import { stunServers } from "./topology.mjs";

const { WebSocketServer } = createRequire(new URL("../../apps/api/package.json", import.meta.url))("ws");
const files = new Map([
  ["/", "index.html"], ["/voice.mjs", "../../apps/web/public/meeting-voice/voice.mjs"], ["/topology.mjs", "../../apps/web/public/meeting-voice/topology.mjs"],
  ["/paths.mjs", "../../apps/web/public/meeting-voice/paths.mjs"],
  ["/processor.mjs", "../../apps/web/public/meeting-voice/processor.mjs"], ["/app.mjs", "app.mjs"],
  ["/voice.wasm", "target/wasm32-unknown-unknown/release/meeting_voice.wasm"],
]);

export async function listen(size = 10, {origin, stun, preferSmallGroups = false} = {}) {
  const room = new VoiceRoom(size, preferSmallGroups);
  stunServers(stun);
  if (origin && (new URL(origin).protocol !== "https:" || new URL(origin).origin !== origin)) {
    throw new Error("VOICE_ORIGIN 必须是独立的 HTTPS 来源，不能含路径或登录信息");
  }
  const token = randomBytes(24).toString("hex");
  const server = createServer(async (req, res) => {
    const file = files.get(req.url);
    if (!file || req.method !== "GET" || req.headers.host !== address) return res.writeHead(404).end();
    try {
      const data = await readFile(new URL(file, import.meta.url));
      const type = file.endsWith("wasm") ? "application/wasm" :
        file.endsWith("html") ? "text/html; charset=utf-8" : "text/javascript";
      res.writeHead(200, {"Content-Type": type, "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; connect-src 'self' " + socketOrigin + "; frame-ancestors 'none'"});
      res.end(data);
    } catch { res.writeHead(500).end("请先编译 Wasm"); }
  });
  const wss = new WebSocketServer({noServer: true, maxPayload: 16384});
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const base = origin || "http://127.0.0.1:" + server.address().port;
  const address = new URL(base).host;
  const socketOrigin = base.replace(/^http/, "ws");
  server.on("upgrade", (req, socket, head) => {
    if (req.headers.host !== address || req.headers.origin !== base ||
        req.url !== "/signal" || req.headers["sec-websocket-protocol"] !== token) return socket.destroy();
    wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws));
  });

  let sequence = 0;
  wss.on("connection", ws => {
    const key = String(++sequence);
    ws.on("message", (bytes, binary) => {
      if (binary) return ws.close(1003);
      let msg;
      try { msg = JSON.parse(bytes.toString()); } catch { return ws.close(1007); }
      if (!msg || typeof msg !== "object") return;
      room.handle(key, msg, packet => {
        if (ws.readyState !== 1) return;
        ws.send(JSON.stringify({...packet, stun}));
        if (packet.type === "denied") ws.close();
      }, () => ws.readyState === 1);
    });
    ws.on("close", () => room.remove(key));
  });
  return {url: base + "/#" + token, port: server.address().port, close() {
    for (const ws of wss.clients) ws.terminate();
    wss.close();
    server.close();
  }};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const room = await listen(Number(process.argv[2] ?? 10), {
    origin: process.env.VOICE_ORIGIN, stun: process.env.VOICE_STUN,
  });
  if (process.env.VOICE_ORIGIN) console.log("仅监听回环地址，HTTPS 反向代理目标端口", room.port);
  console.log("参与测试的设备打开同一地址，请妥善保管。按 Ctrl+C 停止。\n" + room.url);
}
