import * as THREE from 'three';
import { SVGRenderer } from 'three/examples/jsm/renderers/SVGRenderer.js';
import { t } from './i18n';

type Vector = [number, number, number];
export type PrototypePart = {
  shape: 'box' | 'cylinder' | 'sphere' | 'cone' | 'torus';
  size: Vector;
  position: Vector;
  rotation?: Vector;
  color: string;
};

function vector(value: unknown, min: number, max: number): value is Vector {
  return Array.isArray(value) && value.length === 3 && value.every(n => Number.isFinite(n) && n >= min && n <= max);
}

// Other workshop members can edit snapshots. Render only bounded primitives, never scripts or external model URLs.
export function validParts(value: unknown): value is PrototypePart[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 48 && value.every(part =>
    part && ['box', 'cylinder', 'sphere', 'cone', 'torus'].includes(part.shape) &&
    vector(part.size, 0.01, 50) && vector(part.position, -50, 50) &&
    (part.rotation === undefined || vector(part.rotation, -360, 360)) &&
    typeof part.color === 'string' && /^#[a-f0-9]{6}$/i.test(part.color));
}

function geometry(shape: PrototypePart['shape']) {
  switch (shape) {
    case 'box': return new THREE.BoxGeometry();
    case 'sphere': return new THREE.SphereGeometry(0.5, 24, 16);
    case 'cylinder': return new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
    case 'cone': return new THREE.ConeGeometry(0.5, 1, 32);
    case 'torus': return new THREE.TorusGeometry(0.38, 0.12, 12, 32).scale(1, 1, 1 / 0.24);
  }
}

export function prototypeMesh(parts: PrototypePart[]) {
  if (!validParts(parts)) throw new Error(t('模型部件无效，请修改提示词后再试。', 'Invalid model parts. Revise the prompt and try again.'));
  const model = new THREE.Group();
  for (const part of parts) {
    const material = new THREE.MeshStandardMaterial({ color: part.color, roughness: 0.6, metalness: 0.08 });
    const mesh = new THREE.Mesh(geometry(part.shape), material);
    mesh.scale.set(...part.size);
    mesh.position.set(...part.position);
    const [x, y, z] = part.rotation ?? [0, 0, 0];
    mesh.rotation.set(THREE.MathUtils.degToRad(x), THREE.MathUtils.degToRad(y), THREE.MathUtils.degToRad(z));
    model.add(mesh);
  }
  model.updateMatrixWorld();
  return model;
}

function dispose(model: THREE.Group) {
  model.traverse(obj => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      obj.material.dispose();
    }
  });
}

export async function exportPrototype(parts: PrototypePart[], format: 'glb' | 'stl') {
  // Export at the designed dimensions, without the viewer's centering and zoom.
  const model = prototypeMesh(parts);
  try {
    if (format === 'stl') {
      const { STLExporter } = await import('three/examples/jsm/exporters/STLExporter.js');
      const stl = new STLExporter().parse(model, { binary: true });
      return new Blob([stl.buffer as ArrayBuffer], { type: 'model/stl' });
    }
    const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
    const glb = await new GLTFExporter().parseAsync(model, { binary: true });
    if (!(glb instanceof ArrayBuffer)) throw new Error('Invalid GLB');
    return new Blob([glb], { type: 'model/gltf-binary' });
  } finally {
    dispose(model);
  }
}

// Use Three's software projection for the saved preview. It works even without WebGL
// and never needs to create a second graphics context while a viewer is open.
export function modelPreview(parts: PrototypePart[]) {
  const model = prototypeMesh(parts);
  try {
    const scene = new THREE.Scene();
    const key = new THREE.DirectionalLight(0xfff8ed, 0.9);
    key.position.set(4, 7, 5);
    scene.add(model, new THREE.AmbientLight(0xdce7fa, 0.58), key);
    const bounds = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere());
    const camera = new THREE.PerspectiveCamera(36, 1.5, 0.001, 2000);
    camera.position.copy(new THREE.Vector3(0.52, 0.38, 1).normalize().multiplyScalar(bounds.radius * 3.65)).add(bounds.center);
    camera.lookAt(bounds.center);
    const renderer = new SVGRenderer();
    renderer.setSize(780, 520);
    renderer.setPrecision(2);
    renderer.render(scene, camera);
    const canvas = document.createElement('canvas');
    canvas.width = 780;
    canvas.height = 520;
    const ctx = canvas.getContext('2d');
    const paths = renderer.domElement.querySelectorAll('path');
    if (!ctx || !paths.length) throw new Error(t('当前浏览器无法生成缩略图。', 'This browser cannot create a preview.'));
    const bg = ctx.createLinearGradient(0, 0, 0, canvas.height);
    bg.addColorStop(0, '#fcfcfd');
    bg.addColorStop(1, '#e1e7f0');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    for (const path of paths) {
      ctx.fillStyle = path.style.fill;
      ctx.fill(new Path2D(path.getAttribute('d')!));
    }
    return canvas.toDataURL('image/jpeg', 0.9);
  } finally {
    dispose(model);
  }
}
