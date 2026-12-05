"""Convert verified Sand3D OpenUSD meshes to indexed, normalized Rust scene assets.

Supply a source folder containing the five USDA
files, each named for its role in sources.json. No asset code is executed.
"""

import hashlib
import json
import re
import struct
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def read_geometry(path):
    # These five pinned exports contain static Z-up meshes with identity transforms.
    # Reject other transform encodings rather than silently flattening them.
    text = path.read_text()
    if 'upAxis = "Z"' not in text:
        raise ValueError(f"{path}: expected Z-up geometry")
    transformations = set(re.findall(r"^ *\w+ xformOp:(.+)$", text, re.MULTILINE))
    if transformations != {"translate = (0, 0, 0)", "orient = (1, 0, 0, 0)"}:
        raise ValueError(f"{path}: expected identity transforms")

    def field(chunk, key):
        return re.search(rf"\b{key} = \[([^\]]*)\]", chunk).group(1)

    vertices, triangles = [], []
    for chunk in re.split(r'def Mesh "', text)[1:]:
        name = chunk.split('"', 1)[0]
        if path.stem == "partition" and name != "upright":
            continue
        if path.stem == "bench" and not (name.startswith("seat") or name == "spine"):
            continue
        offset = len(vertices)
        for values in re.findall(r"\(([^()]+)\)", field(chunk, "points")):
            x, y, z = map(float, values.split(","))
            vertices.append((x, z, -y))
        indices = [int(value) for value in field(chunk, "faceVertexIndices").split(",")]
        start = 0
        for value in field(chunk, "faceVertexCounts").split(","):
            count = int(value)
            for i in range(1, count - 1):
                triangles.append((offset + indices[start], offset + indices[start + i], offset + indices[start + i + 1]))
            start += count
    return vertices, triangles


def simplify(vertices, triangles, budget=550):
    bounds = list(zip(*vertices))
    minimum = [min(axis) for axis in bounds]
    size = [max(axis) - low for axis, low in zip(bounds, minimum)]
    normalized = [tuple((p - low) / max(span, 1e-9) for p, low, span in zip(v, minimum, size)) for v in vertices]
    for grid in (64, 40, 28, 20, 14, 10, 7, 5):
        groups, remap = {}, []
        for point in normalized:
            key = tuple(round(p * grid) for p in point)
            remap.append(groups.setdefault(key, len(groups)))
        unique = {}
        for face in triangles:
            mapped = tuple(remap[i] for i in face)
            if len(set(mapped)) == 3:
                unique.setdefault(tuple(sorted(mapped)), mapped)
        if len(unique) <= budget:
            points = [tuple(round(p * 32767 / grid) for p in key) for key in groups]
            return points, unique.values()
    raise ValueError("Could not simplify asset within triangle budget")


def main(folder):
    sources = json.loads((HERE / "sources.json").read_text())
    for role, record in sources.items():
        path = folder / f"{role}.usda"
        if hashlib.sha256(path.read_bytes()).hexdigest() != record["usda_sha256"]:
            raise ValueError(f"{role}: Sand3D checksum mismatch")
        vertices, triangles = simplify(*read_geometry(path))
        if not triangles:
            raise ValueError(f"{role}: empty mesh")
        with (HERE / f"{role}.mesh").open("wb") as out:
            out.write(struct.pack("<HH", len(vertices), len(triangles)))
            for vertex in vertices:
                out.write(struct.pack("<HHH", *vertex))
            for triangle in triangles:
                out.write(struct.pack("<HHH", *triangle))
        print(f"{role}: {len(vertices)} vertices, {len(triangles)} triangles")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
