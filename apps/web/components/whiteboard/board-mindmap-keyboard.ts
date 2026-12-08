import { readMindmapTree, type WhiteboardObject } from '@repo/whiteboard-core';

type TopicKey = 'Tab' | 'Enter' | 'F2' | 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';
type TopicIntent =
  | { type: 'rename' | 'add-child' | 'add-sibling' | 'stay' }
  | { type: 'select'; id: string };

export function isMindmapTopicKey(key: string): key is TopicKey {
  return key === 'Tab' || key === 'Enter' || key === 'F2' ||
    key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown';
}

/** Resolve only keys owned by the selected topic. The caller owns focus and write permissions. */
export function mindmapTopicIntent(
  key: TopicKey,
  selectedId: string,
  treeId: string,
  objects: readonly WhiteboardObject[],
  hiddenIds: ReadonlySet<string>,
): TopicIntent {
  if (key === 'Tab') return { type: 'add-child' };
  if (key === 'F2' || (key === 'Enter' && selectedId === treeId)) return { type: 'rename' };
  if (key === 'Enter') return { type: 'add-sibling' };

  const tree = readMindmapTree(objects, treeId);
  const parent = tree.incoming.get(selectedId)?.connector?.from;

  const visible = (id: string) => !hiddenIds.has(id) && !tree.nodes.get(id)?.hidden;
  const siblings = parent ? (tree.children.get(parent) ?? []).filter(visible) : [];
  const index = siblings.indexOf(selectedId);
  const next = key === 'ArrowLeft' ? parent
    : key === 'ArrowRight' ? tree.children.get(selectedId)?.find(visible)
    : siblings[index + (key === 'ArrowUp' ? -1 : 1)];
  return next && visible(next) ? { type: 'select', id: next } : { type: 'stay' };
}
