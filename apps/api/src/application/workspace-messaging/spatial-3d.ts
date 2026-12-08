import {
  AvatarConfig,
  SpatialOfficeConfig,
  type SpatialMonitorConfig,
  type SpatialPropPlacement,
} from "@repo/contracts/workspace-spatial-3d";
import { findSteelcaseSpace, STEELCASE_20_SPACES } from "@repo/contracts/steelcase-spaces";
import type { Principal } from "../../domain/principal";

export const WORKSPACE_SPATIAL_3D = Symbol("WorkspaceSpatial3d");

export const DEFAULT_AVATAR: AvatarConfig = AvatarConfig.parse({});

export function defaultSpaceConfig(scopeKind: "personal" | "room", scopeId: string): SpatialOfficeConfig {
  const tpl = findSteelcaseSpace(scopeKind === "personal" ? "sc-02-nordic-deep-desk" : "sc-07-warm-timber-studio");
  return SpatialOfficeConfig.parse({
    scopeKind,
    scopeId,
    templateId: tpl.templateId,
    customName: tpl.name,
    ambientLighting: "daylight",
    monitors: [...tpl.defaultMonitors],
    props: [...tpl.defaultProps],
    aiHostEnabled: true,
    socialRadiusMeters: 3.2,
  });
}

/**
 * AI Spatial Architect (Steelcase 5-Zone Theory + Multi-Monitor Telemetry + Sand3D Props):
 * Translates natural language spatial briefs into a complete, ready-to-render 3D office config.
 */
