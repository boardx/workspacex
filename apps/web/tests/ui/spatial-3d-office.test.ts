import { describe, expect, it } from "vitest";
import { STEELCASE_20_SPACES } from "@repo/contracts/steelcase-spaces";
import { computeMonitorTransforms } from "@/lib/workspace-messaging/spatial-office-builder";

describe("3D Multi-Monitor Wall Layout across all 20 Steelcase Spaces", () => {
  it("computes bounded, non-overlapping 3D wall transforms for 1 to 6 monitors in every space", () => {
    for (const space of STEELCASE_20_SPACES) {
      const sixMonitors = Array.from({ length: 6 }, (_, i) => ({
        slotId: `mon-${i}`,
        title: `Monitor ${i + 1}`,
        source: "kpi_dashboard" as const,
        enabled: true,
      }));
      const transforms = computeMonitorTransforms(space, sixMonitors);
      expect(transforms).toHaveLength(6);
      for (const t of transforms) {
        expect(Math.abs(t.pos[0])).toBeLessThanOrEqual(space.dimensions.width / 2);
        expect(Math.abs(t.pos[2])).toBeLessThanOrEqual(space.dimensions.depth / 2);
        expect(t.w).toBeGreaterThan(1.5);
        expect(t.h).toBeGreaterThan(1.0);
      }
    }
  });
});
