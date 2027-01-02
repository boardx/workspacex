import {test} from "node:test";
import assert from "node:assert/strict";
import {VoiceRoom} from "../../apps/api/src/application/workspace-messaging/meeting-voice-router.ts";
import {adapt, route, stunServers} from "./topology.mjs";

const seats = n => Array.from({length:n}, (_, i) =>
  ({id: i+1, consent:true, volunteer:true, health:100-i}));
const links = plans => plans.reduce((n,p) => n + p.local.length + p.buses.length, 0) / 2;

test("small rooms stay direct, 100 seats require 135 edges, layouts are symmetric", () => {
  assert.equal(links(route(seats(10))), 45);
  assert.equal(links(route(seats(100))), 135);
  for (let n = 1; n <= 100; n++) {
    const plans = route(seats(n));
    assert.equal(plans.length, n);
    const neighbors = new Map(plans.map(p => [p.id, new Set([...p.local, ...p.buses])]));
    for (const p of plans) {
      assert.ok(p.local.length <= 9 && p.buses.length <= 9);
      assert.ok(!neighbors.get(p.id).has(p.id));
      for (const id of neighbors.get(p.id)) assert.ok(neighbors.get(id).has(p.id));
    }
  }
  assert.throws(() => route(seats(101)), /十组/);
});

test("no relaying without consent or a reachable desk, denied edges never recur", () => {
  const m = seats(3);
  const denied = [[1,2]];
  assert.equal(route(m, 10, denied).find(p => p.mode === "desk").id, 3);
  assert.throws(() => route(m.slice(0,2), 10, denied), /可用混音/);
  m[2].volunteer = false;
  assert.throws(() => route(m, 10, denied), /可用混音/);
  m[2].volunteer = true;
  m[0].consent = false;
  assert.throws(() => route(m, 10, denied), /同意/);
  assert.equal(route(m)[0].mode, "mesh");
});

test("loss hysteresis, recovery and counter reset", () => {
  const stats = (received, lost) => ({received,lost,rtt:0.04,jitter:0.01});
  let q = adapt({}, stats(0,0));
  for (let i=1; i<=4; i++) {
    q = adapt(q, stats(i*90,i*10));
    assert.equal(q.kbps, [24,16,16,12][i-1]);
  }
  for (let i=1; i<=8; i++) q = adapt(q,stats(360+i*100,40));
  assert.equal(q.kbps,24);
  assert.equal(adapt(q,stats(0,0)).streak,0);
});


test("only a mixed feed gets extra headroom and backs off on sustained loss", () => {
  const stats = (received, lost) => ({received,lost,rtt:0.04,jitter:0.01});
  let q = adapt({}, stats(0,0), true);
  assert.equal(q.kbps,48);
  for (let i=1; i<=6; i++) {
    q = adapt(q,stats(i*90,i*10),true);
    assert.equal(q.kbps,[48,24,24,16,16,12][i-1]);
  }
  for (let i=1; i<=12; i++) {
    q = adapt(q,stats(540+i*100,60),true);
    if (!(i%4)) assert.equal(q.kbps,[16,24,48][i/4-1]);
  }
  assert.equal(adapt({},stats(0,0),false).kbps,24);
});

test("explicit STUN only, no relay credential or hidden extra server", () => {
  assert.deepEqual(stunServers(), []);
  assert.deepEqual(stunServers("stun:host.example:3478"), [{urls:"stun:host.example:3478"}]);
  for (const url of ["turn:host", "turns:host", "stun:host:68000", "stun:host,turn:host", ["stun:host"]]) {
    assert.throws(() => stunServers(url), /STUN/);
  }
});

test("a late volunteer restores an unreachable pair without repeating the failed negotiation", () => {
  const room = new VoiceRoom();
  const events = new Map();
  const enter = (key, volunteer) => room.handle(key, {type:"join", consent:true, volunteer},
    msg => events.set(key,msg), () => true);
  enter("a",false);
  enter("b",false);
  const {revision} = events.get("a");
  room.handle("a",{type:"failed",revision,to:2},()=>{},()=>true);
  assert.equal(events.get("a").type,"unreachable");
  enter("c",false);
  assert.equal(events.get("c").mode,"mesh");
  enter("d",true);
  assert.equal(events.get("d").mode,"desk");
  assert.deepEqual(events.get("a").local,[4]);
  assert.deepEqual(events.get("b").local,[4]);
  room.remove("a");
  assert.equal(events.get("b").mode,"mesh");
});

