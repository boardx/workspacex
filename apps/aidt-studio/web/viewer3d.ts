import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';

export interface Viewer3DOptions {
  glbUrl?: string;
  stlUrl?: string;
  glbFilename?: string;
  stlFilename?: string;
  title: string;
  isEn?: boolean;
}

let active3DViewerCleanup: (() => void) | null = null;

export function open3DViewerModal(opts: Viewer3DOptions) {
  if (active3DViewerCleanup) {
    active3DViewerCleanup();
    active3DViewerCleanup = null;
  }
  const existing = document.getElementById('aidt-3d-viewer-modal');
  if (existing) existing.remove();

  const tr = (zh: string, en: string) => (opts.isEn ? en : zh);

  const overlay = document.createElement('div');
  overlay.id = 'aidt-3d-viewer-modal';
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:9999;background:rgba(15,18,24,0.72);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:20px';

  const dialog = document.createElement('div');
  dialog.style.cssText =
    'width:min(960px,94vw);height:min(680px,88vh);background:#ffffff;border-radius:16px;box-shadow:0 24px 70px rgba(0,0,0,0.35);display:flex;flex-direction:column;overflow:hidden';

  const header = document.createElement('div');
  header.style.cssText =
    'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 18px;border-bottom:1px solid #e5e7eb;background:#faf9f6';

  const titleEl = document.createElement('div');
  titleEl.style.cssText = 'font-weight:700;font-size:14px;color:#18181b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
  titleEl.textContent = `🧊 ${opts.title}`;

  const toolbar = document.createElement('div');
  toolbar.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap';

  const mkBtn = (label: string, cls = 'ghost') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.style.cssText = 'font-size:12px;padding:5px 10px;border-radius:8px;cursor:pointer';
    b.textContent = label;
    return b;
  };

  const resetBtn = mkBtn(tr('🔄 重置视角', '🔄 Reset View'));
  const wireBtn = mkBtn(tr('🕸 线框', '🕸 Wireframe'));
  const spinBtn = mkBtn(tr('⟳ 自动旋转', '⟳ Auto-Rotate'));

  toolbar.append(resetBtn, wireBtn, spinBtn);

  if (opts.glbUrl) {
    const a = document.createElement('a');
    a.className = 'primary';
    a.href = opts.glbUrl;
    a.download = opts.glbFilename || 'prototype.glb';
    a.style.cssText = 'font-size:12px;padding:5px 10px;border-radius:8px;text-decoration:none;display:inline-flex;align-items:center';
    a.textContent = tr('📦 下载 .GLB', '📦 Download .GLB');
    toolbar.append(a);
  }
  if (opts.stlUrl) {
    const a = document.createElement('a');
    a.className = 'accent';
    a.href = opts.stlUrl;
    a.download = opts.stlFilename || 'prototype.stl';
    a.style.cssText = 'font-size:12px;padding:5px 10px;border-radius:8px;text-decoration:none;display:inline-flex;align-items:center';
    a.textContent = tr('🖨️ 下载 .STL', '🖨️ Download .STL');
    toolbar.append(a);
  }

  const closeBtn = mkBtn('✕', 'ghost');
  closeBtn.style.fontWeight = '700';
  toolbar.append(closeBtn);

  header.append(titleEl, toolbar);

  const stage = document.createElement('div');
  stage.style.cssText =
    'flex:1;position:relative;background:radial-gradient(circle at 50% 35%, #ffffff 0%, #eef1f6 70%, #e2e7f0 100%);overflow:hidden';

  const statusOverlay = document.createElement('div');
  statusOverlay.style.cssText =
    'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:13px;color:#52525b;pointer-events:none';
  statusOverlay.textContent = tr('正在加载 3D 模型场景…', 'Loading 3D scene…');
  stage.append(statusOverlay);

  const hintBar = document.createElement('div');
  hintBar.style.cssText =
    'padding:8px 16px;font-size:12px;color:#71717a;background:#faf9f6;border-top:1px solid #e5e7eb;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px';
  hintBar.innerHTML = `<span>${tr('操作提示：左键拖拽 360° 旋转 · 滚轮缩放 · 右键拖拽平移', 'Controls: Left-drag to rotate · Scroll to zoom · Right-drag to pan')}</span><span>Three.js Offline WebGL</span>`;

  dialog.append(header, stage, hintBar);
  overlay.append(dialog);
  document.body.append(overlay);

  // Set up Three.js scene
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 5000);
  camera.position.set(3, 2.2, 3);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
  stage.append(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.autoRotate = false;
  controls.autoRotateSpeed = 1.6;

  // Studio lights
  const hemi = new THREE.HemisphereLight(0xffffff, 0xdbe3ee, 1.15);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfffbf2, 1.6);
  keyLight.position.set(6, 10, 7);
  keyLight.castShadow = true;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xdce8ff, 0.85);
  fillLight.position.set(-7, 5, -5);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xffffff, 0.5);
  rimLight.position.set(0, -4, -6);
  scene.add(rimLight);

  const grid = new THREE.GridHelper(10, 20, 0xcbd5e1, 0xe2e8f0);
  scene.add(grid);

  let loadedRoot: THREE.Object3D | null = null;
  let initialCamPos = new THREE.Vector3(3, 2.2, 3);
  let initialTarget = new THREE.Vector3(0, 0.5, 0);
  let wireframe = false;

  const fitCameraToObject = (obj: THREE.Object3D) => {
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const scale = 3.0 / maxDim;
    obj.scale.multiplyScalar(scale);

    const scaledBox = new THREE.Box3().setFromObject(obj);
    const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
    obj.position.x -= scaledCenter.x;
    obj.position.z -= scaledCenter.z;
    obj.position.y -= scaledBox.min.y;

    const finalBox = new THREE.Box3().setFromObject(obj);
    const finalCenter = finalBox.getCenter(new THREE.Vector3());
    const finalSize = finalBox.getSize(new THREE.Vector3());
    const radius = Math.max(finalSize.length() * 0.5, 1.0);

    initialTarget = finalCenter.clone();
    initialCamPos = finalCenter.clone().add(new THREE.Vector3(radius * 1.45, radius * 1.05, radius * 1.45));
    camera.position.copy(initialCamPos);
    controls.target.copy(initialTarget);
    controls.update();
  };

  const applyWireframe = (enable: boolean) => {
    if (!loadedRoot) return;
    loadedRoot.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => {
          if ('wireframe' in m) (m as THREE.MeshStandardMaterial).wireframe = enable;
        });
      }
    });
  };

  const loadStlFallback = () => {
    if (!opts.stlUrl) {
      statusOverlay.textContent = tr('无法加载 3D 模型文件。', 'Failed to load 3D model file.');
      return;
    }
    const stlLoader = new STLLoader();
    stlLoader.load(
      opts.stlUrl,
      (geometry) => {
        if (disposed) {
          geometry.dispose();
          return;
        }
        geometry.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({
          color: 0x4f6d8a,
          metalness: 0.15,
          roughness: 0.45,
        });
        const mesh = new THREE.Mesh(geometry, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        loadedRoot = mesh;
        scene.add(mesh);
        fitCameraToObject(mesh);
        statusOverlay.style.display = 'none';
      },
      undefined,
      () => {
        if (disposed) return;
        statusOverlay.textContent = tr('3D 模型加载失败，请尝试重新生成。', 'Failed to load 3D model.');
      }
    );
  };

  if (opts.glbUrl) {
    const gltfLoader = new GLTFLoader();
    gltfLoader.load(
      opts.glbUrl,
      (gltf) => {
        if (disposed) return;
        loadedRoot = gltf.scene;
        loadedRoot.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
          }
        });
        scene.add(loadedRoot);
        fitCameraToObject(loadedRoot);
        statusOverlay.style.display = 'none';
      },
      undefined,
      () => {
        if (!disposed) loadStlFallback();
      }
    );
  } else {
    loadStlFallback();
  }

  const resize = () => {
    const w = stage.clientWidth || 800;
    const h = stage.clientHeight || 500;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(stage);

  let rafId = 0;
  let disposed = false;
  const animate = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  };
  animate();

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    if (active3DViewerCleanup === cleanup) active3DViewerCleanup = null;
    cancelAnimationFrame(rafId);
    ro.disconnect();
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      mats.forEach((m) => m.dispose());
    });
    controls.dispose();
    renderer.dispose();
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };
  active3DViewerCleanup = cleanup;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') cleanup();
  };
  window.addEventListener('keydown', onKeyDown);

  closeBtn.onclick = cleanup;
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) cleanup();
  });
  resetBtn.onclick = () => {
    camera.position.copy(initialCamPos);
    controls.target.copy(initialTarget);
    controls.update();
  };
  wireBtn.onclick = () => {
    wireframe = !wireframe;
    applyWireframe(wireframe);
    wireBtn.className = wireframe ? 'primary' : 'ghost';
  };
  spinBtn.onclick = () => {
    controls.autoRotate = !controls.autoRotate;
    spinBtn.className = controls.autoRotate ? 'primary' : 'ghost';
  };
}
