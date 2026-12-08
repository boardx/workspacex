import { readMindmapMetadata, type WhiteboardObject } from '@repo/whiteboard-core';
import type { BoardFabricStyle } from './fabric/board-fabric-object';

export const MINDMAP_TOPIC_PADDING = 14;

export const MINDMAP_TOPIC_SIZE = {
  root: { width: 224, height: 96 },
  branch: { width: 188, height: 80 },
  topic: { width: 176, height: 76 },
};

// Each lineage shares one accent. Deeper topics use a neutral surface so
// connection paths and first-level branches remain legible on large maps.
const BRANCH_PALETTE = [
  { stroke: '#536EE8', fill: '#EEF1FF', textColor: '#243881' },
  { stroke: '#188071', fill: '#E9F7F2', textColor: '#15534A' },
  { stroke: '#B16926', fill: '#FFF3E5', textColor: '#753F18' },
  { stroke: '#915DB8', fill: '#F6EDFC', textColor: '#63388B' },
  { stroke: '#B64D70', fill: '#FCEEF3', textColor: '#842A4A' },
  { stroke: '#337CA8', fill: '#EAF5FC', textColor: '#215275' },
] as const;

export function mindmapFabricStyles(objects: readonly WhiteboardObject[]): Map<string, Partial<BoardFabricStyle>> {
  const styles = new Map<string, Partial<BoardFabricStyle>>();
  const children = new Map<string, { id: string; to: string; order: string }[]>();
  const roots: string[] = [];

  for (const object of objects) {
    if (!object.extensionData?.mindmap) continue;
    const meta = readMindmapMetadata(object);
    if (meta?.role === 'node' && object.id === meta.treeId) roots.push(object.id);
    if (meta?.role !== 'edge' || !object.connector?.from || !object.connector.to) continue;
    const siblings = children.get(object.connector.from) ?? [];
    siblings.push({ id: object.id, to: object.connector.to, order: meta.siblingOrder });
    children.set(object.connector.from, siblings);
  }
  for (const siblings of children.values()) {
    siblings.sort((a, b) => a.order < b.order ? -1 : a.order > b.order ? 1 : a.id < b.id ? -1 : 1);
  }

  const visit = (id: string, depth: number, palette: typeof BRANCH_PALETTE[number]) => {
    if (styles.has(id)) return;
    styles.set(id, depth === 0
      ? { fill: '#20335C', textColor: '#FFFFFF', fontSize: 24, bold: true, alignment: 'center', radius: 18 }
      : { fill: depth === 1 ? palette.fill : '#FFFFFF', textColor: depth === 1 ? palette.textColor : '#27364C',
          stroke: palette.stroke, strokeWidth: depth === 1 ? 1.5 : 1, fontSize: depth === 1 ? 18 : 16,
          bold: depth === 1, alignment: 'center', radius: 14 });
    children.get(id)?.forEach((edge, index) => {
      const branch = depth === 0 ? BRANCH_PALETTE[index % BRANCH_PALETTE.length]! : palette;
      styles.set(edge.id, { stroke: branch.stroke, strokeWidth: depth === 0 ? 2.75 : 1.75 });
      visit(edge.to, depth + 1, branch);
    });
  };
  for (const root of roots) visit(root, 0, BRANCH_PALETTE[0]);
  return styles;
}