test("video uses two willing desks at ten seats and falls back if one leaves", () => {
  const room = new VoiceRoom(10, true);
  const current = new Map();
  for (let id = 1; id <= 10; id++) {
    room.handle(String(id), { type: "join", consent: true, volunteer: id === 1 || id === 6 },
      msg => current.set(id, msg), () => true, "user-" + id);
    if (id === 5) assert.equal(current.get(1).mode, "mesh");
  }
  const plans = [...current.values()];
  assert.equal(links(plans), 9);
  assert.deepEqual(plans.filter(p => p.mode === "desk").map(p => p.id), [1, 6]);
  assert.equal(current.get(1).users[6], "user-6");
  room.remove("6");
  assert.equal(current.get(1).mode, "mesh");
  assert.equal(current.get(1).local.length, 8);
});

test("only current seats can release a prepared route after every receiver is ready", () => {
  const room = new VoiceRoom();
  const events = new Map();
  for (const key of ["a","b","c","d"]) {
    room.handle(key, {type:"join",consent:true,volunteer:true,handoff:true}, p => events.set(key,p), () => true);
  }
  const send = (key,data) => room.handle(key, data, ()=>{}, ()=>true);
  const old = events.get("a").revision;
  send("d",{type:"quality",health:95,revision:old});
  send("a",{type:"failed",to:2,revision:old});
  const {revision,prepare} = events.get("a");
  assert.equal(prepare,true);
  assert.equal(events.get("d").mode,"desk");
  for (const key of ["a","a","b","d","x"]) send(key,{type:"primed",revision});
  send("c",{type:"primed",revision:old});
  assert.equal(events.get("a").type,"plan");
  send("c",{type:"primed",revision});
  for (const event of events.values()) assert.deepEqual(event,{type:"activate",revision});
});

test("retry requests are addressed only to the current offerer on the same link", () => {
  const room = new VoiceRoom();
  const events = new Map();
  for (const key of ["a","b"]) room.handle(key,{type:"join"},p=>events.set(key,p),()=>true);
  const {revision} = events.get("a");
  for (const rev of [revision-1,revision]) {
    room.handle("b",{type:"retry",to:1,revision:rev},()=>{},()=>true);
    assert.equal(events.get("a").type,rev===revision?"retry":"plan");
    assert.equal(events.get("b").type,"plan");
  }
});

test("a sustained weak mixer yields to a healthier seat without oscillating", () => {
  const room = new VoiceRoom(10,true);
  const plans = new Map();
  for (let i=1;i<=6;i++) {
    room.handle(String(i),{type:"join",consent:true,volunteer:true,handoff:true},
      p=>{if (p.type==="plan") plans.set(i,p);},()=>true);
  }
  const signal = (i,type,health) => room.handle(String(i),{type,health,revision:plans.get(i).revision},()=>{},()=>true);
  const activate = () => {for (let i=1;i<=6;i++) signal(i,"primed");};
  activate();
  signal(2,"quality",95);
  signal(3,"quality",90);
  for (const health of [20,20,60,15,10]) signal(1,"quality",health);
  assert.equal(plans.get(1).mode,"desk");
  signal(1,"quality",20);
  assert.equal(plans.get(1).mode,"leaf");
  assert.equal(plans.get(3).mode,"desk");
  activate();
  signal(1,"quality",98);
  for (let i=0;i<4;i++) signal(3,"quality",15);
  assert.equal(plans.get(3).mode,"desk");
});

