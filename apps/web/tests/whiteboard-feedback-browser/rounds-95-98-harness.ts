import { calculateSnapGuides, createLayoutPreconditions, type WhiteboardObject } from "@repo/whiteboard-core";
import { automaticConnectorRoute } from "../../components/whiteboard/automatic-connector-route";

const geometry = (x: number, y: number, width = 100, height = 70, rotation = 0) => ({ x, y, width, height, rotation });
const note = (id: string, x: number, y: number, parentId: string | null = null, kind: WhiteboardObject["kind"] = "sticky"): WhiteboardObject => ({
  id, parentId, kind, orderKey: id, text: id, schemaVersion: 1, style: {},
  geometry: geometry(x, y),
});

const targets = [
  ...Array.from({ length: 1000 }, (_, i) => ({
    id: `remote-${i}`, hidden: i % 47 === 0,
    geometry: geometry(2000 + (i % 70) * 123, 2100 + i * 135, 100, 70, i % 43),
  })),
  { id: "west", hidden: false, geometry: geometry(0, 205, 100, 40) },
  { id: "east", hidden: false, geometry: geometry(260, 205, 100, 40) },
];
const obstacles = [
  note("source", 0, 100), note("target", 440, 220), note("blocker", 200, 135),
  ...Array.from({ length: 1200 }, (_, i) => ({
    ...note(`unrelated-${i}`, 1700 + (i % 40) * 170, 1400 + i * 137),
    geometry: geometry(1700 + (i % 40) * 170, 1400 + i * 137, 100, 70, i % 27),
  })),
];
const groups = Array.from({ length: 100 }, (_, i) => note(`group-${i}`, 600 + i % 10 * 170, i * 180, null, "group"));
const layoutObjects = [
  ...groups.flatMap(group => Array.from({ length: 5 }, (_, i) => note(`${group.id}-note-${i}`, group.geometry.x + i * 15, group.geometry.y + i * 20, group.id))),
  ...Array.from({ length: 650 }, (_, i) => note(`outside-${i}`, i * 60, 1900 + i * 100)),
  ...groups,
];

export function measureWhiteboardGeometry(round: number) {
  const samples: number[] = [];
  const outputs: unknown[] = [];
  const repetitions = round === 95 ? 22 : round === 97 ? 12 : 18;
  for (let i = 0; i < repetitions; i++) {
    const start = performance.now();
    let result: unknown;
    if (round === 95) result = calculateSnapGuides(geometry(142 + (i % 4), 205, 70, 40), targets);
    else if (round === 97) {
      result = automaticConnectorRoute({
        start: { x: 100, y: 135 + i }, end: { x: 440, y: 255 }, type: "straight",
        fromAnchor: "right", toAnchor: "left",
      }, obstacles, "source", "target", true, true);
    } else if (round === 98) result = createLayoutPreconditions(layoutObjects, {
      type: "arrange-objects", objectIds: groups.map(group => group.id), kind: "align-left",
    });
    else throw new Error("Unsupported geometry benchmark");
    const elapsed = performance.now() - start;
    samples.push(elapsed);
    outputs.push(result);
  }
  return { samples, outputs };
}
