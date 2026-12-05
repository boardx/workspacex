import { Voice } from "/voice.js";
import { startPose } from "/pose.js";
import { createSpace, spaceName } from "/space.js";

const $ = (id) => document.getElementById(id);
const canvas = $("board-canvas");
const painter = canvas.getContext("2d");
const voice = new Voice();
const seats = Array.from({ length: 10 }, (_, seat) => {
  const element = document.createElement("span");
  element.className = "seat";
  element.dataset.seat = String(seat);
  const name = document.createElement("span");
  name.className = "person-name";
  const detail = document.createElement("span");
  detail.className = "person-detail";
  const speech = document.createElement("span");
  speech.className = "speech-label";
  speech.textContent = "发言中";
  speech.hidden = true;
  element.append(name, detail, speech);
  $("seats").append(element);
  return { element, name, detail, speech, pose: null };
});
let space = 0;
let roomSpace = null;
let spaceView;
const styleControls = ["coat", "skin", "form"].map($);
const currentModel = () => styleControls.map((field) => Number(field.value));
try {
  const saved = JSON.parse(localStorage.getItem("wsx.local-avatar"));
  if (Array.isArray(saved) && saved.length === 3) saved.forEach((value, i) => { styleControls[i].value = value; });
} catch {}
styleControls.forEach((field) => field.addEventListener("change", () => {
  try { localStorage.setItem("wsx.local-avatar", JSON.stringify(currentModel())); } catch {}
}));
void createSpace($, (next) => {
  selectSpace(next);
  setView(false);
}).then((view) => {
  spaceView = view;
  view.select(space);
}).catch(() => status("无法载入 Rust 3D 视图，仍可使用白板和会议"));

function selectSpace(next) {
  space = next;
  spaceView?.select(next);
  renderRoomContext();
}

function renderRoomContext() {
  $("room-context").hidden = roomSpace === null;
  $("preview-actions").hidden = roomSpace === null || roomSpace === space;
  $("room-layout").textContent = roomSpace === null ? "" : `会议空间 · ${spaceName(roomSpace)}`;
}

function followRoom(next) {
  const following = roomSpace === null || space === roomSpace || space === next;
  roomSpace = next;
  if (following) selectSpace(next);
  else renderRoomContext();
}

$("return-room").addEventListener("click", () => selectSpace(roomSpace));
$("apply-space").addEventListener("click", () => {
  if (roomSpace !== null && roomSpace !== space) send({ type: "space", space });
});

$("show-space").addEventListener("click", () => setView(false));
$("show-board").addEventListener("click", () => setView(true));

function setView(board) {
  $("space-view").hidden = board;
  $("board-view").hidden = !board;
  $("show-space").setAttribute("aria-pressed", String(!board));
  $("show-board").setAttribute("aria-pressed", String(board));
}

let socket;
let mySeat = null;
let people = new Map();
let strokes = [];
let line;
let micActive = false;
let stopPose;
let cameraRequest = 0;

function status(message) { $("status").textContent = message; }

function renderPeople(list) {
  const next = new Map(list.map((person) => [person.seat, person]));
  for (const id of people.keys()) {
    if (!next.has(id)) {
      voice.remove(id);
      seats[id].pose = null;
    }
  }
  people = next;
  $("count").textContent = `${list.length} / 10 在场`;
  $("presence").hidden = mySeat === null;
  seats.forEach(({ element, name, detail }, i) => {
    const person = people.get(i);
    element.hidden = !person;
    element.dataset.model = person?.model?.join(",") ?? "";
    element.dataset.raised = String(Boolean(person?.raised));
    name.textContent = person?.name ?? "";
    detail.textContent = i === mySeat ? "你" : "";
    detail.hidden = i !== mySeat;
    element.dataset.self = String(i === mySeat);
  });
  const hands = list.filter((person) => person.raised)
    .sort((first, second) => first.hand_order - second.hand_order);
  const queue = $("hand-list");
  const names = hands.map((person, place) => `${place + 1}. ${person.name}`);
  if (queue.textContent !== names.join("")) {
    queue.replaceChildren(...names.map((name) => {
      const item = document.createElement("li");
      item.textContent = name;
      return item;
    }));
  }
  $("hands").hidden = hands.length === 0;
  const raised = Boolean(people.get(mySeat)?.raised);
  $("raise").textContent = raised ? "放下手" : "举手";
  $("raise").setAttribute("aria-pressed", String(raised));
}

