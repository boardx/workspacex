import { isBoardImageFile } from "./board-content-adapter";

export const BOARD_IMAGE_INSERT_BOUNDS = { width: 320, height: 360 };
export const BOARD_CARD_INSERT_SIZE = { width: 280, height: 170 };
const DROP_GAP = 24;

export type BoardDropSpace = { left: number; right: number; above: number; below: number };

export function boardDropPositions(
  files: readonly File[],
  point: { x: number; y: number },
  space?: BoardDropSpace,
) {
  const stepX = BOARD_IMAGE_INSERT_BOUNDS.width + DROP_GAP;
  const availableX = space ? Math.max(space.left, space.right) : Infinity;
  const columns = Math.min(3, Math.max(1, 1 + Math.floor((availableX - BOARD_IMAGE_INSERT_BOUNDS.width / 2) / stepX)));
  const sideX = space && space.left > space.right ? -1 : 1;
  const sideY = space && space.above > space.below ? -1 : 1;
  const positions: { x: number; y: number }[] = [];
  let rowOffset = 0;
  let previousHeight = 0;
  for (let start = 0; start < files.length; start += columns) {
    const row = files.slice(start, start + columns);
    const height = row.some(isBoardImageFile) ? BOARD_IMAGE_INSERT_BOUNDS.height : BOARD_CARD_INSERT_SIZE.height;
    if (start > 0) rowOffset += previousHeight / 2 + DROP_GAP + height / 2;
    positions.push(...row.map((_, column) => ({
      x: point.x + sideX * column * stepX,
      y: point.y + sideY * rowOffset,
    })));
    previousHeight = height;
  }
  return positions;
}
