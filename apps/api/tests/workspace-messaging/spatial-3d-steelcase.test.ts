import { describe, expect, it } from "vitest";
import { STEELCASE_20_SPACES } from "@repo/contracts/steelcase-spaces";
import { AvatarConfig, SpatialOfficeConfig, SpatialTemplateSpec } from "@repo/contracts/workspace-spatial-3d";
import { defaultSpaceConfig, designSpatialOfficeWithAi } from "../../src/application/workspace-messaging/spatial-3d";

describe("Steelcase 20-Space Catalog, Avatar Config & AI Spatial Architect (Rounds 21-40)", () => {
  it("provides exactly 20 valid, distinct Steelcase 3D office spaces across all 5 zones and 4 size tiers", () => {
    expect(STEELCASE_20_SPACES).toHaveLength(20);
    const ids = new Set(STEELCASE_20_SPACES.map((s) => s.templateId));
    expect(ids.size).toBe(20);

    const zones = new Set(STEELCASE_20_SPACES.map((s) => s.steelcaseZone));
    expect([...zones].sort()).toEqual(["collaborate", "focus", "learn", "rejuvenate", "social"]);

    const sizes = new Set(STEELCASE_20_SPACES.map((s) => s.size));
    expect([...sizes].sort()).toEqual(["L", "M", "S", "XL"]);

    for (const space of STEELCASE_20_SPACES) {
      expect(SpatialTemplateSpec.safeParse(space).success).toBe(true);
    }
  });

  it("maps natural-language briefs to tailored Steelcase spaces, monitors, Sand3D props & social radii", () => {
    const warRoom = designSpatialOfficeWithAi("room", "room-1", "帮我布置一个 10 人暗夜敏捷作战室，配 KPI 和 CI 遥测大屏，加绿植和 Sand3D 原型");
    expect(warRoom.config.templateId).toBe("sc-09-agile-war-room");
    expect(warRoom.config.ambientLighting).toBe("neon_cyber");
    expect(warRoom.config.monitors.length).toBeGreaterThanOrEqual(4);
    expect(warRoom.config.props.some((p) => p.kind === "sand3d_glb")).toBe(true);
    expect(warRoom.rationale).toContain("SC-09");

    const cafe = designSpatialOfficeWithAi("room", "room-2", "来一个轻松的 WorkCafe 咖啡社交区");
    expect(cafe.config.templateId).toBe("sc-11-workcafe-bistro");
    expect(cafe.config.socialRadiusMeters).toBe(4.2);

    const maker = designSpatialOfficeWithAi("personal", "u-alice", "需要一个 Sand3D 工业原型创客坊");
    expect(maker.config.templateId).toBe("sc-16-sand3d-maker-garage");
  });

  it("strictly validates AvatarConfig and SpatialOfficeConfig schemas", () => {
    expect(AvatarConfig.safeParse({ skinTone: "#d8ab8e", hairStyle: "bun", accessory: "vr_visor" }).success).toBe(true);
    expect(AvatarConfig.safeParse({ skinTone: "not-a-hex" }).success).toBe(false);

    const def = defaultSpaceConfig("personal", "u-alice");
    expect(SpatialOfficeConfig.safeParse(def).success).toBe(true);
    expect(
      SpatialOfficeConfig.safeParse({
        ...def,
        monitors: Array.from({ length: 7 }, (_, i) => ({
          slotId: `m${i}`,
          title: `M${i}`,
          source: "kpi_dashboard",
          enabled: true,
        })),
      }).success,
    ).toBe(false);
  });
});
