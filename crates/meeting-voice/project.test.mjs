// Run with Node 22 from the repository. Exercise the installed web assets,
// the application's meeting media and its real seat-bound WSS protocol.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { require as loadTs } from "tsx/cjs/api";

const root = new URL("../../", import.meta.url);
const web = new URL("apps/web/", root);
const { chromium } = createRequire(new URL("package.json", web))("@playwright/test");
const { build } = createRequire(createRequire(import.meta.url).resolve("tsx"))("esbuild");
const { WorkspacePresenceRegistry } = loadTs("../../apps/api/src/application/workspace-messaging/presence-registry.ts", import.meta.url);
const { attachWorkspaceMessagingGateway } = loadTs("../../apps/api/src/interface/ws/workspace-messaging.gateway.ts", import.meta.url);

const { PGlite } = createRequire(new URL("packages/local-runtime/package.json",root))("@electric-sql/pglite");
const { PgWorkspaceMeetings } = loadTs("../../apps/api/src/infrastructure/workspace-messaging/pg-workspace-meetings.ts",import.meta.url);

// No network or external database. The meeting migrations and their tenant
// policies run as written. Only unrelated tables and the freeze hook are stubs.
async function meetingDb(t, extras) {
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec(`
    CREATE ROLE app_rw;
    CREATE TABLE credentials(user_id text PRIMARY KEY, display_name text, avatar_url text);
    INSERT INTO credentials VALUES ('a','Alice',NULL),('c','Chris',NULL);
    GRANT SELECT ON credentials TO app_rw;
    CREATE TABLE organizations(id text PRIMARY KEY);
    CREATE TABLE workspace_rooms(org_id text,room_id uuid,PRIMARY KEY(org_id,room_id));
    CREATE TABLE workspace_room_members(org_id text,room_id uuid,user_id text,PRIMARY KEY(org_id,room_id,user_id));
    CREATE TABLE org_memberships(user_id text,org_id text,PRIMARY KEY(user_id,org_id));
    CREATE FUNCTION kernel_apply_org_freeze_policies() RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
  `);
  for (const {userId} of extras) await pg.query("INSERT INTO credentials VALUES ($1,$1,NULL)",[userId]);
  for (const file of [
    "20261229010000_workspace_meetings", "20261230010000_workspace_meeting_plans",
    "20261230020000_workspace_instant_meetings","20261230030000_user_meeting_attendance",
    "20261230180000_personal_meeting_plans",
  ]) await pg.exec(await readFile(new URL("apps/api/migrations/" + file + ".sql",root),"utf8"));
  return {withTenant:(org, fn) => pg.transaction(async tx => {
    await tx.query("SET LOCAL ROLE app_rw");
    await tx.query("SELECT set_config('app.current_org',$1,true)",[org]);
    return fn(tx);
  })};
}

