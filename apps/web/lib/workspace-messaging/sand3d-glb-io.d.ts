import type * as THREE from "three";

export function loadSand3dGlb(assetId: string): Promise<THREE.Group>;
export function exportSpatialOfficeGlb(scene: THREE.Scene, filename: string): Promise<void>;