let lastFrame = 0;
function animate(now) {
  requestAnimationFrame(animate);
  if (now - lastFrame < 65) return;
  lastFrame = now;
  const models = seats.map(({ element, speech, pose }, i) => {
    const person = people.get(i);
    const level = i === mySeat ? (micActive ? voice.localLevel : 0) : voice.level(i);
    const values = pose && now - pose.at < 600 ? pose.values : [0, 0, 0, 0, 0, 0];
    const speaking = Boolean(person && level > .12);
    if (speech.hidden === speaking) {
      element.dataset.speaking = String(speaking);
      speech.hidden = !speaking;
    }
    return {
      model: person?.model ?? currentModel(),
      visible: Boolean(person) || (mySeat === null && i === 0),
      mouth: Math.max(level, values[0] / 100),
      turn: values[2] / 100,
      pitch: (values[5] ?? 0) / 100,
      blink: values[1] / 100,
      raised: Boolean(person?.raised),
      brow: values[3] / 100,
      smile: values[4] / 100,
    };
  });
  if (!$("space-view").hidden) spaceView?.draw(models);
}

function send(object) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(object));
}

function appendChat(chat) {
  const item = document.createElement("li");
  const label = document.createElement("strong");
  label.textContent = chat.name;
  item.append(label, document.createTextNode(chat.body));
  const history = $("messages");
  history.append(item);
  if (history.childElementCount > 80) history.firstElementChild.remove();
  history.scrollTop = history.scrollHeight;
}

function renderBoard() {
  painter.clearRect(0, 0, canvas.width, canvas.height);
  painter.lineWidth = 4;
  painter.lineCap = "round";
  painter.lineJoin = "round";
  painter.strokeStyle = "#984733";
  for (const stroke of line ? [...strokes, { points: line.points }] : strokes) {
    painter.beginPath();
    stroke.points.forEach(([x, y], i) => {
      const px = x * canvas.width / 1000;
      const py = y * canvas.height / 1000;
      if (i === 0) painter.moveTo(px, py);
      else painter.lineTo(px, py);
    });
    painter.stroke();
  }
  canvas.dataset.strokes = String(strokes.length);
}

function trackPointer(event) {
  const box = canvas.getBoundingClientRect();
  return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height]
    .map((number) => Math.round(Math.min(1, Math.max(0, number)) * 1000));
}

canvas.addEventListener("pointerdown", (event) => {
  if (mySeat === null || line || event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  line = { id: event.pointerId, points: [trackPointer(event)] };
});
canvas.addEventListener("pointermove", (event) => {
  if (line?.id !== event.pointerId) return;
  if (line.points.length >= 160) {
    send({ type: "stroke", points: line.points });
    line.points = [line.points.at(-1)];
  }
  line.points.push(trackPointer(event));
  renderBoard();
});
canvas.addEventListener("pointerup", (event) => {
  if (line?.id !== event.pointerId) return;
  if (line.points.length > 1) send({ type: "stroke", points: line.points });
  line = null;
  renderBoard();
});
canvas.addEventListener("lostpointercapture", () => {
  line = null;
  renderBoard();
});

$("join").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (socket) return;
  const name = $("name").value.trim();
  if (!name) return;
  const meeting = new WebSocket(new URL("/session", location.href).href.replace(/^http/, "ws"));
  socket = meeting;
  meeting.binaryType = "arraybuffer";
  const ready = voice.listen().catch(() => status("浏览器无法播放实时语音"));
  meeting.addEventListener("open", () => send({ type: "join", name, model: currentModel(), space }));
  meeting.addEventListener("close", () => {
    if (socket !== meeting) return;
    leave(mySeat === null ? $("status").textContent : "连接已断开，可以重新加入", false);
  });
  meeting.addEventListener("error", () => status("暂时无法连接房间"));
  meeting.addEventListener("message", ({ data }) => {
    if (typeof data !== "string") {
      voice.receive(new Uint8Array(data));
      return;
    }
    const event = JSON.parse(data);
    switch (event.type) {
      case "welcome":
        mySeat = event.seat;
        followRoom(event.space);
        renderPeople(event.people);
        $("messages").replaceChildren();
        event.chat.forEach(appendChat);
        strokes = event.strokes;
        renderBoard();
        $("join").hidden = true;
        $("controls").hidden = false;
        $("chat-input").disabled = $("send").disabled = false;
        $("board-hint").textContent = "按住拖动即可绘制";
        status("已加入 · 摄像头未开启");
        break;
      case "space": followRoom(event.space); break;
      case "people": renderPeople(event.people); break;
      case "chat": appendChat(event.chat); break;
      case "stroke": strokes.push(event.stroke); renderBoard(); break;
      case "trim_board": strokes.shift(); renderBoard(); break;
      case "pose":
        if (seats[event.seat]) seats[event.seat].pose = { at: performance.now(), values: event.pose };
        break;
      case "error": status(event.message); break;
    }
  });
  await ready;
});

