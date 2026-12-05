import { WHITEBOARD_LAYER_LIMIT } from '@repo/contracts/whiteboard-document';

type StackEntry = { id: string; kind: string; orderKey: string; zIndex?: number; parentId?: string | null };

const orderKeys = new Intl.Collator('en');
const isFrame = (kind: string) => kind === 'frame' || kind === 'panel';
const kindRank = (kind: string): number => {
  if (isFrame(kind)) return 0;
  if (kind === 'group') return 2;
  return kind === 'connector' ? 3 : 1;
};

export function whiteboardLayer(entry: StackEntry): number {
  return entry.zIndex ?? 0;
}

/** Back to front. Preserve the legacy kind and order-key precedence of the canvas. */
export function compareWhiteboardStack(left: StackEntry, right: StackEntry): number {
  return whiteboardLayer(left) - whiteboardLayer(right) || compareTiedLayers(left, right);
}

function compareTiedLayers(left: StackEntry, right: StackEntry): number {
  return kindRank(left.kind) - kindRank(right.kind) || compareWhiteboardOrderKeys(left, right);
}

export function compareWhiteboardOrderKeys(left: Pick<StackEntry, 'id' | 'orderKey'>, right: Pick<StackEntry, 'id' | 'orderKey'>): number {
  return orderKeys.compare(left.orderKey || left.id, right.orderKey || right.id)
    || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
}

/** A frame's background sits behind its contents, including inside nested groups. */
export function keepFramesBehindContents<T extends StackEntry>(ordered: T[]): T[] {
  if (!ordered.some(entry => entry.parentId)) return ordered;
  const byId = new Map(ordered.map(entry => [entry.id, entry]));
  const nearestFrame = new Map<string, string | null>();
  const emitted = new Set<string>();
  const waiting = new Map<string, T[]>();
  const result: T[] = [];

  const frameOf = (entry: T): string | null => {
    const path = new Set<string>();
    let parent = entry.parentId ? byId.get(entry.parentId) : undefined;
    while (parent && !isFrame(parent.kind) && !nearestFrame.has(parent.id)) {
      if (path.has(parent.id)) return null;
      path.add(parent.id);
      parent = parent.parentId ? byId.get(parent.parentId) : undefined;
    }
    const frame = parent ? (isFrame(parent.kind) ? parent.id : nearestFrame.get(parent.id)!) : null;
    for (const id of path) nearestFrame.set(id, frame);
    return frame;
  };

  for (const entry of ordered) {
    const frame = frameOf(entry);
    if (frame && !emitted.has(frame)) {
      const queue = waiting.get(frame) ?? [];
      queue.push(entry);
      waiting.set(frame, queue);
      continue;
    }
    // Drain deferred descendants iteratively so deeply nested frames are safe.
    const ready = [entry];
    while (ready.length) {
      const next = ready.pop()!;
      result.push(next);
      emitted.add(next.id);
      const children = waiting.get(next.id);
      if (children) {
        for (let index = children.length - 1; index >= 0; index--) ready.push(children[index]!);
        waiting.delete(next.id);
      }
    }
  }
  // An invalid or partial projection must never make a registered object disappear.
  return waiting.size ? result.concat(ordered.filter(entry => !emitted.has(entry.id))) : result;
}

export function orderWhiteboardStack<T extends StackEntry>(entries: readonly T[]): T[] {
  return keepFramesBehindContents([...entries].sort(compareWhiteboardStack));
}

export function allocateEdgeLayers(first: number, count: number): number[] | undefined {
  if (first < -WHITEBOARD_LAYER_LIMIT || first + count - 1 > WHITEBOARD_LAYER_LIMIT) return undefined;
  return Array.from({ length: count }, (_, index) => first + index);
}

/** Keep fixed objects untouched. Prefer distinct ranks and only reuse a rank
 * when existing anchors leave insufficient room and the tie-break can encode the order. */
export function assignWhiteboardLayers<T extends StackEntry>(
  entries: readonly T[],
  fixed: (entry: T, index: number) => boolean,
  allowTies = false,
): number[] | undefined {
  const ranks: number[] = [];
  const gap = (index: number) => allowTies && compareTiedLayers(entries[index - 1]!, entries[index]!) < 0 ? 0 : 1;
  let left = -1;
  for (let right = 0; right <= entries.length; right++) {
    const anchor = entries[right];
    if (anchor && !fixed(anchor, right)) continue;
    if (anchor) ranks[right] = whiteboardLayer(anchor);
    if (left === -1 && anchor) {
      for (let index = right - 1; index >= 0; index--) ranks[index] = ranks[index + 1]! - gap(index + 1);
    } else {
      for (let index = left + 1; index < right; index++) ranks[index] = index === 0 ? 0 : ranks[index - 1]! + gap(index);
    }
    if (anchor && right > 0 && ranks[right]! < ranks[right - 1]! + gap(right)) return undefined;
    left = right;
  }
  return ranks.every(rank => rank >= -WHITEBOARD_LAYER_LIMIT && rank <= WHITEBOARD_LAYER_LIMIT) ? ranks : undefined;
}
