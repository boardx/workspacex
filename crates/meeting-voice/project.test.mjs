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
async function meetingDb(t) {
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

test("WorkspaceX media and seat-authenticated gateway route real audio without a relay", async t => {
  const presence = new WorkspacePresenceRegistry();
  const db = await meetingDb(t);
  const meetings = new PgWorkspaceMeetings(db,presence);
  const org = "voice-test";
  const host = {userId:"a",orgId:org};
  const other = {userId:"c",orgId:"outside"};
  const policy = {mode:"audio",record:false,distributedVoice:true};
  const live = await meetings.startInstantMeeting(host,{...policy,title:"Voice"});
  const id = live.huddleId;
  const guest = await meetings.createMeetingGuest("loopback",{huddleId:id});
  const admission = {roomId:id,expectedId:id,mode:"audio",record:false};
  await assert.rejects(meetings.startOrJoinHuddle(other,admission),/ROOM_NOT_FOUND/);
  const actor = presence.temporaryGuests.resolve(guest.token,"join",id);
  assert.ok(actor);
  await meetings.startOrJoinHuddle(actor,{...admission,...policy});
  const session = await meetings.startOrJoinHuddle(other,{...admission,...policy});
  const names = session.participants.map(p => p.userId);
  assert.deepEqual(names,["a",guest.userId,"c"]);
  await assert.rejects(meetings.meetingIceServers(host,{huddleId:id,joinedAt:session.participants[0].joinedAt}),/ROOM_NOT_FOUND/);
  for (const flag of ["record","cameraOn","screenSharing"]) {
    await assert.rejects(meetings.updateHuddleParticipant(host,{roomId:id,expectedId:id,[flag]:true}),/FORBIDDEN/);
  }
  const rows = tenant => db.withTenant(tenant,async tx =>
    (await tx.query("SELECT recording_allowed FROM workspace_meeting_participants")).rows);
  assert.deepEqual(await rows(org),names.map(()=>({recording_allowed:false})));
  assert.deepEqual(await rows("outside"),[]);
  const files = new Map([["/",["text/html","<!doctype html><title>Voice transport test</title>"]]]);
  for (const name of ["voice.wasm","topology.mjs","voice.mjs","processor.mjs"]) {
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
      return userId === host.userId ? host : userId === other.userId ? other : null;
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
  const errors = [];
  for (const [index,name] of names.entries()) {
    const page = await browser.newPage();
    page.on("pageerror", err => errors.push(String(err)));
    await page.goto(base);
    page.setDefaultTimeout(7000);
    if (index < 2) {
      await page.evaluate(async meeting => (await import("/client.mjs")).renderLobby(meeting),
        index === 1 ? guest.meeting : null);
      if (!index) {
        await page.getByTestId("quick-audio").click();
        const useVoice = page.getByTestId("lobby-distributed-voice");
        assert.equal(await useVoice.isChecked(),false);
        await useVoice.check();
      }
      assert.equal(await page.getByTestId("join-meeting").isDisabled(),true);
      assert.equal(await page.getByTestId("voice-volunteer").isDisabled(),true);
      await page.getByTestId("voice-consent").check();
      assert.equal(await page.getByTestId("lobby-cam").count(),0);
      await page.getByTestId("join-meeting").click();
      await page.waitForFunction(()=>window.entry);
      assert.deepEqual(await page.evaluate(()=>window.entry),{record:false,voice:true,desk:false});
    }
    await page.evaluate(async ({id,name,token,names,index,joinedAt}) => {
      const {MeetingMedia,WorkspaceYjsClient} = await import("/client.mjs");
      const client = window.client = new WorkspaceYjsClient(token);
      window.pcs = [];
      window.turn = 0;
      const Native = RTCPeerConnection;
      window.RTCPeerConnection = class extends Native {
        constructor(config) {
          super(config);
          if (config.iceServers.some(s => /turn/i.test(String(s.urls)))) window.turn++;
          window.pcs.push(this);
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
        voiceSeat:{joinedAt,volunteer:index === 2},client,selfId:name,meetingId:id,roomId:id,
        iceServers:async () => {window.turn++;return [];},
        onChange:s => {window.state = s;},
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
    }, {id,name,token:index === 1 ? guest.token : name,names,index,joinedAt:session.participants[index].joinedAt});
    pages.push(page);
  }
  const wait = (page,fn) => page.waitForFunction(fn,null,{timeout:23000,polling:120});
  try {
    await Promise.all(pages.map(p => wait(p,() => window.state.voiceStatus?.role === "mesh" &&
      window.pcs.length === 2 && window.pcs.every(pc=>pc.connectionState === "connected"))));
    await pages[0].evaluate(() => window.media.setMic(true));
    await Promise.all(pages.slice(1).map(p=>wait(p,()=>window.power() > 0.003)));
    await Promise.all(pages.slice(1).map(p=>wait(p,()=>window.media.remoteSpeechLevel() > 0)));
    await pages[0].evaluate(() => {
      const failed = window.pcs[0];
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
      window.client.reconnectNow();
      return window.pcs.every(pc => pc.connectionState === "closed");
    }), true);
    await wait(pages[0],()=>window.state.voiceStatus?.role === "mesh" &&
      window.pcs.filter(pc=>pc.connectionState === "connected").length === 2 && window.power() > 0.003);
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
      voice:window.state?.voiceStatus,pcs:window.pcs.map(p=>p.connectionState),power:window.power(),
    })))));
    throw err;
  }
});
