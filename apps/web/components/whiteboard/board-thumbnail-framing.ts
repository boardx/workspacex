import { whiteboard as C } from '@repo/contracts';
import type { BoardImageBounds } from './board-canonical-image';

type Subject = BoardImageBounds & { mindmapTreeId?: string };

function union(boxes: readonly BoardImageBounds[]): BoardImageBounds {
  const x = Math.min(...boxes.map(box => box.x));
  const y = Math.min(...boxes.map(box => box.y));
  const right = Math.max(...boxes.map(box => box.x + box.width));
  const bottom = Math.max(...boxes.map(box => box.y + box.height));
  return { x, y, width: right - x, height: bottom - y };
}

function fit({ x, y, width, height }: BoardImageBounds): BoardImageBounds {
  const fittedWidth = Math.max(width, height * C.BOARD_COVER_RATIO);
  const fittedHeight = fittedWidth / C.BOARD_COVER_RATIO;
  return { x: x - (fittedWidth - width) / 2, y: y - (fittedHeight - height) / 2, width: fittedWidth, height: fittedHeight };
}

function intersects(left: BoardImageBounds, right: BoardImageBounds): boolean {
  return left.x < right.x + right.width && left.x + left.width > right.x
    && left.y < right.y + right.height && left.y + left.height > right.y;
}

/** Crop only when removing at most two separated objects preserves a clear majority and materially improves scale. */
export function resolveBoardThumbnailBounds(subjects: readonly Subject[], full: BoardImageBounds, manual: BoardImageBounds | null): BoardImageBounds {
  if (manual && intersects(full, manual)) return fit(manual);
  const overview = fit(full);
  let best = overview;
  const standalone: BoardImageBounds[] = [];
  const trees = new Map<string, BoardImageBounds[]>();
  for (const subject of subjects) {
    const tree = subject.mindmapTreeId;
    if (!tree) standalone.push(subject);
    else {
      const members = trees.get(tree) ?? [];
      members.push(subject);
      trees.set(tree, members);
    }
  }
  // Branches of one mind map form a single semantic object for framing.
  const content = [...standalone, ...Array.from(trees.values(), union)];
  for (const [axis, extent] of [['x', 'width'], ['y', 'height']] as const) {
    const spans = content.map(subject => subject[extent]).sort((left, right) => left - right);
    const typicalSize = spans[Math.floor(spans.length / 2)] ?? 0;
    const sorted = [...content].sort((left, right) => left[axis] - right[axis]);
    let end = -Infinity;
    for (let split = 1; split < sorted.length; split++) {
      const previous = sorted[split - 1]!;
      end = Math.max(end, previous[axis] + previous[extent]);
      const leftCount = split, rightCount = sorted.length - split;
      if (Math.min(leftCount, rightCount) > 2 || Math.max(leftCount, rightCount) < sorted.length * 0.75) continue;
      const focus = union(leftCount > rightCount ? sorted.slice(0, split) : sorted.slice(split));
      const gap = sorted[split]![axis] - end;
      if (gap < Math.max(24, typicalSize * 2.5, focus[extent] * 0.15)) continue;
      const outside = union(leftCount > rightCount ? sorted.slice(split) : sorted.slice(0, split));
      if (outside.width * outside.height > focus.width * focus.height * 0.4) continue;
      const padding = Math.max(12, Math.min(focus.width, focus.height) * 0.08);
      const candidate = fit({ x: focus.x - padding, y: focus.y - padding, width: focus.width + padding * 2, height: focus.height + padding * 2 });
      if (candidate.width <= overview.width * 0.72 && candidate.width < best.width) best = candidate;
    }
  }
  return best;
}
