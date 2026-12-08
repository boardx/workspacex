import * as THREE from "three";

const units = (source) => Number(source.match(/metersPerUnit\s*=\s*([\d.eE+-]+)/)?.[1] ?? 1);
const list = (source, name) => source.match(new RegExp(name + "\\s*=\\s*\\[([^\\]]+)\\]"))?.[1]
  .match(/[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/g)?.map(Number) ?? [];
const tuple = (source, key) => source.match(new RegExp(key + "\\s*=\\s*\\(([^)]+)\\)"))?.[1].split(",").map(Number);

function meshFromBlock(label, block, materials) {
  const points = list(block, "point3f\\[\\] points");
  const counts = list(block, "faceVertexCounts");
  const indices = list(block, "faceVertexIndices");
  if (!points.length || points.length % 3 || !counts.length || !indices.length) return null;
  const triangles = [];
  let cursor = 0;
  for (const count of counts) {
    if (!Number.isInteger(count) || count < 3 || count > 128 || cursor + count > indices.length) return null;
    for (let i = 1; i < count - 1; i++) triangles.push(indices[cursor], indices[cursor + i], indices[cursor + i + 1]);
    cursor += count;
  }
  if (cursor !== indices.length || points.some((value) => !Number.isFinite(value) || Math.abs(value) > 100000)
      || triangles.some((index) => !Number.isInteger(index) || index < 0 || index >= points.length / 3)) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geo.setIndex(triangles);
  geo.computeVertexNormals();
  const material = block.match(/material:binding\s*=\s*<[^>]+\/([^/>]+)>/)?.[1];
  const color = materials.get(material) ?? [.42, .49, .55];
  const object = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    color: new THREE.Color().fromArray(color), roughness: .68, side: THREE.DoubleSide,
  }));
  object.name = label;
  return object;
}

export function readSand3DGeometry(source) {
  const scale = units(source);
  if (!source.startsWith("#usda 1.0") || !Number.isFinite(scale) || scale <= 0 || scale > 10) throw new Error("unsupported Sand3D geometry");
  const materials = new Map();
  for (const match of source.matchAll(/def Material "([^"]+)"((?:(?!def Material)[\s\S])*?)inputs:diffuseColor\s*=\s*\(([^)]+)\)/g)) {
    const color = match[3].split(",").map(Number);
    if (color.length === 3 && color.every(Number.isFinite)) materials.set(match[1], color);
  }
  const root = new THREE.Group();
  const stack = [{ kind: "root", node: root }];
  let pending;
  let meshCount = 0;
  for (const line of source.split("\n")) {
    const current = stack.at(-1);
    if (current.kind === "Mesh" && !/^\s*}/.test(line)) {
      current.lines.push(line);
      continue;
    }
    const def = line.match(/^\s*def\s+(\w+)\s+"([^"]+)"/);
    if (def) pending = { kind: def[1], name: def[2] };
    if (/^\s*}/.test(line) && stack.length > 1) {
      const closed = stack.pop();
      if (closed.kind === "Mesh") {
        const model = meshFromBlock(closed.name, closed.lines.join("\n"), materials);
        if (model) {
          if (++meshCount > 160) throw new Error("Sand3D mesh limit exceeded");
          closed.parent.add(model);
        }
      }
      continue;
    }
    if (def && !line.includes("{")) continue;
    if ((def || /^\s*\{/.test(line)) && line.includes("{")) {
      const parent = [...stack].reverse().find((part) => part.node)?.node ?? root;
      const state = pending ?? { kind: "other", name: "" };
      pending = undefined;
      if (state.kind === "Xform" || state.kind === "Scope") {
        const node = new THREE.Group();
        node.name = state.name;
        parent.add(node);
        stack.push({ ...state, node });
      } else {
        stack.push({ ...state, parent, lines: [] });
      }
      continue;
    }
    if (current.kind === "Xform") {
      const position = tuple(line, "xformOp:translate");
      const orientation = tuple(line, "xformOp:orient");
      const localScale = tuple(line, "xformOp:scale");
      if (position?.length === 3 && position.every(Number.isFinite)) current.node.position.fromArray(position);
      if (localScale?.length === 3 && localScale.every(Number.isFinite)) current.node.scale.fromArray(localScale);
      if (orientation?.length === 4 && orientation.every(Number.isFinite)) current.node.quaternion.set(orientation[1], orientation[2], orientation[3], orientation[0]).normalize();
    }
  }
  if (!meshCount) throw new Error("Sand3D geometry contained no supported meshes");
  if (/upAxis\s*=\s*"Z"/.test(source)) root.rotation.x = -Math.PI / 2;
  root.scale.setScalar(scale);
  root.updateMatrixWorld(true);
  return root;
}