const scenarios = [{visuals:true,pair:true,isolate:true},{visuals:true,pair:true},{visuals:false},{visuals:true},{visuals:true,isolate:true}];
if (process.env.MEETING_TEN === "1") scenarios.push({visuals:true,ten:true});
for (const {visuals,ten,isolate,pair} of scenarios) test(
  pair && isolate ? "a failed pair automatically restores voice and both video tracks without a click" :
  pair ? "two seats bundle voice, camera and screen through a temporary socket loss" :
  isolate ? "three devices carry speech, screen and camera when one pair has no candidates" :
  ten ? "ten-seat presentation with voice, screen and camera" : "WorkspaceX seats receive real " + (visuals ? "speech, screen and camera" : "audio") + " without a relay", async t => {
  const presence = new WorkspacePresenceRegistry();
  const extras = Array.from({length:ten ? 7 : 0},(_,i)=>({userId:"viewer"+i,orgId:"outside"}));
  const db = await meetingDb(t,extras);
  const meetings = new PgWorkspaceMeetings(db,presence);
  const org = "voice-test";
  const host = {userId:"a",orgId:org};
  const other = {userId:"c",orgId:"outside"};
  const policy = {mode:visuals ? "video" : "audio",record:false,distributedVoice:true};
  const live = await meetings.startInstantMeeting(host,{...policy,title:"Voice"});
  const id = live.huddleId;
  const guest = await meetings.createMeetingGuest("loopback",{huddleId:id});
  const admission = {roomId:id,expectedId:id,mode:"audio",record:false};
  await assert.rejects(meetings.startOrJoinHuddle(other,admission),/ROOM_NOT_FOUND/);
  const actor = presence.temporaryGuests.resolve(guest.token,"join",id);
  assert.ok(actor);
  await meetings.startOrJoinHuddle(actor,{...admission,...policy});
  await assert.rejects(meetings.startOrJoinHuddle(other,{...admission,...policy,mode:visuals?"audio":"video"}),/ROOM_NOT_FOUND/);
  let session = pair ? presence.findMeeting(id).session : await meetings.startOrJoinHuddle(other,{...admission,...policy});
  for (const extra of extras) session = await meetings.startOrJoinHuddle(extra,{...admission,...policy});
  const names = session.participants.map(p => p.userId);
  assert.deepEqual(names,["a",guest.userId,...(pair ? [] : ["c"]),...extras.map(p=>p.userId)]);
  await assert.rejects(meetings.meetingIceServers(host,{huddleId:id,joinedAt:session.participants[0].joinedAt}),/ROOM_NOT_FOUND/);
  if (visuals) {
    const changed = await meetings.updateHuddleParticipant(actor,{roomId:id,expectedId:id,cameraOn:true,screenSharing:true});
    assert.ok(changed.participants.find(p=>p.userId === guest.userId)?.screenSharing);
    await meetings.updateHuddleParticipant(actor,{roomId:id,expectedId:id,cameraOn:false,screenSharing:false});
  }
  for (const flag of visuals ? ["record"] : ["record","cameraOn","screenSharing"]) {
    await assert.rejects(meetings.updateHuddleParticipant(host,{roomId:id,expectedId:id,[flag]:true}),/FORBIDDEN/);
  }
  const rows = tenant => db.withTenant(tenant,async tx =>
    (await tx.query("SELECT recording_allowed FROM workspace_meeting_participants")).rows);
  assert.deepEqual(await rows(org),names.map(()=>({recording_allowed:false})));
  assert.deepEqual(await rows("outside"),[]);
  const files = new Map([["/",["text/html","<!doctype html><title>Voice transport test</title>"]]]);
  for (const name of ["voice.wasm","topology.mjs","paths.mjs","voice.mjs","processor.mjs"]) {
    const asset = await readFile(new URL("public/meeting-voice/" + name,web));
    files.set("/meeting-voice/" + name,[name.endsWith(".wasm") ? "application/wasm" : "text/javascript",asset]);
  }
  const http = createServer((req,res) => {
    const file = files.get(req.url);
    if (!file) return res.writeHead(404).end();
    res.writeHead(200,{"Content-Type":file[0]}).end(file[1]);
  });
  const wss = attachWorkspaceMessagingGateway(http,{
    presence,
    principals:{resolve:async headers => {
      const userId = headers.authorization?.replace(/^Bearer /,"");
      return userId === host.userId ? host : userId === other.userId ? other : extras.find(p=>p.userId===userId) ?? null;
    }},
    db,
  });
  await new Promise(resolve => http.listen(0,"127.0.0.1",resolve));
  t.after(() => {
    presence.endHuddle(org,id);
    for (const ws of wss.clients) ws.terminate();
    wss.close();
    http.close();
  });
  const base = "http://127.0.0.1:" + http.address().port;
  const compiled = await build({
    absWorkingDir:fileURLToPath(web),
    jsx:"automatic",loader:{".css":"empty"},
    stdin:{contents:`
      import { createRoot } from "react-dom/client";
      import { createElement } from "react";
      import { Lobby } from "./components/workspace-messaging/meeting/lobby";
      export function renderLobby(meeting) {
        const root = createRoot(document.body.appendChild(document.createElement("main")));
        root.render(createElement(Lobby,{
          name:"Test", ready:true, close:()=>{},
          intent:meeting ? {roomId:meeting.huddleId,expectedId:meeting.huddleId,
            distributedVoice:meeting.distributedVoice,name:meeting.title,mode:meeting.mode}
            : {roomId:"",name:"Test",mode:"video"},
          guestLogin:meeting ? "/login" : undefined,
          join:async (stream,title,record,mirror,intent) => {
            window.entry = {record,voice:intent.distributedVoice,desk:intent.voiceDesk};
            root.unmount();
          },
        }));
      }
      export {MeetingMedia} from "./lib/workspace-messaging/meeting-media";
      export {WorkspaceYjsClient} from "./lib/workspace-messaging/yjs-client";
    `,resolveDir:fileURLToPath(web)},
    banner:{js:"globalThis.process = { env:{} };"},
    define:{"process.env.NEXT_PUBLIC_API_WS_URL":JSON.stringify(base),
      "process.env.NEXT_PUBLIC_API_URL":JSON.stringify(base),
      "process.env.NEXT_PUBLIC_WEBRTC_ICE_SERVERS":JSON.stringify('[{"urls":"turn:invalid.example"}]'),
      "process.env.NODE_ENV":'"production"'},
    platform:"browser",format:"esm",bundle:true,write:false,logLevel:"silent",
  });
  files.set("/client.mjs",["text/javascript",compiled.outputFiles[0].contents]);
  const browser = await chromium.launch({args:["--autoplay-policy=no-user-gesture-required","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
  t.after(() => browser.close());
  const pages = [];
  const errors = [], traces = [];
  for (const [index,name] of names.entries()) {
    const page = await browser.newPage();
    page.on("pageerror", err => errors.push(String(err)));
    page.on("console", entry => {
      if (entry.text().startsWith("[meeting.rtc]")) traces.push(entry.text());
    });
    if (pair && index === 1) await page.addInitScript(() => {
      // Exercise both the mobile output path and the single-output fallback
      // with a real Chromium audio element. This is not WebKit validation.
      Object.defineProperty(navigator,"userAgent",{value:"iPhone"});
      const Native = window.Audio;
      window.Audio = class extends Native {
        constructor() { super(); window.nativeSink = this; }
      };
    });
    await page.goto(base);
    page.setDefaultTimeout(7000);
    if (index < 2) {
      await page.evaluate(async meeting => (await import("/client.mjs")).renderLobby(meeting),
        index === 1 ? guest.meeting : null);
      if (!index) {
        if (!visuals) await page.getByTestId("quick-audio").click();
        const useVoice = page.getByTestId("lobby-distributed-voice");
        assert.equal(await useVoice.isChecked(),false);
        await useVoice.check();
      }
      assert.equal(await page.getByTestId("join-meeting").isEnabled(),true);
      assert.equal(await page.getByTestId("voice-consent").count(),0);
      const assist = page.getByTestId("voice-volunteer");
      assert.equal(await assist.isChecked(),true);
      if (index) await assist.uncheck();
      assert.equal(await page.getByTestId("lobby-cam").count(),Number(visuals));
      await page.getByTestId("join-meeting").click();
      await page.waitForFunction(()=>window.entry);
      assert.deepEqual(await page.evaluate(()=>window.entry),{record:false,voice:true,desk:!index});
    }
    await page.evaluate(async ({id,name,token,names,index,joinedAt,visuals,isolate}) => {
      const {MeetingMedia,WorkspaceYjsClient} = await import("/client.mjs");
      const client = window.client = new WorkspaceYjsClient(token);
      // Keep the real application signaling and media. Simulate two networks
      // with no usable route between host and guest in either direction.
      const send = client.sendHuddleSignal.bind(client);
      window.filtered = 0;
      window.restoreRoute = () => { isolate = false; };
      client.sendHuddleSignal = (room,kind,data,target) => {
        if(isolate && index < 2 && kind === "media") {
          if(data.packet?.type === "signal" && data.packet.to <= 2) {
            if(data.packet.ice){window.filtered++;return;}
            if(data.packet.sdp) data.packet.sdp={type:data.packet.sdp.type,sdp:data.packet.sdp.sdp.replace(/^a=candidate:.*\r?\n/gm,"")};
          }
          if(data.directVideo && target === names[1-index]) {
            if(data.action==="ice"){window.filtered++;return;}
            if(data.sdp)data.sdp=data.sdp.replace(/^a=candidate:.*\r?\n/gm,"");
          }
        }
        if (window.blockProbe && data.packet?.check) return;
        if (window.omitVisualState && data.directVideo) return;
        send(room,kind,data,target);
      };
      window.pcs = [];
      window.turn = 0;
      const Native = RTCPeerConnection;
      window.RTCPeerConnection = class extends Native {
        constructor(config) {
          super(config);
          if (config.iceServers.some(s => /turn/i.test(String(s.urls)))) window.turn++;
          window.pcs.push(this);
          if (names.length===10 && !index) {
            // Keep only recent aggregate transport readings, never addresses or SDP.
            this.history = [];
            const read = this.getStats.bind(this);
            this.getStats = async (...args) => {
              const report = await read(...args);
              const stats = [...report.values()];
              const pair = stats.find(s=>s.type==="candidate-pair" && s.nominated);
              this.history.push({rate:pair?.availableOutgoingBitrate,rtt:pair?.currentRoundTripTime,
                sent:stats.filter(s=>s.type==="outbound-rtp").map(s=>[s.qualityLimitationReason,s.framesPerSecond,s.targetBitrate]),
                feedback:stats.filter(s=>s.type==="remote-inbound-rtp").map(s=>[s.fractionLost,s.roundTripTime])});
              if (this.history.length>6) this.history.shift();
              return report;
            };
          }
        }
      };
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function(to,...rest) {
        if (to instanceof AudioDestinationNode && this instanceof AnalyserNode) {
          if (!window.meter) window.meter = this.context.createAnalyser();
          connect.call(this,window.meter,rest[0] ?? 0);
        }
        return connect.call(this,to,...rest);
      };
      window.power = () => {
        if (!window.meter) return 0;
        const samples = new Float32Array(window.meter.fftSize);
        window.meter.getFloatTimeDomainData(samples);
        return Math.max(...samples.map(Math.abs));
      };
      const media = window.media = new MeetingMedia({
        voiceSeat:{joinedAt,volunteer:!!isolate || names.length===10 || index === 2,visuals},client,selfId:name,meetingId:id,roomId:id,
        iceServers:async () => {window.turn++;return [];},
        onChange:s => {
          window.state = s;
          // As in Stage, the element follows the active stream when a
          // volunteer takes over or the presentation returns to direct.
          const camera = s.remote.get("a");
          if (camera && window.cameraView && window.cameraView.srcObject !== camera) {
            window.cameraView.srcObject = camera;
            void window.cameraView.play().catch(()=>{});
          }
          const slide = s.remoteScreens?.get("a");
          if (slide && window.slideView && window.slideView.srcObject !== slide) {
            window.slideView.srcObject = slide;
            void window.slideView.play().catch(()=>{});
          }
        },
      });
      await new Promise((resolve,reject) => {
        const timeout = setTimeout(()=>reject(new Error("Gateway handshake timed out")),5000);
        client.onState(s => {
          if (s !== "connected") return;
          clearTimeout(timeout);
          client.meetingAttendance(id,id,joinedAt,"attach");
          resolve();
        });
        client.connect();
      });
      await media.start(new MediaStream(),names);
    }, {id,name,visuals,isolate,token:index === 1 ? guest.token : name,names,index,joinedAt:session.participants[index].joinedAt});
    pages.push(page);
  }
  const wait = (page,fn) => page.waitForFunction(fn,null,{timeout:23000,polling:120});
  try {
    if (pair && isolate) {
      await Promise.all(pages.map(p=>wait(p,()=>window.filtered>0 && !!window.state.voiceStatus?.error)));
      await Promise.all(pages.map(p=>p.evaluate(()=>window.restoreRoute())));
      assert.ok(traces.length);
      await Promise.all(pages.map(p=>wait(p,()=>window.state.voiceStatus?.receiving)));
    }
    if (pair) await checkPair(pages,wait);
    else if (ten) await checkTen(pages,wait);
    else if (isolate) await checkIsolated(pages,wait);
    else await checkThree(pages,wait,visuals);
    for (const page of pages) {
      assert.deepEqual(await page.evaluate(() => {
        window.media.dispose();
        window.client.dispose();
        return [window.turn,window.pcs.every(pc=>pc.connectionState === "closed")];
      }),[0,true]);
    }
    assert.deepEqual(errors,[]);
  } catch (err) {
    console.error(errors,await Promise.all(pages.map(p => p.evaluate(() => ({
      routes:JSON.stringify([...window.media.peers.values()].map(p=>[p.id,p.route?.skip,!!p.route?.watch,!!p.route?.send])),
      camera:window.cameraView?.videoWidth, slide:window.slideView?.videoWidth,
      paused:window.state?.pausedVisuals?.get("a"),
      cameraActive:window.cameraView?.srcObject === window.state.remote.get("a"),
      slideActive:window.slideView?.srcObject === window.state.remoteScreens?.get("a"),
      times:[window.cameraView?.currentTime,window.slideView?.currentTime],
      frames:[window.cameraView,window.slideView].map(v=>v?.getVideoPlaybackQuality().totalVideoFrames),
      voice:window.state?.voiceStatus,pcs:window.pcs.map(p=>p.connectionState),power:window.power(),
    })))));
    throw err;
  }
});

async function checkPair([host,guest],wait) {
  await Promise.all([host,guest].map(p=>p.evaluate(()=>window.media.setMic(true))));
  await wait(guest,()=>window.nativeSink && !window.nativeSink.muted &&
    !window.nativeSink.paused && window.nativeSink.currentTime>0.2);
  assert.equal(await guest.evaluate(()=>window.power()),0);
  await guest.evaluate(()=>window.nativeSink.pause());
  await wait(guest,()=>window.nativeSink.muted);
  for (const p of [host,guest]) await wait(p,()=>window.power()>0.003);
  // Drop the separate video flags during a rejoin. Only the authenticated
  // roster and the camera/display slots on the working pair remain.
  await host.evaluate(()=>{window.omitVisualState=true;});
  await guest.evaluate(()=>{
    window.roster = on => window.media.syncPeers(["a"],on ? ["a"] : [],
      [{userId:"a",muted:false,cameraOn:on,screenSharing:on}]);
    window.roster(true);
  });
  await startPresentation(host,[guest],wait);
  await guest.evaluate(()=>window.roster(false));
  assert.equal(await guest.evaluate(()=>!!(window.state.remote.get("a")?.getVideoTracks().length ||
    window.state.remoteScreens?.has("a"))),false);
  await host.evaluate(()=>{window.omitVisualState=false;});
  await guest.evaluate(()=>{window.roster(true); window.media.requestVideoState("a");});
  await wait(guest,()=>window.state.remote.get("a")?.getVideoTracks().length &&
    window.state.remoteScreens?.has("a"));
  // Drop audio at the actual sender, retaining both working video tracks.
  // Sender recovery must leave the selected transport and user mute intact.
  await host.evaluate(async ()=>{
    window.audioSender = window.pcs[0].getSenders().find(s=>s.track?.kind==="audio");
    window.localIce = window.pcs[0].localDescription.sdp.match(/a=ice-ufrag:.*/)[0];
    await window.audioSender.replaceTrack(null);
  });
  await wait(host,()=>window.audioSender.track === window.state.local.getAudioTracks()[0]);
  await wait(guest,()=>window.power()>0.003);
  assert.ok(await host.evaluate(()=>window.pcs[0].localDescription.sdp.includes(window.localIce)));
  await host.evaluate(()=>window.media.setMic(false));
  await wait(host,()=>window.audioSender.track?.readyState==="live" && !window.state.mic);
  await host.evaluate(()=>window.media.setMic(true));
  await wait(host,()=>window.audioSender.track===window.state.local.getAudioTracks()[0]);
  const sample = p=>p.evaluate(async ()=>{
    const pc=window.pcs[0];
    const stats=[...(await pc.getStats()).values()].filter(s=>s.type==="inbound-rtp");
    return {
      total:window.pcs.length, connected:pc.connectionState,
      transports:new Set(stats.map(s=>s.transportId)).size,
      audio:stats.find(s=>s.kind==="audio")?.packetsReceived,
      video:stats.filter(s=>s.kind==="video").map(s=>s.framesDecoded),
    };
  });
  const before=await sample(guest);
  assert.equal(before.total,1);
  assert.equal(before.transports,1);
  assert.equal(before.video.length,2);
  await guest.evaluate(()=>window.client.ws.close());
  await wait(guest,()=>window.client.connectionState!=="connected");
  await wait(guest,()=>window.client.connectionState==="connected");
  await guest.waitForTimeout(1300);
  const after=await sample(guest);
  assert.equal(after.total,1);
  assert.equal(after.connected,"connected");
  assert.ok(after.audio>before.audio && after.video.length===2 && after.video.every((v,i)=>v>before.video[i]));
  for (const p of [host,guest]) await wait(p,()=>window.power()>0.003 && window.pcs.length===1);
}

async function checkIsolated([host, guest, helper],wait) {
  await host.evaluate(()=>window.media.setMic(true));
  await Promise.all([guest,helper].map(p=>wait(p,()=>window.power()>0.003)));
  await startPresentation(host,[guest,helper],wait);
  assert.equal(await helper.evaluate(()=>window.state.voiceStatus.role),"desk");
  // Cross the direct retry deadline. Both distinct decoders must continue
  // presenting new frames while the direct PC has no candidate pair.
  let last = [0,0];
  for (let i=0;i<4;i++) {
    await guest.waitForTimeout(3000);
    await wait(guest,()=>window.power()>0.003);
    const sample = await guest.evaluate(()=>{
      const peer = window.media.peers.get("a");
      return {
        filtered:window.filtered, direct:peer.pc?.connectionState,
        via:!!peer.route?.watch && !!peer.cameraRoute?.watch,
        frames:[window.slideView,window.cameraView].map(v=>v.getVideoPlaybackQuality().totalVideoFrames),
      };
    });
    assert.ok(sample.filtered>0 && sample.direct!=="connected" && sample.via, JSON.stringify(sample));
    assert.ok(sample.frames.every((n,i)=>n>last[i]), JSON.stringify(sample));
    last = sample.frames;
  }
  // No user retry and no synthetic "online" event. While the same speaker
  // keeps talking, restore the route and require a verified mesh handoff.
  await Promise.all([host,guest].map(p=>p.evaluate(()=>window.restoreRoute())));
  await guest.waitForFunction(()=>window.state.voiceStatus?.role === "mesh" &&
    window.state.voiceStatus.receiving && window.power()>0.003,null,{timeout:62000});
  await wait(guest,()=>{
    const peer=window.media.peers.get("a");
    return peer.pc?.connectionState==="connected" && !peer.cameraRoute?.watch &&
      !peer.route?.watch && window.cameraView?.srcObject === window.state.remote.get("a") &&
      window.slideView?.srcObject === window.state.remoteScreens.get("a") &&
      window.cameraView?.videoWidth>0 && window.slideView?.videoWidth>0;
  });
  const frames = () => guest.evaluate(()=>[window.cameraView,window.slideView].map(v=>v.getVideoPlaybackQuality().totalVideoFrames));
  const base=await frames();
  await guest.waitForTimeout(1600);
  assert.ok((await frames()).every((n,i)=>n>base[i]));
  await wait(guest,()=>window.power()>0.003);
}

async function checkThree(pages,wait,visuals) {
    await Promise.all(pages.map(p => wait(p,() => window.state.voiceStatus?.role === "mesh" &&
      window.pcs.length === 2 && window.pcs.every(pc=>pc.connectionState === "connected"))));
    await pages[0].evaluate(() => window.media.setMic(true));
    await Promise.all(pages.slice(1).map(p=>wait(p,()=>window.power() > 0.003)));
    await Promise.all(pages.slice(1).map(p=>wait(p,()=>window.media.remoteSpeechLevel() > 0)));
    if (visuals) await checkVisuals(pages,wait);
    await pages[0].evaluate(() => {
      // Hold the failing edge until the grouped socket is disconnected.
      // A working V3 probe can otherwise restore mesh before this assertion.
      // checkIsolated exercises the complementary automatic recovery case.
      window.blockProbe = true;
      const failed = window.pcs.find(pc=>pc.getSenders().some(s=>s.track?.kind==="audio"));
      Object.defineProperty(failed,"connectionState",{get:()=>failed.signalingState === "closed" ? "closed" : "failed"});
      failed.dispatchEvent(new Event("connectionstatechange"));
    });
    await wait(pages[2],()=>window.state.voiceStatus?.role === "desk");
    await wait(pages[1],()=>window.state.voiceStatus?.role === "leaf" && window.power() > 0.003);
    await pages[0].evaluate(() => window.media.setMic(false));
    await Promise.all(pages.slice(1).map(p=>wait(p,()=>window.power() < 0.0001)));
    await Promise.all(pages.slice(1).map(p=>wait(p,()=>window.media.remoteSpeechLevel() === 0)));
    await pages[1].evaluate(() => window.media.setMic(true));
    await wait(pages[0],()=>window.power() > 0.003);
    // A new socket must reattach its own seat before negotiating fresh audio.
    assert.equal(await pages[0].evaluate(() => {
      if (window.state.voiceStatus?.role !== "leaf") throw Error("Expected an active group before reconnect");
      window.blockProbe = false;
      window.client.reconnectNow();
      return window.pcs.filter(pc=>pc.getTransceivers().some(t=>t.receiver.track.kind==="audio")).every(pc => pc.connectionState === "closed");
    }), true);
    await wait(pages[0],()=>window.state.voiceStatus?.role === "mesh" &&
      window.pcs.filter(pc=>pc.connectionState === "connected").length === 2 && window.power() > 0.003);
}

async function startPresentation(host,viewers,wait) {
  await host.evaluate(async () => {
    // A moving slide with a known color, no desktop access or system audio.
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 360;
    const paint = canvas.getContext("2d");
    window.paint = setInterval(() => {
      paint.fillStyle = "#ed1111";
      paint.fillRect(0,0,640,360);
      paint.fillStyle = "#fff";
      paint.fillRect(performance.now()%580,20,40,50);
    },60);
    navigator.mediaDevices.getDisplayMedia = async constraints => {
      if (constraints.audio !== false) throw Error("system sound requested");
      return canvas.captureStream(15);
    };
    await window.media.setCamera(true);
    await window.media.setShare(true);
  });
  await Promise.all(viewers.map(async viewer => {
    await wait(viewer,()=>window.state.remoteScreens?.get("a")?.getVideoTracks().length &&
        window.state.remote.get("a")?.getVideoTracks().length);
    await viewer.evaluate(async () => {
      const play = async stream => {
        if (stream.getAudioTracks().length) throw Error("duplicate audio");
        const el = document.body.appendChild(document.createElement("video"));
        el.muted = true;
        el.srcObject = stream;
        await el.play();
        return el;
      };
      window.cameraView = await play(window.state.remote.get("a"));
      window.slideView = await play(window.state.remoteScreens.get("a"));
    });
    await wait(viewer,()=>{
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(window.slideView,0,0,100,100);
      const [r,g,b] = ctx.getImageData(50,50,1,1).data;
      return r>160 && g<80 && b<80 && window.cameraView.videoWidth>0 &&
        window.cameraView.currentTime>0.25 && window.slideView.currentTime>0.25 && window.power()>0.003;
    });
  }));
}

async function checkVisuals([host,guest,other],wait) {
  await startPresentation(host,[guest,other],wait);
  // The volunteer forwards the presentation only. Wait for live decoding
  // before suppressing the publisher's redundant copy to the guest.
  await wait(host,()=>[...window.media.peers.values()].some(p=>p.route?.skip &&
    !p.pc.getTransceivers()[1].sender.track));
  await wait(guest,()=>!!window.media.peers.get("a")?.route?.watch);
  await wait(guest,()=>window.slideView.srcObject === window.state.remoteScreens.get("a") &&
    window.slideView.videoWidth > 0 && window.slideView.currentTime>0.25 && window.power()>0.003);
  // A broken viewer edge may reuse the helper for a separate camera track.
  // Keep the same real decoder and ensure the screen is not mislabelled as a camera.
  await guest.evaluate(() => {
    const pc = window.media.peers.get("a").pc;
    Object.defineProperty(pc,"connectionState",{get:()=>"failed",configurable:true});
    pc.dispatchEvent(new Event("connectionstatechange"));
    window.resumeVideo = () => {
      delete pc.connectionState;
      pc.dispatchEvent(new Event("connectionstatechange"));
    };
  });
  await wait(guest,()=>!!window.media.peers.get("a").cameraRoute?.watch);
  await guest.evaluate(async () => {
    const peer = window.media.peers.get("a");
    const camera = window.state.remote.get("a");
    if (camera.getVideoTracks()[0] !== peer.cameraRoute.watch ||
        peer.cameraRoute.watch === peer.route.watch) throw Error("wrong camera route");
    window.cameraView.srcObject = camera;
    await window.cameraView.play();
  });
  await wait(guest,()=>window.cameraView.videoWidth && window.cameraView.currentTime>0.2 &&
    window.slideView.videoWidth && window.power()>0.003);
  // Cross the automatic direct retry deadline while the backup is live.
  await guest.waitForTimeout(4500);
  await wait(guest,()=>!!window.media.peers.get("a").cameraRoute?.watch && window.cameraView.currentTime>4);
  await guest.evaluate(()=>window.resumeVideo());
  await wait(guest,()=>!window.media.peers.get("a").cameraRoute?.watch &&
    !window.state.remote.get("a").getVideoTracks()[0].muted);
  await guest.evaluate(async ()=>{
    window.cameraView.srcObject = window.state.remote.get("a");
    await window.cameraView.play();
  });
  // Lose the assisting visual connection. Audio travels on a separate PC.
  await other.evaluate(()=>{
    const peer = [...window.media.peers.values()].find(p=>p.id!=="a");
    const pc = peer.pc;
    Object.defineProperty(pc,"connectionState",{get:()=>pc.signalingState === "closed" ? "closed" : "failed"});
    pc.dispatchEvent(new Event("connectionstatechange"));
  });
  await wait(guest,()=>!window.media.peers.get("a")?.route?.watch &&
    !window.state.remoteScreens.get("a")?.getVideoTracks()[0].muted && window.power()>0.003);
  await wait(host,()=>[...window.media.peers.values()].every(p=>p.pc.getTransceivers()[1].sender.track));
  await guest.evaluate(()=>window.media.setCameraVisible("a",false));
  await wait(guest,()=>window.state.pausedVisuals?.get("a")?.camera && window.power()>0.003);
  assert.equal(await other.evaluate(()=>window.state.pausedVisuals.has("a")),false);
  await guest.evaluate(()=>window.media.setCameraVisible("a",true));
  await wait(guest,()=>!window.state.pausedVisuals.has("a") && window.power()>0.003);
  // Keep real media and ICE. Inject constrained bandwidth readings into
  // just one sender. Require independent suspension and ordered recovery.
  await host.evaluate(()=>{
    const peer = [...window.media.peers.values()].find(p=>p.id!=="c");
    const pc = peer.pc;
    const stats = pc.getStats.bind(pc);
    let rate = 100_000;
    window.goodStats = ()=>{ rate = 4_000_000; };
    window.restoreStats = ()=>{ pc.getStats = stats; };
    pc.getStats = async () => new Map([
      ["active",{type:"candidate-pair",nominated:true,state:"succeeded",currentRoundTripTime:0.04,
        availableOutgoingBitrate:rate}],
    ]);
  });
  await wait(guest,()=>window.state.pausedVisuals.get("a")?.camera && !window.state.pausedVisuals.get("a")?.screen);
  await wait(guest,()=>window.state.pausedVisuals.get("a")?.screen && window.power()>0.003);
  assert.equal(await other.evaluate(()=>window.state.pausedVisuals.has("a")),false);
  await host.evaluate(()=>window.goodStats());
  await wait(guest,()=>window.state.pausedVisuals.get("a")?.camera && !window.state.pausedVisuals.get("a")?.screen);
  await wait(guest,()=>!window.state.pausedVisuals.has("a") && window.power()>0.003);
  await host.evaluate(()=>window.restoreStats());
  await wait(guest,()=>window.state.remoteScreens.get("a")?.getVideoTracks().some(t=>!t.muted)
    && window.state.remote.get("a")?.getVideoTracks().some(t=>!t.muted) && window.power()>0.003);
  await host.evaluate(async ()=>{
    await window.media.setShare(false);
    clearInterval(window.paint);
    await window.media.setCamera(false);
  });
  for (const viewer of [guest,other]) await wait(viewer,()=>!window.state.remoteScreens?.has("a") &&
    !window.state.remote.get("a")?.getVideoTracks().length && window.power()>0.003);
}


async function checkTen(pages,wait) {
  const [host,...viewers] = pages;
  assert.equal(viewers.length,9);
  await Promise.all(pages.map(p => p.waitForFunction(() => {
    const connected = window.pcs.filter(pc=>pc.connectionState === "connected");
    const role = window.state.voiceStatus?.role;
    return (role === "desk" || role === "leaf") && !window.state.voiceStatus.error &&
      connected.length === (role === "desk" ? 5 : 1) &&
      connected.every(pc=>pc.getTransceivers().every(t=>t.receiver.track.kind==="audio"));
  },null,{timeout:25000})));
  const roles = await Promise.all(pages.map(p=>p.evaluate(()=>window.state.voiceStatus.role)));
  assert.equal(roles.filter(r=>r==="desk").length,2);
  await host.evaluate(()=>window.media.setMic(true));
  await Promise.all(viewers.map(p=>wait(p,()=>window.power()>0.003)));
  await startPresentation(host,viewers,wait);
  await wait(host,()=>[...window.media.peers.values()].some(p=>p.route?.skip &&
    !p.pc.getTransceivers()[1].sender.track));
  await Promise.all(viewers.map(p=>p.evaluate(()=>{
    // Count displayed frames across stream switches, not just RTP packets.
    window.frames = {screen:0,camera:0,audio:0};
    for (const [key,el] of [["screen",window.slideView],["camera",window.cameraView]]) {
      const count = () => {
        window.frames[key]++;
        el.requestVideoFrameCallback(count);
      };
      el.requestVideoFrameCallback(count);
    }
    // Chromium's synthetic mic alternates a beep and silence.
    window.sampleAudio = setInterval(()=>{if (window.power()>0.003) window.frames.audio++;},100);
  })));
  const seconds = Number(process.env.MEETING_SECONDS ?? 60);
  assert.ok([20,60,120].includes(seconds));
  for (let elapsed=5; elapsed<=seconds; elapsed+=5) {
    await new Promise(resolve => setTimeout(resolve,5000));
    const samples = await Promise.all(viewers.map(p=>p.evaluate(()=>{
      const sample = {...window.frames};
      window.frames = {screen:0,camera:0,audio:0};
      return sample;
    })));
    if (samples.some(s=>!s.camera || !s.screen || !s.audio)) {
      console.log("sender diagnostics",JSON.stringify(await host.evaluate(() =>
        [...window.media.peers.values()].map(p=>({pause:[p.pauseCamera,p.pauseScreen],history:p.pc?.history})))));
    }
    const minimum = key => Math.min(...samples.map(sample=>sample[key]));
    const forwarded = await host.evaluate(()=>[...window.media.peers.values()].filter(p=>p.route?.skip).length);
    console.log("presentation",JSON.stringify({elapsed,viewers:viewers.length,forwarded,
      minAudioHits:minimum("audio"),minScreenFrames:minimum("screen"),minCameraFrames:minimum("camera")}));
    for (const [index,sample] of samples.entries()) {
      for (const key of ["audio","screen","camera"]) assert.ok(sample[key]>0,
        "viewer "+(index+1)+" missing "+key+" at "+elapsed+"s "+JSON.stringify(sample));
    }
  }
  await Promise.all(viewers.map(p=>p.evaluate(()=>clearInterval(window.sampleAudio))));
  await host.evaluate(async ()=>{
    await window.media.setShare(false);
    clearInterval(window.paint);
    await window.media.setCamera(false);
    await window.media.setMic(false);
  });
  await Promise.all(viewers.map(p=>wait(p,()=>!window.state.remoteScreens?.has("a") &&
    !window.state.remote.get("a")?.getVideoTracks().length && window.power()<0.0001)));
}