function setMic(active) {
  micActive = active;
  $("mic").textContent = active ? "静音" : "开启麦克风";
  $("mic").setAttribute("aria-pressed", String(active));
}

$("mic").addEventListener("click", async () => {
  if (micActive) {
    voice.mute();
    setMic(false);
    status("麦克风已静音");
    return;
  }
  const meeting = socket;
  $("mic").disabled = true;
  try {
    await voice.start((packet) => {
      if (socket === meeting && meeting.readyState === WebSocket.OPEN && meeting.bufferedAmount < 8192) meeting.send(packet);
    }, (message) => {
      if (socket !== meeting) return;
      voice.mute();
      setMic(false);
      status(message);
    });
    if (socket !== meeting) return;
    setMic(true);
    status("麦克风已开启");
  } catch (error) {
    if (socket === meeting) status(error.name === "NotAllowedError" ? "未获得麦克风权限" : error.message);
  } finally {
    $("mic").disabled = false;
  }
});

$("raise").addEventListener("click", () => send({ type: "raise", raised: !people.get(mySeat)?.raised }));
$("chat-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $("chat-input");
  if (!input.value.trim()) return;
  send({ type: "chat", body: input.value });
  input.value = "";
});

function releaseCamera() {
  cameraRequest += 1;
  stopPose?.();
  stopPose = null;
  $("camera").disabled = false;
  $("camera").textContent = "开启表情跟随";
  $("camera").setAttribute("aria-pressed", "false");
}

$("camera").addEventListener("click", async () => {
  if (stopPose) {
    releaseCamera();
    send({ type: "pose", pose: [0, 0, 0, 0, 0] });
    status("摄像头已关闭");
    return;
  }
  const request = ++cameraRequest;
  $("camera").disabled = true;
  status("正在加载本地表情模型…");
  try {
    const stop = await startPose((pose) => {
      if (cameraRequest === request && mySeat !== null) send({ type: "pose", pose });
    });
    if (cameraRequest !== request) {
      stop();
      return;
    }
    stopPose = stop;
    $("camera").textContent = "关闭表情跟随";
    $("camera").setAttribute("aria-pressed", "true");
    status("表情跟随开启 · 摄像头画面只在本机处理");
  } catch (error) {
    if (cameraRequest === request) status(error.name === "NotAllowedError" ? "未获得摄像头权限" : error.message);
  } finally {
    if (cameraRequest === request) $("camera").disabled = false;
  }
});

function leave(message, close = true) {
  const previous = socket;
  socket = null;
  if (close) previous?.close();
  mySeat = null;
  roomSpace = null;
  renderRoomContext();
  releaseCamera();
  voice.close();
  setMic(false);
  renderPeople([]);
  line = null;
  strokes = [];
  renderBoard();
  $("controls").hidden = true;
  $("join").hidden = false;
  $("chat-input").disabled = $("send").disabled = true;
  $("board-hint").textContent = "加入后可画";
  status(message);
}

$("leave").addEventListener("click", () => leave("已离开会议"));
window.addEventListener("pagehide", () => leave(""));
renderPeople([]);
requestAnimationFrame(animate);
