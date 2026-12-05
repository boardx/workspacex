import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";

const byId = (id) => document.getElementById(id);
const draco = new DRACOLoader().setDecoderPath("./vendor/three/examples/jsm/libs/draco/gltf/");
const loader = new GLTFLoader().setDRACOLoader(draco);
const status = byId("status");
const mm = 0.001;
const colors = { background: 0x102620, shell: 0xe4a95e };
let basePromise;
const launch = new URLSearchParams(window.location.hash.slice(1));
const name = launch.get("name")?.trim().slice(0, 200) || byId("project-title").textContent;
const project = { name, base: null, shell: null, exploded: false, x: 0, z: 0 };
const backLink = byId("home-link");
if (launch.get("from") === "admin") backLink.href = "/platform-admin/design-workbench";
byId("project-title").textContent = name;

let viewer;
let activeView = "iso";

function announce(message, error = false) {
  status.textContent = message;
  status.dataset.error = String(error);
}

function fetchBase() {
  basePromise ??= loader.loadAsync("./assets/sand3d-bracket.glb").catch((error) => {
    basePromise = undefined;
    throw error;
  });
  return basePromise;
}

function createViewer(host) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(colors.background);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  host.append(renderer.domElement);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.001, 4);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.minDistance = 0.025;
  controls.maxDistance = 1.5;
  controls.maxPolarAngle = Math.PI * 0.96;
  const assembly = new THREE.Group();
  scene.add(assembly, new THREE.HemisphereLight(0xf4fafc, 0x698379, 2.3));
  const key = new THREE.DirectionalLight(0xffecd3, 3);
  key.position.set(-0.15, 0.25, 0.1);
  const rim = new THREE.DirectionalLight(0xd7ebff, 2.4);
  rim.position.set(0.12, 0.08, -0.14);
  const grid = new THREE.GridHelper(0.4, 40, 0x547a6a, 0x2b4c41);
  grid.position.y = -0.0005;
  scene.add(key, rim, grid);
  const render = () => renderer.render(scene, camera);
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = host;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    render();
  };
  const fit = (view = "iso") => {
    const bounds = new THREE.Box3().setFromObject(assembly);
    const center = bounds.getCenter(new THREE.Vector3());
    const radius = Math.max(0.038, bounds.getBoundingSphere(new THREE.Sphere()).radius);
    const distance = radius * 1.26 / (Math.tan(THREE.MathUtils.degToRad(20)) * Math.min(camera.aspect, 1));
    const direction = view === "top" ? new THREE.Vector3(0, 1, 0.0001) : new THREE.Vector3(1.14, 0.89, 1.35);
    controls.target.copy(center);
    camera.position.copy(center).addScaledVector(direction.normalize(), distance);
    controls.update();
    render();
  };
  controls.addEventListener("change", render);
  new ResizeObserver(resize).observe(host);
  resize();
  fit();
  return { assembly, render, fit };
}

function normalizedPart(model, name) {
  const group = new THREE.Group();
  group.name = name;
  const bounds = new THREE.Box3().setFromObject(model);
  if (bounds.isEmpty()) throw new Error("模型没有可预览的网格。");
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.sub(new THREE.Vector3(center.x, bounds.min.y, center.z));
  group.add(model);
  return { group, height: bounds.max.y - bounds.min.y };
}

function openWorkspace() {
  try {
    viewer = createViewer(byId("model"));
    updateView();
  } catch {
    announce("当前浏览器无法启用 WebGL 2。请在支持硬件加速的浏览器中打开。", true);
    for (const id of ["add-base", "generate", "iso", "top-view", "fit"]) byId(id).disabled = true;
  }
}

function releasePart(part) {
  part.group.removeFromParent();
  if (part.group.userData.source !== "Forma 0.4.5") return;
  part.group.traverse((child) => {
    if (!child.isMesh) return;
    child.geometry.dispose();
    child.material.dispose();
  });
}

function syncPlacement() {
  if (!project.shell) return;
  const height = project.base?.height ?? 0;
  project.shell.group.position.set(project.x * mm, height + (project.exploded ? 24 * mm : 0), project.z * mm);
}

function updateView() {
  if (!viewer) return;
  syncPlacement();
  const parts = byId("parts");
  parts.replaceChildren();
  for (const [key, title] of [["base", "双孔底板"], ["shell", "带孔壳体"]]) {
    const part = project[key];
    if (!part) continue;
    const row = document.createElement("label");
    row.className = "part";
    const swatch = document.createElement("span");
    swatch.className = `swatch ${key}`;
    const caption = document.createElement("strong");
    caption.textContent = title;
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = part.group.visible;
    toggle.setAttribute("aria-label", `显示${title}`);
    toggle.dataset.testid = `show-${key}`;
    toggle.onchange = () => {
      part.group.visible = toggle.checked;
      viewer.render();
    };
    row.append(swatch, caption, toggle);
    parts.append(row);
  }
  const hasPart = Boolean(project.base || project.shell);
  if (!hasPart) {
    const empty = document.createElement("p");
    empty.textContent = "添加底板或生成壳体。";
    parts.append(empty);
  }
  byId("empty").hidden = hasPart;
  byId("placement").hidden = !project.shell;
  byId("export").disabled = !hasPart;
  byId("explode").disabled = !(project.base && project.shell);
  byId("explode").setAttribute("aria-pressed", String(project.exploded));
  viewer.render();
}

