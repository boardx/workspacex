import { expect, it, vi } from "vitest";
import { readNotice, routeShares, shareTicket, type ShareLink } from "@/lib/workspace-messaging/meeting-share-routing";
import { directIceServers } from "@/lib/workspace-messaging/meeting-distributed-voice";

vi.mock("@/lib/workspace-messaging/webrtc-voice-mesh", () => ({
  resolveDefaultIceServers: () => [
    { urls: "turns:test.example.org", username: "ignore" },
    { urls: ["stun:[2001:db8::1]:3478", "stun:[:::1]", "stun:192.0.2.1:3478"] },
    { urls: ["stun:bad:67000", "stun:ok.example.org:3478", "turn:bad.example.org"], credential: "ignore" },
  ],
}));

it("never imports mixed TURN credentials or invalid ports into device meetings", () => {
  expect(directIceServers()).toEqual([
    { urls: "stun:ok.example.org:3478" }, { urls: "stun:[2001:db8::1]:3478" }, { urls: "stun:192.0.2.1:3478" },
  ]);
});

const link = (id: string, volunteer = false): ShareLink => ({
  id, remote: { volunteer }, connected: true, constrained: false,
});
const video = { kind: "video", readyState: "live", muted: false } as MediaStreamTrack;

it("balances ten seats and restores a direct copy if a volunteer disappears", () => {
  const peers = Array.from({ length: 9 }, (_, i) => link(String(i), i < 2));
  const ticket = shareTicket("host");
  const plans = routeShares("host", ticket, false, peers);
  expect(plans.get("0")!.notice.targets).toEqual(["2", "4", "6", "8"]);
  expect(plans.get("1")!.notice.targets).toEqual(["3", "5", "7"]);
  expect(plans.get("2")!.skip).toBe(false);
  peers[2]!.remote = { watching: ticket, via: "0" };
  expect(routeShares("host", ticket, false, peers).get("2")!.skip).toBe(true);
  peers[0]!.connected = false;
  expect(routeShares("host", ticket, false, peers).get("2")!.skip).toBe(false);
  peers[1]!.constrained = true;
  expect(routeShares("host", ticket, false, peers).get("2")!.notice.helper).toBeUndefined();
});

it("forwards only the authorized single hop and never an already forwarded track", () => {
  const ticket = shareTicket("host");
  const source = { ...link("host"), remote: readNotice({ ticket, targets: ["v"] }), forwarded: video };
  const peers: ShareLink[] = [source, link("v"), link("other")];
  const plan = (volunteer = true) => routeShares("h", undefined, volunteer, peers);
  expect(plan().get("v")!.send).toBeUndefined();
  peers[0]!.direct = video;
  expect(plan(false).get("v")!.send).toBeUndefined();
  expect(plan().get("v")!.send).toBe(video);
  expect(plan().get("other")!.send).toBeUndefined();
  peers[0]!.remote = { ticket: shareTicket("wrong"), targets: ["v"] };
  expect(plan().get("v")!.send).toBeUndefined();
});

it("requires a matching live track and drops it on mute, supersession or withdrawal", () => {
  const ticket = shareTicket("host");
  const source = { ...link("host"), remote: { ticket, helper: "h" } };
  const helper: ShareLink = { ...link("h"), remote: { carrying: ticket }, forwarded: video };
  const watch = () => routeShares("viewer", undefined, false, [source, helper]).get("host")!.watch;
  expect(watch()).toBe(video);
  helper.forwarded = { ...video, muted: true };
  expect(watch()).toBeUndefined();
  helper.forwarded = video;
  source.remote.ticket = shareTicket("host");
  expect(watch()).toBeUndefined();
  source.remote.ticket = ticket;
  helper.connected = false;
  expect(watch()).toBeUndefined();
});

it("keeps a viewer when every device assists and prefers the better equipped helper", () => {
  const peers = [link("phone",true),link("desktop",true)];
  peers[0]!.remote = readNotice({volunteer:true,capacity:30});
  peers[1]!.remote = readNotice({volunteer:true,capacity:70});
  const plan = routeShares("host",shareTicket("host"),true,peers);
  expect(plan.get("desktop")?.notice.targets).toEqual(["phone"]);
});

it("camera assistance is one hop and only requested for interrupted direct video", () => {
  const t = shareTicket("a");
  const helper = link("b",true);
  const viewer = link("c",true);
  const plan = () => routeShares("a",t,true,[helper,viewer],"camera");
  expect(plan().get("c")?.notice.helper).toBeUndefined();
  viewer.interrupted = true;
  viewer.connected = false;
  expect(plan().get("c")?.notice.helper).toBe("b");
  const origin = {...link("a"),remote:plan().get("b")!.notice,forwarded:video};
  const forward = (direct?: MediaStreamTrack) =>
    routeShares("b",undefined,true,[{...origin,direct},link("c")],"camera").get("c");
  expect(forward()?.send).toBeUndefined();
  expect(forward(video)?.send).toBe(video);
  viewer.constrained = true;
  expect(plan().get("c")?.notice.helper).toBeUndefined();
});
