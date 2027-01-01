import { join, prepareDesk } from "./voice.mjs";
const el = id => document.getElementById(id);
const modes = {mesh: "设备直连", desk: "Rust 混音节点", leaf: "分组成员"};
let context, mic, call;
el("consent").onchange = () => {
  el("volunteer").disabled = !el("consent").checked;
  if (el("volunteer").disabled) el("volunteer").checked = false;
};
function finish(reason) {
  mic?.stop();
  mic = call = null;
  if (context) {
    context.onstatechange = null;
    void context.close();
    context = null;
  }
  el("settings").hidden = el("start").hidden = el("start").disabled = false;
  el("resume").hidden = el("mute").hidden = el("leave").hidden = true;
  el("state").textContent = reason ?? "已离会";
}
el("start").onclick = async () => {
  el("start").disabled = true;
  el("settings").hidden = true;
  el("state").textContent = "正在准备音频…";
  try {
    context = new AudioContext({latencyHint: "interactive"});
    await context.resume();
    const module = el("volunteer").checked ? await prepareDesk(context) : null;
    const stream = await navigator.mediaDevices.getUserMedia({video: false, audio: {
      channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
    }});
    mic = stream.getAudioTracks()[0];
    mic.enabled = false;
    mic.onended = () => call?.leave();
    context.onstatechange = () => { el("resume").hidden = context?.state === "running"; };
    call = join({context, microphone: mic, monitor: context.destination, module,
      consent: el("consent").checked, token: location.hash.slice(1), ended: finish,
      notify: ({mode, id, connected, count, reason}) => {
        el("state").textContent = reason ?? ("席位 " + id + " · " + modes[mode] + " · 已连接 " + connected + "/" + count);
      }});
    el("start").hidden = true;
    el("leave").hidden = el("mute").hidden = false;
    el("mute").textContent = "解除静音";
  } catch (err) { finish("音频准备失败。" + err.message); }
};
el("mute").onclick = () => {
  call.mute(mic.enabled);
  el("mute").textContent = mic.enabled ? "静音" : "解除静音";
};
el("resume").onclick = () => context.resume();
el("leave").onclick = () => call.leave();
window.addEventListener("pagehide", () => call?.leave());
