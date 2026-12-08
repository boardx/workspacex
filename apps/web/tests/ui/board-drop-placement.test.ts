import { expect, it } from "vitest";
import { boardDropPositions } from "@/components/whiteboard/board-drop-placement";

const start = { x: 260, y: 210 };
const pdf = new File(["data"], "document.pdf", { type: "application/pdf" });
const png = new File(["data"], "image.png", { type: "image/png" });

it("keeps the first item centered at the drop point", () => {
  expect(boardDropPositions([pdf], start)).toEqual([start]);
});
it("uses the larger height only for the row containing an image", () => {
  const positions = boardDropPositions([png, pdf, pdf, pdf, pdf, pdf], start);
  expect(positions.slice(0, 3).map(point => point.y)).toEqual([210, 210, 210]);
  expect(positions.slice(3).map(point => point.y)).toEqual([499, 499, 499]);
});
it("lays out documents in tighter rows when there is no image", () => {
  expect(boardDropPositions([pdf, pdf, pdf, pdf], start)[3]?.y).toBe(404);
});
it("places later items toward the available canvas at the right edge", () => {
  expect(boardDropPositions([pdf, pdf], start, { left: 800, right: 100, above: 300, below: 300 })[1]?.x).toBeLessThan(start.x);
});
it("uses a single column and expands upward from the bottom on a narrow screen", () => {
  const points = boardDropPositions([pdf, pdf, pdf], start, { left: 200, right: 190, above: 320, below: 90 });
  expect(points.map(point => point.x)).toEqual([260, 260, 260]);
  expect(points.map(point => point.y)).toEqual([210, 16, -178]);
});