export function designSpatialOfficeWithAi(
  scopeKind: "personal" | "room",
  scopeId: string,
  prompt: string,
): { config: SpatialOfficeConfig; rationale: string } {
  const q = prompt.toLowerCase();

  let pickedId = scopeKind === "personal" ? "sc-02-nordic-deep-desk" : "sc-07-warm-timber-studio";
  if (/(暗夜|极客|代码|研发|夜间|cyber|coder|night|dark)/i.test(q)) {
    pickedId = /(作战|多屏|大屏|指挥|6|10|团队)/i.test(q) ? "sc-09-agile-war-room" : "sc-03-midnight-coder-den";
  } else if (/(指挥|组织大脑|ai|command|遥测|监控)/i.test(q)) {
    pickedId = "sc-17-ai-command-center";
  } else if (/(咖啡|社交|茶水|聊天|cafe|bistro|social)/i.test(q)) {
    pickedId = /(全员|广场|大|20)/i.test(q) ? "sc-14-townhall-plaza" : "sc-11-workcafe-bistro";
  } else if (/(绿植|花园|生态|自然|森林|garden|biophilic)/i.test(q)) {
    pickedId = "sc-12-biophilic-atrium";
  } else if (/(露台|庆功|屋顶|rooftop|terrace)/i.test(q)) {
    pickedId = "sc-13-rooftop-terrace";
  } else if (/(演讲|全员|发布|demo|stage|all-hands|20|24)/i.test(q)) {
    pickedId = "sc-18-amphitheater-stage";
  } else if (/(工业|硬件|sand3d|原型|创客|maker|3d模型)/i.test(q)) {
    pickedId = "sc-16-sand3d-maker-garage";
  } else if (/(董事|战略|高层|boardroom|executive)/i.test(q)) {
    pickedId = "sc-10-executive-boardroom";
  } else if (/(禅|日式|安静|书房|zen|study|图书馆|休息|冥想)/i.test(q)) {
    pickedId = /(休息|冥想|图书|rejuvenate|lounge)/i.test(q) ? "sc-19-quiet-library-lounge" : "sc-04-zen-tatami-study";
  } else if (/(落日|晚霞|loft|沙龙|sunset)/i.test(q)) {
    pickedId = "sc-20-sunset-loft-lounge";
  } else if (/(玻璃|通透|现代|glass)/i.test(q)) {
    pickedId = "sc-08-glass-pavilion";
  } else if (/(多屏|协同|media|数据屏|评审)/i.test(q)) {
    pickedId = "sc-06-media-scape-pod";
  } else if (/(专注|单人|安静|pod|focus|1人)/i.test(q)) {
    pickedId = "sc-01-brody-focus-pod";
  } else if (/(共创|工作坊|设计思维|workshop|lab)/i.test(q)) {
    pickedId = "sc-15-design-thinking-lab";
  } else if (/(篝火|快闪|4人|huddle|campfire)/i.test(q)) {
    pickedId = "sc-05-campfires-huddle";
  }

  const tpl = STEELCASE_20_SPACES.find((s) => s.templateId === pickedId) ?? findSteelcaseSpace(pickedId);
  const lighting: SpatialOfficeConfig["ambientLighting"] =
    /(暗夜|夜|cyber|neon|未来|指挥)/i.test(q)
      ? "neon_cyber"
      : /(落日|暖|sunset|咖啡)/i.test(q)
        ? "warm_sunset"
        : /(深色|专注舱)/i.test(q)
          ? "night_focus"
          : "daylight";

  const monitors: SpatialMonitorConfig[] = [...tpl.defaultMonitors];
  if (/(ci|代码|pr|构建|研发)/i.test(q) && !monitors.some((m) => m.source === "code_metrics") && monitors.length < 6) {
    monitors.push({ slotId: `mon-extra-${monitors.length}`, title: "CI/CD 研发遥测", source: "code_metrics", enabled: true });
  }
  if (/(kpi|数据|营收|指标|dashboard)/i.test(q) && !monitors.some((m) => m.source === "kpi_dashboard") && monitors.length < 6) {
    monitors.push({ slotId: `mon-extra-${monitors.length}`, title: "实时 KPI 数据大屏", source: "kpi_dashboard", enabled: true });
  }
  if (/(燃尽|sprint|冲刺|进度)/i.test(q) && !monitors.some((m) => m.source === "burndown_chart") && monitors.length < 6) {
    monitors.push({ slotId: `mon-extra-${monitors.length}`, title: "Sprint 燃尽曲线", source: "burndown_chart", enabled: true });
  }

  const props: SpatialPropPlacement[] = [...tpl.defaultProps];
  if (/(绿植|植物|花|plant)/i.test(q) && !props.some((p) => p.kind === "plant")) {
    props.push({ propId: "ai-plant-1", kind: "plant", label: "亲生物绿植", x: -3.5, y: 0, z: -2.4, yawDeg: 0, scale: 1.15 });
  }
  if (/(咖啡|吧台|coffee)/i.test(q) && !props.some((p) => p.kind === "coffee_bar")) {
    props.push({ propId: "ai-coffee-1", kind: "coffee_bar", label: "WorkCafé 咖啡台", x: 3.8, y: 0, z: -2.5, yawDeg: -20, scale: 1 });
  }
  if (/(sand3d|模型|原型|支架)/i.test(q) && !props.some((p) => p.kind === "sand3d_glb")) {
    props.push({ propId: "ai-sand3d-1", kind: "sand3d_glb", label: "Sand3D 3D 原型", sand3dAssetId: "sand3d-bracket", x: 0, y: 1.05, z: 0.5, yawDeg: 20, scale: 1.3 });
  }

  const config = SpatialOfficeConfig.parse({
    scopeKind,
    scopeId,
    templateId: tpl.templateId,
    customName: `${tpl.name} · AI 定制`,
    ambientLighting: lighting,
    monitors: monitors.slice(0, 6),
    props: props.slice(0, 24),
    aiHostEnabled: true,
    socialRadiusMeters: tpl.steelcaseZone === "social" ? 4.2 : tpl.steelcaseZone === "focus" ? 2.4 : 3.2,
  });

  const rationale = `基于 Steelcase「${tpl.steelcaseZone}」空间理论，为你匹配 ${tpl.code}「${tpl.name}」（${tpl.size} 尺寸 · 容纳 ${tpl.capacity} 人），配置了 ${config.monitors.length} 块实时数据大屏与 ${config.props.length} 处空间家具/Sand3D 道具，并将近场社交圈半径设为 ${config.socialRadiusMeters}m。`;
  return { config, rationale };
}

export interface WorkspaceSpatial3dService {
  getAvatar(actor: Principal, targetUserId: string): Promise<AvatarConfig>;
  saveMyAvatar(actor: Principal, input: Omit<AvatarConfig, "userId" | "updatedAt">): Promise<AvatarConfig>;
  getSpaceConfig(actor: Principal, scopeKind: "personal" | "room", scopeId: string): Promise<SpatialOfficeConfig>;
  saveSpaceConfig(actor: Principal, input: Omit<SpatialOfficeConfig, "spaceConfigId" | "updatedAt">): Promise<SpatialOfficeConfig>;
  aiDesignSpace(actor: Principal, scopeKind: "personal" | "room", scopeId: string, prompt: string): Promise<{ config: SpatialOfficeConfig; rationale: string }>;
}
