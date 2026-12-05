import type { Part } from "./catalog";

export type View = "iso" | "top";
export type Format = "glb" | "obj" | "stl";

export function createViewport(host: HTMLElement): {
  show(parts: readonly Part[], exploded: boolean, view?: View): Promise<void>;
  fit(view: View): void;
  dispose(): void;
};

export function exportModel(parts: readonly Part[], format: Format, name: string): Promise<Blob>;

export function importSand3D(source: string): Promise<{ glb: ArrayBuffer; dimensions: [number, number, number] }>;
