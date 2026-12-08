import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createWhiteboardDocument, createStickyBatchEnvelope, BoardCommandPort, readObjects } from '@repo/whiteboard-core';
import type { Board } from '@/lib/live-whiteboard';
import { BoardCoverDialog } from '@/components/whiteboard/board-cover-dialog';
import { readReadonlyBoardSnapshot } from '@/lib/whiteboard-readonly-snapshot';
import { renderCanonicalBoardImage } from '@/components/whiteboard/board-canonical-image';

vi.mock('@/lib/api-client', () => ({ getStoredSessionToken: () => 'fixture-token' }));
vi.mock('@/lib/whiteboard-readonly-snapshot', () => ({ readReadonlyBoardSnapshot: vi.fn() }));
vi.mock('@/components/whiteboard/board-canonical-image', () => ({ renderCanonicalBoardImage: vi.fn() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Board cover selection', () => {
  it('saves a keyboard-adjustable region in board coordinates and can reset to automatic', async () => {
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = vi.fn(() => 'blob:cover-fixture');
      static revokeObjectURL = vi.fn();
    });
    const board: Board = {
      id: '57d83843-21e2-40ae-8c1c-571d0ad63c80', name: '团队白板', ownerId: 'owner', role: 'owner', archived: false,
      lifecycleRevision: 0, tagsRevision: 0, tagIds: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    const doc = createWhiteboardDocument();
    new BoardCommandPort(doc).dispatch(createStickyBatchEnvelope({ boardId: board.id, clientId: 'cover-test', gestureId: 'create',
      items: [{ id: 'note', text: 'Main area', geometry: { x: 0, y: 0, width: 200, height: 160, rotation: 0 } }], color: { custom: '#FFF0A0' } }));
    const objects = readObjects(doc);
    doc.destroy();
    vi.mocked(readReadonlyBoardSnapshot).mockResolvedValue({ revision: { epoch: 1, seq: 1 }, role: 'owner', archived: false, objects });
    vi.mocked(renderCanonicalBoardImage).mockResolvedValue({ blob: new Blob(), width: 640, height: 360, bounds: { x: 100, y: 200, width: 800, height: 450 } });
    const onSave = vi.fn(), onClose = vi.fn();
    const view = render(<BoardCoverDialog board={board} busy={false} onSave={onSave} onClose={onClose} />);
    await screen.findByRole('img', { name: '白板全景' });
    fireEvent.change(screen.getByRole('slider', { name: '缩放' }), { target: { value: '200' } });
    fireEvent.change(screen.getByRole('slider', { name: '水平位置' }), { target: { value: '75' } });
    fireEvent.change(screen.getByRole('slider', { name: '垂直位置' }), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: '保存封面' }));
    const region = { x: 400, y: 200, width: 400, height: 225 };
    expect(onSave).toHaveBeenCalledWith(region);
    view.rerender(<BoardCoverDialog board={{ ...board, coverRegion: region }} busy={false} onSave={onSave} onClose={onClose} />);
    await screen.findByRole('img', { name: '白板全景' });
    fireEvent.click(screen.getByRole('button', { name: '恢复自动取景' }));
    expect(onSave).toHaveBeenLastCalledWith(null);
  });
});