byId("add-base").onclick = async () => {
  const button = byId("add-base");
  button.disabled = true;
  try {
    const source = await fetchBase();
    const part = normalizedPart(source.scene.clone(true), "Sand3D 双孔底板");
    part.group.userData = { source: "Sand3D", url: "https://sand3d.sandflow.ai/start/install.html#write-the-first-program" };
    project.base = part;
    viewer.assembly.add(part.group);
    button.textContent = "已添加底板";
    updateView();
    viewer.fit(activeView);
    announce("已添加 Sand3D 双孔底板。");
  } catch {
    button.disabled = false;
    announce("底板加载失败。请再试一次。", true);
  }
};

function buildShell(input) {
  return new Promise((resolve, reject) => {
    const worker = new Worker("./forma-worker.js", { type: "module" });
    const finish = (callback, value) => {
      clearTimeout(deadline);
      worker.terminate();
      callback(value);
    };
    const deadline = setTimeout(() => finish(reject, new Error("生成超时。请缩小尺寸后重试。")), 15_000);
    worker.onmessage = ({ data }) => data.error ? finish(reject, new Error(data.error)) : finish(resolve, data);
    worker.onerror = () => finish(reject, new Error("Forma 加载失败。请重试。"));
    worker.postMessage(input);
  });
}

byId("shell-form").onsubmit = async (event) => {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  const dims = Object.fromEntries([...fields].map(([key, value]) => [key, Number(value)]));
  const generate = byId("generate");
  generate.disabled = true;
  announce("Forma 正在生成并检查壳体…");
  try {
    const { glb, triangles } = await buildShell(dims);
    const { scene } = await loader.parseAsync(glb, "");
    const material = new THREE.MeshStandardMaterial({ color: colors.shell, roughness: 0.66, metalness: 0.05 });
    scene.traverse((child) => {
      if (child.isMesh) {
        child.material.dispose();
        child.material = material;
      }
    });
    const part = normalizedPart(scene, "Forma 带孔壳体");
    part.group.userData = { source: "Forma 0.4.5", dimensionsMm: dims };
    if (project.shell) {
      part.group.visible = project.shell.group.visible;
      releasePart(project.shell);
    }
    project.shell = part;
    viewer.assembly.add(part.group);
    generate.textContent = "重新生成壳体";
    updateView();
    viewer.fit(activeView);
    announce(`Forma 生成成功 · ${triangles} 个三角面 · 网格闭合。`);
  } catch (error) {
    announce(error instanceof Error ? error.message : "壳体生成失败。", true);
  } finally {
    generate.disabled = false;
  }
};

function setView(view) {
  activeView = view;
  byId("iso").setAttribute("aria-pressed", String(view === "iso"));
  byId("top-view").setAttribute("aria-pressed", String(view === "top"));
  viewer?.fit(view);
}
byId("iso").onclick = () => setView("iso");
byId("top-view").onclick = () => setView("top");
byId("fit").onclick = () => viewer.fit(activeView);
byId("explode").onclick = () => {
  project.exploded = !project.exploded;
  syncPlacement();
  byId("explode").setAttribute("aria-pressed", String(project.exploded));
  viewer.fit(activeView);
};
for (const [id, axis] of [["offset-x", "x"], ["offset-z", "z"]]) {
  byId(id).oninput = ({ currentTarget }) => {
    if (!currentTarget.value || !currentTarget.checkValidity()) return;
    project[axis] = currentTarget.valueAsNumber;
    syncPlacement();
    viewer.render();
  };
}
byId("seat").onclick = () => {
  project.x = project.z = 0;
  project.exploded = false;
  byId("offset-x").value = byId("offset-z").value = "0";
  byId("explode").setAttribute("aria-pressed", "false");
  syncPlacement();
  viewer.render();
  announce(project.base ? "壳体已居中贴合底板上表面。" : "壳体已居中。");
};

byId("export").onclick = async () => {
  const button = byId("export");
  button.disabled = true;
  const assembly = new THREE.Group();
  assembly.name = project.name;
  if (project.base) assembly.add(project.base.group.clone(true));
  if (project.shell) {
    const shell = project.shell.group.clone(true);
    shell.position.y = project.base?.height ?? 0;
    assembly.add(shell);
  }
  try {
    const glb = await new GLTFExporter().parseAsync(assembly, { binary: true, onlyVisible: false });
    const url = URL.createObjectURL(new Blob([glb], { type: "model/gltf-binary" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${project.name.replace(/[\\/:*?"<>|]/g, "_")}.glb`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce(`已导出 ${assembly.children.length} 个零件的装配 GLB。`);
  } catch {
    announce("导出失败。请重试。", true);
  } finally {
    button.disabled = false;
  }
};

openWorkspace();