test("trickle ICE handles dual stack, late candidates and end markers without relay", async () => {
  const {candidateQueue,wireIce}=await import("../../apps/web/public/meeting-voice/topology.mjs");
  const added=[];
  const pc={addIceCandidate:async ice=>added.push(ice.candidate)};
  const queue=candidateQueue(pc);
  const ice=(candidate,ufrag="new")=>wireIce({candidate,sdpMid:"0",sdpMLineIndex:0,usernameFragment:ufrag});
  const v4="candidate:1 1 udp 200 192.0.2.4 4123 typ srflx";
  const v6="candidate:2 1 udp 201 2001:db8::4 4124 typ host";
  const tcp="candidate:3 1 tcp 100 2001:db8::5 9 typ host tcptype active";
  await queue.add(ice(v4,"old"),1);
  pc.remoteDescription={sdp:"a=ice-ufrag:old\r\n"};
  await queue.applied(1);
  await queue.add(ice(v6),2);
  assert.deepEqual(added,[v4]);
  pc.remoteDescription={sdp:"a=ice-ufrag:new\r\n"};
  await queue.applied(2);
  for (const value of [v6,tcp,v4,"candidate:4 1 udp 50 192.0.2.5 5000 typ relay",""]) await queue.add(ice(value),2);
  await queue.add(ice(tcp,"old"),2);
  await queue.add(ice("stale"),1);
  assert.deepEqual(added,[v4,v6,tcp,v4,""]);
  assert.deepEqual(stunServers("stun:[2001:db8::5]:3478"),[{urls:"stun:[2001:db8::5]:3478"}]);
  assert.throws(()=>stunServers("stun:[::::]"));
});

test("only the same attached seat can resume a held direct link; revoked seats disappear", () => {
  const room=new VoiceRoom(10,true);
  const log=new Map();
  let valid=true, attached=true;
  const a="abcdef01-1234-4321-8abc-abcdef123456";
  const enter=(key,user,bundle=true)=>room.handle(key,{type:"join",resumeId:a,bundle},
    p=>log.set(key,p),()=>user!=="a" || (valid && attached),user,()=>user!=="a" || valid,true);
  enter("A","a");
  enter("B","b");
  assert.equal(log.get("B").bundlePeer,1);
  assert.equal(room.park("A"),true);
  attached=false;
  room.remove();
  const current=log.get("A");
  room.handle("B",{type:"signal",revision:current.revision,to:1,ice:{candidate:"pending"}},()=>{},()=>true);
  assert.equal(log.get("A"),current);
  attached=true;
  enter("A2","a");
  assert.equal(log.get("A2").id,1);
  assert.equal(log.get("A2").bundlePeer,2);
  assert.equal(room.park("A2"),true);
  valid=false;
  room.remove();
  assert.deepEqual(log.get("B").local,[]);
  enter("C","c",false);
  assert.equal(log.get("B").bundlePeer,undefined);
  assert.equal(log.get("C").bundlePeer,undefined);
});

test("a held direct seat expires even with no traffic and cannot be revived by a reused token", t => {
  const room = new VoiceRoom(10,true);
  let now = 10000;
  t.mock.method(Date,"now",()=>now);
  const plans = new Map();
  const enter = (key,user) => room.handle(key,{type:"join",bundle:true,resumeId:"abcdef01-1234-4321-8abc-abcdef123456"},
    p=>plans.set(key,p),()=>true,user,()=>true,true);
  enter("A","a");
  enter("B","b");
  assert.equal(room.park("A"),true);
  now += 7999;
  room.remove();
  assert.deepEqual(plans.get("B").local,[1]);
  now += 1;
  room.remove();
  assert.deepEqual(plans.get("B").local,[]);
  enter("A2","a");
  assert.notEqual(plans.get("A2").id,plans.get("A").id);
});

test("V3 rechecks only failed direct edges and requires both live ends for a handoff", () => {
  const room = new VoiceRoom();
  const events = new Map(), receive = (key, data) =>
    room.handle(key,data,p=>events.set(key,p),()=>true);
  for (const key of ["a","b","c"]) receive(key,{type:"join",consent:true,volunteer:true,handoff:true,probe:true});
  receive("a",{type:"failed",to:2,revision:events.get("a").revision});
  const { revision } = events.get("a");
  assert.deepEqual(events.get("a").checks,[2]);
  assert.deepEqual(events.get("b").checks,[1]);
  assert.equal(events.get("c").checks,undefined);
  for (const key of ["a","b","c"]) receive(key,{type:"primed",revision});
  const check = {type:"signal",to:2,check:true,revision,generation:1};
  receive("c",{...check,ice:{candidate:"fake"}});
  receive("a",{...check,sdp:{type:"offer",sdp:"m=audio 9 RTP/AVP 0"}});
  receive("a",{...check,ice:{candidate:"candidate:1 1 udp 2 192.0.2.1 9000 typ relay"}});
  assert.equal(events.get("b").type,"activate");
  receive("a",{...check,ice:{candidate:"candidate:1 1 udp 2 192.0.2.1 9000 typ host"}});
  assert.equal(events.get("b").check,true);
  receive("a",{type:"verified",revision,to:2,generation:1});
  receive("b",{type:"verified",revision:revision-1,to:1,generation:1});
  receive("b",{type:"verified",revision,to:1,generation:2});
  assert.equal(events.get("a").type,"activate");
  receive("a",{type:"verified",revision,to:2,generation:2});
  assert.equal(events.get("a").mode,"mesh");
  assert.equal(events.get("a").prepare,true);
});

