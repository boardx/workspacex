const spaces = [
  { group: "团队与 AI", name: "项目工作室", use: "长期项目协作。围着同一张工作桌和白板。", pattern: "Team Studio" },
  { group: "团队与 AI", name: "混合会议室", use: "视频会议与决策。椭圆桌和面向所有人的展示区，方便远程参与。", pattern: "Hybrid Executive Studio" },
  { group: "共享空间", name: "WorkCafé", use: "个人与团队偶遇交流。两组小桌适合临时讨论和分享近况。", pattern: "WorkCafé" },
  { group: "共享空间", name: "开放论坛", use: "跨团队分享与开放课。面向讲台的两排席位，保留提问和旁听空间。", pattern: "The Forum" },
  { group: "个人与 AI", name: "创作工作台", use: "从草图到稿件。开放材料台，两侧可摆版本。", pattern: "Creative Studio" },
  { group: "个人与 AI", name: "专注间", use: "独立阅读和深度工作。带矮隔断的个人工位。", pattern: "Focus Studio" },
  { group: "团队与 AI", name: "共创工坊", use: "小组发散后汇合。两张工作岛靠近可移动白板。", pattern: "Innovation Center" },
  { group: "共享空间", name: "跨团队评审厅", use: "个人带成果来接受反馈。半围合评审区，适合陈述与轮流点评。", pattern: "Meeting Commons" },
  { group: "共享空间", name: "开放图书馆", use: "共享资料、保持可专注。朝展示墙排列的阅览长桌，适合交叉学习。", pattern: "The Concourse" },
  { group: "个人与 AI", name: "个人研究室", use: "检索、阅读和整理证据。小工作台和资料架。", pattern: "The Atelier Office" },
];

// Each focus frames the work surface for its spatial layout, in renderer units.
const workViews = [
  [-.12, 1.43, -.5, 1.35], [-.06, 1.40, 1.30, 1.15],
  [-.38, 1.35, .15, .60], [-.02, 1.43, -.55, 1.70],
  [-.22, 1.45, .10, .70], [-.02, 1.58, -1.15, .55],
  [-.18, 1.20, 0, .20], [0, 1.45, -.4, 1.75],
  [-.06, 1.27, 0, .30], [-.22, 1.52, 1.35, .75],
];
const overview = [-.38, 1, 0, 0];

export const spaceName = (id) => spaces[id]?.name ?? "";

const coats = [0x397d79, 0xa9573c, 0x415878, 0x687447, 0x816c94, 0xb48b43];
const skins = [0xe1ae8a, 0xbe825f, 0x9d624a, 0x734635];

export async function createSpace($, choose) {
  const canvas = $("space-canvas");
  const context = canvas.getContext("2d", { alpha: false });
  const { instance } = await WebAssembly.instantiateStreaming(fetch("/space.wasm"));
  const renderer = instance.exports;
  let index = 0;
  let camera = [...overview];
  function view(mode) {
    canvas.dataset.view = mode;
    $("work-view").setAttribute("aria-pressed", String(mode === "work"));
    if (mode === "work") camera = [...workViews[index]];
    else if (mode === "overview") camera = [...overview];
  }
  function orbit(amount) {
    camera[0] = Math.max(-1.17, Math.min(1.17, camera[0] + amount));
    view("custom");
  }
  $("work-view").addEventListener("click", () => view("work"));
  $("reset-view").addEventListener("click", () => view("overview"));
  let drag;
  const buttons = [];
  const catalog = $("catalog");
  const picker = $("catalog-toggle");
  function togglePicker(open) {
    picker.setAttribute("aria-expanded", String(open));
  }
  picker.addEventListener("click", () => togglePicker(picker.getAttribute("aria-expanded") !== "true"));
  catalog.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || picker.offsetParent === null) return;
    togglePicker(false);
    picker.focus();
  });
  for (const group of ["个人与 AI", "团队与 AI", "共享空间"]) {
    const part = document.createElement("section");
    const title = document.createElement("h3");
    title.textContent = group;
    part.append(title);
    spaces.forEach((space, id) => {
      if (space.group !== group) return;
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.space = String(id);
      button.textContent = space.name;
      button.title = space.pattern;
      button.addEventListener("click", () => {
        choose(id);
        if (picker.offsetParent !== null) {
          togglePicker(false);
          picker.focus();
        }
      });
      part.append(button);
      buttons[id] = button;
    });
    catalog.append(part);
  }
  canvas.addEventListener("pointerdown", (event) => {
    drag = { id: event.pointerId, x: event.clientX };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    orbit((event.clientX - drag.x) * 0.009);
    drag.x = event.clientX;
  });
  canvas.addEventListener("lostpointercapture", () => { drag = null; });
  canvas.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home"].includes(event.key)) return;
    event.preventDefault();
    if (event.key === "Home") view("overview");
    else orbit(event.key === "ArrowLeft" ? -.12 : .12);
  });
  let lastFrame;
  let frames = 0;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const quantize = (value) => Math.round(value * 20) / 20;
  return {
    select(next) {
      if (!spaces[next]) return;
      if (index !== next || !canvas.dataset.view) view("overview");
      index = next;
      canvas.dataset.space = String(index);
      $("space-title").textContent = spaces[index].name;
      $("space-use").textContent = spaces[index].use;
      buttons.forEach((button, id) => button.setAttribute("aria-pressed", String(id === next)));
    },
    draw(people) {
      const models = people.map((person, i) => {
        if (!person.visible) return [i, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        const [coat, skin, form] = person.model;
        return [i, coats[coat] ?? coats[0], skins[skin] ?? skins[0], form, 1,
          reduceMotion.matches ? (person.mouth > .18 ? .30 : 0) : quantize(person.mouth),
          reduceMotion.matches ? 0 : quantize(person.turn),
          reduceMotion.matches ? 0 : quantize(person.pitch),
          reduceMotion.matches ? 0 : quantize(person.blink),
          Number(person.raised),
          reduceMotion.matches ? 0 : quantize(person.brow),
          reduceMotion.matches ? 0 : quantize(person.smile)];
      });
      const signature = [index, ...camera, ...models].join("/");
      if (signature === lastFrame) return;
      lastFrame = signature;
      models.forEach((model) => renderer.avatar(...model));
      const ptr = renderer.render(index, ...camera);
      const pixels = new Uint8ClampedArray(renderer.memory.buffer, ptr, canvas.width * canvas.height * 4);
      context.putImageData(new ImageData(pixels, canvas.width, canvas.height), 0, 0);
      canvas.dataset.frames = String(++frames);
    },
  };
}
