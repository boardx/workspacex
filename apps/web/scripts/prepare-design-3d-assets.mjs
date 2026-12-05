import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

const browserFiles = {
  "forma-3d": {
    directory: "forma",
    files: ["LICENSE", "lib/edge.mjs", "wasm/forma.wasm"],
  },
  three: {
    directory: "three",
    files: [
      "LICENSE",
      "build/three.core.js",
      "build/three.module.js",
      "examples/jsm/controls/OrbitControls.js",
      "examples/jsm/exporters/GLTFExporter.js",
      "examples/jsm/loaders/DRACOLoader.js",
      "examples/jsm/loaders/GLTFLoader.js",
      "examples/jsm/utils/BufferGeometryUtils.js",
      "examples/jsm/libs/draco/gltf/draco_decoder.wasm",
      "examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js",
    ],
  },
};

export function prepareDesign3DAssets(webRoot) {
  for (const [packageName, { directory, files }] of Object.entries(browserFiles)) {
    for (const file of files) {
      const target = join(webRoot, "public/design-3d/vendor", directory, file);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(webRoot, "node_modules", packageName, file), target);
    }
  }
}
