// A single optional STUN endpoint. No credentials, embedded URL lists,
// TURN transports or paid relay retries in this transport.
export function stunServers(url) {
  if (!url) return [];
  if (typeof url !== "string" || !/^stun:[a-z0-9.-]+(?::[1-9]\d{0,4})?$/i.test(url)
      || Number(url.split(":")[2]) > 65535) throw new Error("仅支持单个 STUN 地址");
  return [{urls: url}];
}

// Loss is calculated over a sampling interval, not over the entire call.
// Hysteresis prevents one noisy measurement from causing a bitrate swing.
export function adapt(previous, sample, mixed = false) {
  // Only a desk encodes multiple voices into one Opus stream. Keep single
  // microphones at the mesh budget even when they feed a mixing desk.
  const ceiling = mixed ? 48 : 24;
  const {received, lost, jitter, rtt} = sample;
  const total = received + lost - previous.received - previous.lost;
  if (!Number.isFinite(total) || total <= 0 || received < previous.received || lost < previous.lost) {
    return {...sample, kbps: previous.kbps ?? ceiling, streak: 0, health: previous.health ?? 0};
  }
  const loss = (lost - previous.lost) / total;
  const bad = loss > 0.05 || rtt > 0.35 || jitter > 0.06;
  const good = loss < 0.02 && rtt < 0.2 && jitter < 0.03;
  let kbps = previous.kbps;
  let streak = bad ? Math.min(0, previous.streak) - 1 : good ? Math.max(0, previous.streak) + 1 : 0;
  if (streak <= -2) { kbps = kbps > 24 ? 24 : kbps === 24 ? 16 : 12; streak = 0; }
  if (streak >= 4) { kbps = kbps === 12 ? 16 : kbps === 16 ? 24 : ceiling; streak = 0; }
  const health = Math.max(0, 100 - 250 * loss - 100 * jitter - 50 * rtt);
  return {...sample, kbps, streak, health};
}
