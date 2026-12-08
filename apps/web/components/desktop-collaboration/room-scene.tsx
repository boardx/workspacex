"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Button } from "@/components/ui/button";
import { createPreviewBoardProjection, type PreviewBoardObject } from "@/components/whiteboard/fabric-preview/board-fabric-surface";

function buildRoom(scene: THREE.Scene, board: THREE.CanvasTexture, participantColors: readonly string[]) {
  const palette = {
    floor: 0xd9cbb6, wall: 0xf3eadb, wood: 0xab7451, dark: 0x372f2c,
    edge: 0x4e6159, rug: 0x8ca59a, linen: 0xe3cea5,
  };
  const box = (w: number, h: number, d: number, color: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color }));
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  };
  box(11, .22, 8, palette.floor, 0, -.12, 0);
  box(11, 3.2, .22, palette.wall, 0, 1.6, -4);
  box(.22, 3.2, 8, palette.wall, -5.5, 1.6, 0);
  box(7.8, .04, 5.4, palette.rug, .35, .02, .55);
  box(4.5, 2.25, .18, palette.edge, 0, 1.8, -3.83);
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(4.27, 2.06),
    new THREE.MeshBasicMaterial({ map: board }),
  );
  screen.position.set(0, 1.8, -3.73);
  scene.add(screen);
  box(3.35, .19, 1.9, palette.wood, .05, .95, .45);
  for (const x of [-1.35, 1.45]) {
    for (const z of [-.24, 1.15]) box(.15, .95, .15, palette.dark, x, .47, z);
  }
  box(.78, .94, 1, palette.dark, 4.25, .47, -2.65);
  box(.87, .07, 1.08, palette.wood, 4.25, .96, -2.65);
  box(.65, 1.4, .07, palette.linen, -3.8, 1.85, -3.86);
  box(.65, 1.4, .07, palette.edge, -2.99, 1.85, -3.86);
  for (const [i, { x, z, ry }] of [
    { x: -2.05, z: .3, ry: Math.PI / 2 }, { x: 2.18, z: .3, ry: -Math.PI / 2 },
    { x: .1, z: 2.1, ry: Math.PI }, { x: .1, z: -1.21, ry: 0 },
  ].slice(0, participantColors.length).entries()) {
    const chair = new THREE.Group();
    chair.position.set(x, 0, z);
    chair.rotation.y = ry;
    scene.add(chair);
    const part = (geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation, xPos: number, yPos: number, zPos: number) => {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color }));
      mesh.position.set(xPos, yPos, zPos);
      chair.add(mesh);
    };
    part(new THREE.BoxGeometry(.68, .12, .65), palette.dark, 0, .56, 0);
    part(new THREE.BoxGeometry(.68, .53, .12), palette.dark, 0, .8, -.30);
    for (const legX of [-.24, .24]) for (const legZ of [-.23, .23]) {
      part(new THREE.BoxGeometry(.065, .54, .065), palette.dark, legX, .27, legZ);
    }
    part(new THREE.CapsuleGeometry(.23, .29, 5, 12), participantColors[i] ?? "#387768", 0, .96, .02);
    part(new THREE.SphereGeometry(.185, 20, 12), 0xd8ab8e, 0, 1.45, .04);
    part(new THREE.SphereGeometry(.182, 20, 12, 0, Math.PI * 2, 0, 1.17), 0x313339, 0, 1.47, .035);
  }

  scene.add(new THREE.HemisphereLight(0xfff4df, 0x9db0aa, 2.6));
  const daylight = new THREE.DirectionalLight(0xfff0d7, 3.2);
  daylight.position.set(4, 8, 5);
  scene.add(daylight);
}

export function RoomScene({ objects, colors, onFallback }: {
  objects: readonly PreviewBoardObject[];
  colors: readonly string[];
  onFallback: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const boardRef = useRef<{ update: (objects: readonly PreviewBoardObject[]) => void } | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    } catch {
      setFailed(true);
      return;
    }
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xe8efec);
    const camera = new THREE.PerspectiveCamera(40, 1, .1, 65);
    camera.position.set(10.5, 8.1, 12.2);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.setAttribute("aria-label", "可旋转的 3D 讨论室");
    element.appendChild(renderer.domElement);
    const board = document.createElement("canvas");
    board.width = 1024;
    board.height = 496;
    const texture = new THREE.CanvasTexture(board);
    texture.colorSpace = THREE.SRGBColorSpace;
    const projection = createPreviewBoardProjection(board);
    const draw = () => renderer.render(scene, camera);
    boardRef.current = {
      update(next) {
        projection.update(next);
        texture.needsUpdate = true;
        draw();
      },
    };
    buildRoom(scene, texture, colors);
    const controls = new OrbitControls(camera, renderer.domElement);
    controlsRef.current = controls;
    controls.target.set(0, 1, -.25);
    controls.minDistance = 6;
    controls.maxDistance = 23;
    controls.maxPolarAngle = Math.PI / 2.04;
    controls.enablePan = false;
    controls.update();
    controls.saveState();
    controls.addEventListener("change", draw);
    const resize = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width < 1 || height < 1) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      draw();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    const contextLost = () => setFailed(true);
    renderer.domElement.addEventListener("webglcontextlost", contextLost);
    setReady(true);
    return () => {
      observer.disconnect();
      controls.removeEventListener("change", draw);
      renderer.domElement.removeEventListener("webglcontextlost", contextLost);
      controls.dispose();
      controlsRef.current = null;
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose();
        }
      });
      projection.dispose();
      texture.dispose();
      boardRef.current = null;
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [colors]);

  useEffect(() => {
    boardRef.current?.update(objects);
  }, [colors, objects, ready]);

  if (failed) return (
    <div role="alert" className="grid h-full place-content-center gap-3 text-center" data-testid="desktop-room-3d-error">
      <p>这台设备暂时无法绘制 3D 空间。</p>
      <Button data-testid="desktop-room-use-2d" onClick={onFallback}>回到 2D 白板</Button>
    </div>
  );
  return (
    <div className="relative h-full overflow-hidden" data-testid="desktop-room-3d" data-ready={ready}>
      <div ref={host} className="absolute inset-0" />
      <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-control border border-border bg-card p-2 text-xs text-muted-foreground">
        <span>拖动旋转 · 滚轮缩放</span>
        <Button variant="outline" size="sm" data-testid="desktop-room-reset-camera" onClick={() => controlsRef.current?.reset()}>重置视角</Button>
      </div>
    </div>
  );
}
