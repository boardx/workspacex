import { renderCanonicalBoardImage } from '../components/whiteboard/board-canonical-image';
import type { BoardImageBounds } from '../components/whiteboard/board-canonical-image';
import type { WhiteboardObject } from '@repo/whiteboard-core';

export interface BoardThumbnailRenderInput {
  boardId: string;
  objects: readonly WhiteboardObject[];
  cover: BoardImageBounds | null;
  images: Record<string, { mime: string; base64: string }>;
}

declare global {
  interface Window {
    renderBoardThumbnail(input: BoardThumbnailRenderInput): Promise<string | null>;
  }
}

window.renderBoardThumbnail = async ({ boardId, objects, cover, images }) => {
  if (!objects.some(object => !object.hidden)) return null;
  const { blob } = await renderCanonicalBoardImage({
    boardId, objects, maxWidth: 640, maxHeight: 360, thumbnail: { cover },
    readImage: ({ assetId }) => {
      const image = images[assetId];
      return image && new Blob([Uint8Array.from(atob(image.base64), character => character.charCodeAt(0))], { type: image.mime });
    },
  });
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',')[1]!);
    reader.readAsDataURL(blob);
  });
};
