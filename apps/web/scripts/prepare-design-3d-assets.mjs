import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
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
      "examples/jsm/libs/draco/gltf/draco_decoder.wasm",
      "examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js",
    ],
  },
};

function hasIdenticalFile(source, target) {
  if (!existsSync(target)) return false;
  const targetStat = statSync(target);
  if (!targetStat.isFile()) return false;
  if (statSync(source).size !== targetStat.size) return false;
  return readFileSync(source).equals(readFileSync(target));
}

export function prepareDesign3DAssets(webRoot) {
  for (const [packageName, { directory, files }] of Object.entries(browserFiles)) {
    for (const file of files) {
      const source = join(webRoot, "node_modules", packageName, file);
      const target = join(webRoot, "public/design-3d/vendor", directory, file);
      // next start also loads the config, including from a read-only desktop image.
      if (hasIdenticalFile(source, target)) continue;
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target);
    }
  }
}
