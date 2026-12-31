import type { AvatarMotion } from "./motion";

export interface PortraitFrame {
  preset: string;
  turn: number;
  talking: boolean;
  pose: ReturnType<AvatarMotion["read"]>["pose"];
}

// Always compare to the last frame actually drawn. Small movements thus
// accumulate, but tracking noise and packet sequence changes do not repaint.
export function needsPortrait(previous: PortraitFrame | undefined, next: PortraitFrame) {
  if (!previous || previous.preset !== next.preset || previous.turn !== next.turn) return true;
  const a = previous.pose, b = next.pose;
  if (!a || !b) return a !== b || previous.talking !== next.talking;
  return Math.abs(a.yaw - b.yaw) > 0.06 || Math.abs(a.pitch - b.pitch) > 0.06 ||
    Math.abs(a.roll - b.roll) > 0.06 || Math.abs(a.blink - b.blink) > 0.25 ||
    Math.abs(a.mouth - b.mouth) > 0.12 || Math.abs(a.smile - b.smile) > 0.15 ||
    Math.abs(a.gazeX - b.gazeX) > 0.15;
}

// Measure the cost of a batch, including a delayed animation callback after an
// asynchronous GPU submission. Ignore periods when nothing was submitted.
export class PortraitBudget {
  private previous?: number;
  private lastCost = 0;
  private slow = 0;
  private stableSince?: number;
  private constrained = false;
  private cursor = 0;

  get overloaded() { return this.constrained; }

  render(now: number, views: ReadonlySet<(now: number) => boolean>, clock = () => performance.now()) {
    if (this.previous !== undefined) this.observe(now, now - this.previous);
    this.previous = undefined;
    const batch = Array.from(views);
    const start = clock();
    let drawn = false;
    for (let i = 0; i < batch.length; i++) {
      const index = this.cursor % batch.length;
      this.cursor = index + 1;
      if (!batch[index]!(now)) continue;
      drawn = true;
      // Return to input, audio and signalling between expensive portraits.
      // Start with the next tile on the next frame so none can starve.
      if (clock() - start >= 9) break;
    }
    if (drawn) {
      this.previous = now;
      this.lastCost = clock() - start;
    }
  }

  private observe(now: number, gap: number) {
    if (this.lastCost >= 18 || gap > 55) {
      this.stableSince = undefined;
      if (++this.slow >= 2 || this.lastCost >= 80) this.constrained = true;
    } else {
      this.slow = 0;
      this.stableSince ??= now;
      if (now - this.stableSince >= 6000) this.constrained = false;
    }
  }

  quality(count: number, small: boolean, speaking: boolean, reduced: boolean) {
    const compact = count > 6;
    if (reduced || this.constrained) {
      return { size: count > 1 ? 192 : 320, fps: reduced ? 3 : speaking ? 8 : 5 };
    }
    return {
      size: compact ? 192 : 448,
      fps: (compact || small) && !speaking ? 8 : count > 2 ? 15 : 30,
    };
  }
}