test("V3 ICE diagnosis distinguishes signaling, candidate and media failures without identifiers", async () => {
  const {inspectIce} = await import("../../apps/web/public/meeting-voice/paths.mjs");
  const pc = {iceConnectionState:"checking", connectionState:"connecting"};
  const state=inspectIce(pc);
  assert.equal(state.snapshot().reason,"no_remote_sdp");
  pc.remoteDescription={sdp:"v=0"};
  state.candidate({candidate:"candidate:1 1 udp 1 secret.local 5000 typ host"});
  assert.equal(state.snapshot().reason,"no_remote_candidate");
  state.candidate({candidate:"candidate:1 1 udp 1 192.168.1.2 5000 typ host"},true);
  assert.equal(state.snapshot().reason,"host_only");
  state.candidate({candidate:"candidate:2 1 udp 2 192.0.2.1 3900 typ srflx"},true);
  assert.equal(state.snapshot().reason,"no_selected_pair");
  assert.doesNotMatch(JSON.stringify(state.snapshot()),/192\.|secret|5000/);
  pc.iceConnectionState="completed";
  assert.equal(state.snapshot().reason,"transport_pending");
  pc.connectionState="connected";
  assert.equal(state.snapshot().reason,"audio_stalled");
});

test("V3 retries rotate bounded discovery sets while retaining the preferred endpoint", async () => {
  const {discoveryWindow} = await import("../../apps/web/public/meeting-voice/paths.mjs");
  const list = ["a","b","c","d","e","f"];
  assert.deepEqual(discoveryWindow(list,0),["a","b","c"]);
  assert.deepEqual(discoveryWindow(list,1),["a","d","e"]);
  assert.deepEqual(discoveryWindow(list,2),["a","f","b"]);
  assert.deepEqual(discoveryWindow([],0),[]);
});

test("V3 bounds and redacts device reports without relaying them to another seat", t => {
  const logs = [], events = [];
  const room = new VoiceRoom();
  t.mock.method(console,"warn",value=>logs.push(value));
  for (const key of ["a","b"]) room.handle(key,{type:"join"},e=>events.push(e),()=>true);
  const {revision} = events.at(-1);
  const count = events.length;
  for (const to of [3,2,2]) room.handle("a",{type:"diagnostic",revision,to,local:1,remote:2,
    reason:"no_selected_pair",stunCode:701,ice:"checking",state:"private-address",error:"password",sdp:"SECRET"},
    ()=>{},()=>true);
  assert.equal(events.length,count);
  assert.equal(logs.length,1);
  assert.doesNotMatch(logs[0],/private-address|password|SECRET/);
  assert.equal(JSON.parse(logs[0]).reason,"no_selected_pair");
});

test("a bundled peer can request only a bounded sender refresh within the same live pair", () => {
  const room = new VoiceRoom(10,true);
  const observed = [];
  for (const user of ["a","b","c"]) room.handle(user,{type:"join",bundle:true},
    p=>{ if(user==="b") observed.push(p); },()=>true,user,()=>true,true);
  const { revision } = observed.at(-1);
  observed.length=0;
  const send = (from, rev) => room.handle(from,{type:"refresh-audio",revision:rev,to:2,
    enabled:true,sdp:"private"},()=>{},()=>true);
  send("c",revision);
  send("a",revision-1);
  assert.equal(observed.length,0);
  send("a",revision);
  send("a",revision);
  assert.deepEqual(observed,[{type:"refresh-audio",revision,from:1}]);
});
