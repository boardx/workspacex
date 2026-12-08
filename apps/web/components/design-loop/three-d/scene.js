import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";

import { readSand3DGeometry } from "./sand3d-usda.js";

const assets = new Map();
const generated = new WeakMap();
const root = "/design-3d";
const draco = new DRACOLoader().setDecoderPath(root + "/vendor/three/examples/jsm/libs/draco/gltf/");
const loader = new GLTFLoader().setDRACOLoader(draco);

function modelOf(part) {
  const isAsset = part.kind === "asset";
  const key = isAsset ? part.asset.id : part.glb;
  const models = isAsset ? assets : generated;
  if (!models.has(key)) {
    const source = part.kind === "asset" && !part.asset.geometry
      ? loader.loadAsync(`${root}/assets/${part.asset.id}.glb`)
      : loader.parseAsync(part.kind === "asset" ? part.asset.geometry : part.glb, "");
    const pending = source.then(({ scene }) => {
      if (part.kind === "forma") {
        const material = new THREE.MeshStandardMaterial({ color: 0xe4a95e, roughness: 0.65 });
        scene.traverse((child) => { if (child.isMesh) child.material = material; });
      }
      return scene;
    }).catch((error) => {
      models.delete(key);
      throw error;
    });
    models.set(key, pending);
  }
  return models.get(key);
}

async function assemble(parts, exploded = false) {
  const group = new THREE.Group();
  const copies = await Promise.all(parts.map(async (part, index) => {
    const model = (await modelOf(part)).clone(true);
    const box = new THREE.Box3().setFromObject(model);
    if (box.isEmpty()) throw new Error("empty model");
    const center = box.getCenter(new THREE.Vector3());
    model.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));
    const item = new THREE.Group();
    item.name = part.label;
    item.add(model);
    item.scale.setScalar(part.scale);
    item.rotation.y = THREE.MathUtils.degToRad(part.yaw);
    const separation = exploded && index ? Math.max(box.getSize(new THREE.Vector3()).length() * part.scale * 0.35, .015) : 0;
    item.position.set(part.x / 1000, part.y / 1000 + separation, part.z / 1000);
    item.userData = part.kind === "asset"
      ? { source: "Sand3D", url: part.asset.url, attribution: part.asset.attribution, license: part.asset.license }
      : { source: "Forma 0.4.5", dimensionsMm: part.parameters };
    return item;
  }));
  group.add(...copies);
  return group;
}

export function createViewport(host) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.domElement.className = "block size-full touch-none";
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  host.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.001, 100);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.maxPolarAngle = Math.PI * 0.975;
  const lights = new THREE.HemisphereLight(0xfafaff, 0x686675, 2.2);
  const key = new THREE.DirectionalLight(0xfff4e7, 3);
  key.position.set(-2, 3, 1.5);
  const rim = new THREE.DirectionalLight(0xe6edff, 2);
  rim.position.set(1.2, 0.8, -1.4);
  const grid = new THREE.GridHelper(1, 32);
  grid.position.y = -0.0002;
  scene.add(lights, key, rim, grid);
  let assembly = new THREE.Group();
  scene.add(assembly);
  let serial = 0;
  const render = () => renderer.render(scene, camera);
  const resize = () => {
    if (!host.clientWidth || !host.clientHeight) return;
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight, false);
    render();
  };
  const theme = () => {
    const css = getComputedStyle(host);
    const bg = new THREE.Color(css.backgroundColor);
    const fg = new THREE.Color(css.color);
    scene.background = bg;
    const colors = grid.geometry.getAttribute("color");
    for (let index = 0; index < colors.count; index++) {
      const color = bg.clone().lerp(fg, index >= 64 && index < 68 ? 0.28 : 0.13);
      colors.setXYZ(index, color.r, color.g, color.b);
    }
    colors.needsUpdate = true;
    render();
  };
  const fit = (view = "iso") => {
    const box = new THREE.Box3().setFromObject(assembly);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const radius = Math.max(.04, sphere.radius);
    const distance = radius * 1.35 / (Math.tan(Math.PI / 9) * Math.min(camera.aspect, 1));
    const direction = view === "top" ? new THREE.Vector3(0, 1, .001) : new THREE.Vector3(1.08, .83, 1.45);
    controls.target.copy(sphere.center);
    camera.position.copy(sphere.center).addScaledVector(direction.normalize(), distance);
    camera.near = Math.max(.00002, radius / 500);
    camera.far = radius * 80;
    camera.updateProjectionMatrix();
    controls.minDistance = radius / 9;
    controls.maxDistance = radius * 40;
    grid.position.x = sphere.center.x;
    grid.position.z = sphere.center.z;
    grid.scale.setScalar(radius * 9);
    controls.update();
    render();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  const themeObserver = new MutationObserver(theme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
  controls.addEventListener("change", render);
  resize();
  theme();
  fit();
  return {
    async show(parts, exploded, view) {
      const request = ++serial;
      const next = await assemble(parts, exploded);
      if (request !== serial) return;
      scene.remove(assembly);
      assembly = next;
      scene.add(assembly);
      if (view) fit(view);
      else render();
    },
    fit,
    dispose() {
      serial++;
      observer.disconnect();
      themeObserver.disconnect();
      controls.dispose();
      grid.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

export async function exportModel(parts, format, name) {
  const model = await assemble(parts);
  model.name = name;
  if (format === "glb") return new Blob([
    await new GLTFExporter().parseAsync(model, { binary: true, onlyVisible: false }),
  ], { type: "model/gltf-binary" });
  if (format === "obj") {
    model.updateMatrixWorld(true);
    const credits = parts.filter((part) => part.kind === "asset").map(({ asset }) => `# ${asset.attribution} · ${asset.license ?? ""} — ${asset.url}\n`);
    return new Blob(["# WorkspaceX · metres · Y-up\n", ...credits, new OBJExporter().parse(model)], { type: "text/plain" });
  }
  const millimetres = new THREE.Group();
  millimetres.scale.setScalar(1000);
  millimetres.rotation.x = Math.PI / 2;
  millimetres.add(model);
  millimetres.updateMatrixWorld(true);
  const bytes = new STLExporter().parse(millimetres, { binary: true });
  return new Blob([bytes.buffer], { type: "model/stl" });
}

export async function importSand3D(source) {
  const geometry = readSand3DGeometry(source);
  const size = new THREE.Box3().setFromObject(geometry).getSize(new THREE.Vector3());
  if (!Number.isFinite(size.length()) || Math.max(size.x, size.y, size.z) <= 0) throw new Error("invalid Sand3D geometry");
  const glb = await new GLTFExporter().parseAsync(geometry, { binary: true });
  return { glb, dimensions: size.toArray().map((value) => value * 1000) };
}
