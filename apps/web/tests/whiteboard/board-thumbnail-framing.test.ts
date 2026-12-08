import { describe, expect, it } from 'vitest';
import { resolveBoardThumbnailBounds } from '@/components/whiteboard/board-thumbnail-framing';

const box = (x: number, y: number, width = 100, height = 80) => ({ x, y, width, height });

describe('Board thumbnail framing', () => {
  it('preserves the dominant subject when a far-away note would make it tiny', () => {
    const subjects = [box(0, 0), box(120, 0), box(0, 120), box(120, 120), box(5000, 0)];
    const crop = resolveBoardThumbnailBounds(subjects, box(-24, -24, 5148, 248), null);
    expect(crop.width / crop.height).toBeCloseTo(16 / 9);
    expect(crop.x + crop.width).toBeGreaterThan(220);
    expect(crop.x + crop.width).toBeLessThan(500);
  });

  it('retains the whole board when separated areas carry comparable content', () => {
    const subjects = [box(0, 0), box(110, 0), box(4000, 0), box(4110, 0)];
    const crop = resolveBoardThumbnailBounds(subjects, box(-24, -24, 4258, 128), null);
    expect(crop.x).toBeLessThanOrEqual(0);
    expect(crop.x + crop.width).toBeGreaterThanOrEqual(4210);
  });

  it('uses the selected cover exactly, and falls back when it becomes detached from the board', () => {
    const subjects = [box(0, 0), box(120, 0)];
    const full = box(-24, -24, 268, 128);
    const manual = box(120, 0, 160, 90);
    expect(resolveBoardThumbnailBounds(subjects, full, manual)).toEqual(manual);
    expect(resolveBoardThumbnailBounds(subjects, full, box(5000, 5000, 160, 90))).toEqual(resolveBoardThumbnailBounds(subjects, full, null));
  });
});
