import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";

const gltfLoader = new GLTFLoader();
const glbCache = new Map();

export function loadSand3dGlb(assetId) {
  const safeId = String(assetId || "sand3d-bracket").replace(/[^a-zA-Z0-9_-]/g, "") || "sand3d-bracket";
  let pending = glbCache.get(safeId);
  if (!pending) {
    pending = gltfLoader
      .loadAsync(`/design-3d/assets/${safeId}.glb`)
      .then((gltf) => {
        const root = new THREE.Group();
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        model.scale.setScalar(0.72 / maxDim);
        const scaledBox = new THREE.Box3().setFromObject(model);
        const center = scaledBox.getCenter(new THREE.Vector3());
        model.position.sub(new THREE.Vector3(center.x, scaledBox.min.y, center.z));
        root.add(model);
        return root;
      })
      .catch(() => {
        const fallback = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({ color: 0xe4a95e, metalness: 0.35, roughness: 0.45 });
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.38), mat);
        base.position.y = 0.04;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 0.38), mat);
        arm.position.set(-0.21, 0.25, 0);
        fallback.add(base, arm);
        return fallback;
      });
    glbCache.set(safeId, pending);
  }
  return pending.then((g) => g.clone(true));
}

export async function exportSpatialOfficeGlb(scene, filename) {
  const exporter = new GLTFExporter();
  const buffer = await new Promise((resolve, reject) => {
    exporter.parse(
      scene,
      (result) => {
        if (result instanceof ArrayBuffer) resolve(result);
        else resolve(new TextEncoder().encode(JSON.stringify(result)).buffer);
      },
      reject,
      { binary: true },
    );
  });
  const blob = new Blob([buffer], { type: "model/gltf-binary" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".glb") ? filename : `${filename}.glb`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
