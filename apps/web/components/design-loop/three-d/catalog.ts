export type Asset = Readonly<{
  id: string;
  title: string;
  description: string;
  terms: readonly string[];
  use: "base" | "vehicle" | "object";
  dimensions: readonly [number, number, number];
  url: string;
  attribution: string;
  license?: string;
  geometry?: ArrayBuffer;
}>;

const gallery = "https://sand3d.sandflow.ai/gallery.html";
export const library: readonly Asset[] = [
  {
    id: "sand3d-bracket", title: "双孔底板", description: "双孔台座 · 孔距 50 mm",
    terms: ["底板", "支架", "传感器", "安装", "台座", "bracket", "mount", "plate", "sensor"],
    use: "base", dimensions: [80, 6, 40], url: "https://sand3d.sandflow.ai/start/install.html#write-the-first-program",
    attribution: "Sandflow · Thibault Neveu、Andréa Loy",
  },
  {
    id: "pickup", title: "皮卡车", description: "带车厢和车轮的整车",
    terms: ["皮卡", "车子", "汽车", "车辆", "车体", "货车", "运输", "car", "pickup", "truck", "vehicle"],
    use: "vehicle", dimensions: [120, 49.002, 45.449], url: "https://sketchfab.com/3d-models/beec98230c8b4c66adcabbea825f4878",
    attribution: "Pickup Truck · sbastuff，经 Sandflow 改写、WorkspaceX 转为 GLB", license: "CC BY 4.0",
  },
  {
    id: "hovercar", title: "悬浮车", description: "科幻交通工具 · 整车外形",
    terms: ["悬浮车", "飞车", "车子", "汽车", "车辆", "未来", "科幻", "hovercar", "car", "vehicle", "sci-fi"],
    use: "vehicle", dimensions: [120, 23.12, 120], url: "https://sketchfab.com/3d-models/ccf989e3acdc4483a88df146dcfd7ca0",
    attribution: "hovercar · RheeceSyson，经 Sandflow 改写、WorkspaceX 转为 GLB", license: "CC BY 4.0",
  },
  {
    id: "A6", title: "落地工作灯", description: "灯罩、两段灯臂与底座",
    terms: ["工作灯", "照明", "室内", "落地灯", "灯", "lamp", "light", "lighting"],
    use: "object", dimensions: [826, 1226, 290], url: gallery,
    attribution: "Sandflow / Articraft-10K · rec_articulated_task_lamp_e3b37e132fda4a8b848be4c5ba370d7e", license: "CC BY 4.0",
  },
  {
    id: "A3", title: "双门冰箱", description: "独立箱体与双门",
    terms: ["冰箱", "冷藏", "厨房", "家电", "fridge", "refrigerator", "kitchen"],
    use: "object", dimensions: [579, 1420, 613], url: gallery,
    attribution: "Sandflow / Articraft-10K · rec_refrigerator_with_hinged_doors_eafdd7d9813b42fa80e8e2e8ff778665", license: "CC BY 4.0",
  },
  {
    id: "A5", title: "滑板", description: "带轮组的滑板组件",
    terms: ["滑板", "运动", "轮子", "skateboard", "sports", "wheel"],
    use: "object", dimensions: [800, 108, 360], url: gallery,
    attribution: "Sandflow / Articraft-10K · rec_skateboard_b74cde82df474176b7005c584ba8eb13", license: "CC BY 4.0",
  },
  {
    id: "A8", title: "相机三脚架", description: "三脚架与云台装配",
    terms: ["三脚架", "相机", "摄像", "摄影", "支架", "tripod", "camera", "mount"],
    use: "object", dimensions: [845, 1479, 745], url: gallery,
    attribution: "Sandflow / Articraft-10K · rec_tripodmounted_device_a0b63454b90945138129d93d176264fc", license: "CC BY 4.0",
  },
  {
    id: "A11", title: "旋盖水瓶", description: "带旋盖的随身容器",
    terms: ["水瓶", "瓶子", "容器", "便携", "水杯", "bottle", "container", "drink"],
    use: "object", dimensions: [170, 317, 170], url: gallery,
    attribution: "Sandflow / Articraft-10K · rec_screwcap_bottle_aa1625790e9e4236941bc4c2650955de", license: "CC BY 4.0",
  },
];

export type Part = Readonly<{
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}> & ({ kind: "asset"; asset: Asset } | { kind: "forma"; glb: ArrayBuffer; parameters: Record<string, number | string> });

export type Version = { id: number; label: string; asset?: Asset; parts: readonly Part[]; detail: string };

function termMatches(text: string, term: string) {
  if (!/^[a-z0-9-]+$/.test(term)) return text.includes(term);
  return text.split(/[^a-z0-9-]+/).includes(term);
}

export function searchLibrary(prompt: string, context: string, parts: readonly Part[]) {
  const query = prompt.trim().toLowerCase();
  const scene = [context, ...parts.map((part) => part.label)].join(" ").toLowerCase();
  const keywords = library.flatMap((asset) => asset.terms);
  const explicit = keywords.some((term) => termMatches(query, term));
  const adjustsScene = /(?:长(?:度)?|宽(?:度)?|缩到|缩小|放大|紧凑|\b(?:width|length|scale|compact)\b)/iu.test(query);
  const request = explicit ? query : !query || adjustsScene ? scene : "";
  return library
    .map((asset, index) => {
      const matches = asset.terms.filter((term) => termMatches(request, term));
      const contextMatch = asset.terms.some((term) => termMatches(scene, term));
      return { asset, matches, score: matches.reduce((sum, term) => sum + term.length, 0) + (contextMatch ? 0.25 : 0), index };
    })
    .filter(({ matches }) => !query || matches.length > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);
}

export function placeAsset(asset: Asset, previous: readonly Part[], scale = 1, yaw = 0): Part {
  const base = asset.use === "base";
  const width = Math.max(asset.dimensions[0], asset.dimensions[2]) * scale;
  const currentEdge = Math.max(0, ...previous.map((part) => {
    const span = part.kind === "asset" ? Math.max(part.asset.dimensions[0], part.asset.dimensions[2]) * part.scale : Number(part.parameters.width ?? 0);
    return part.x + span / 2;
  }));
  return {
    id: asset.id, label: base ? "Sand3D 双孔底板" : asset.title, kind: "asset", asset,
    scale, yaw, x: previous.length && !base ? currentEdge + width * 0.7 : 0, y: 0, z: 0,
  };
}

export function makeVariants(prompt: string, asset: Asset, scene: readonly Part[], nextId: number, alternate?: Asset): Version[] {
  const target = prompt.match(/(长(?:度)?|length|宽(?:度)?|width)\s*(?:为|=|：|:)?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米|m|米)?/iu);
  const raw = target ? Number(target[2]) * (/^(cm|厘米)$/i.test(target[3] ?? "") ? 10 : /^(m|米)$/i.test(target[3] ?? "") ? 1000 : 1) : undefined;
  const compact = /小型|紧凑|便携|compact|small/i.test(prompt);
  const profiles = [
    { label: "标准装配", template: asset, ratio: 1, yaw: 0 },
    { label: "紧凑排列", template: asset, ratio: 0.82, yaw: 18 },
    { label: alternate ? "替代素材" : "斜向展示", template: alternate ?? asset, ratio: alternate ? 1 : 1.12, yaw: -32 },
  ];
  return profiles.map(({ label, template, ratio, yaw }, index) => {
    const baseline = scene.filter((part) => part.id !== asset.id && part.id !== template.id);
    const span = Math.max(template.dimensions[0], template.dimensions[2]);
    const measuredAxis = /^(宽|width)/i.test(target?.[1] ?? "") ? template.dimensions[2] : span;
    const requested = raw && raw >= 1 && raw <= 100_000 ? raw / measuredAxis : undefined;
    const scale = requested ?? (compact ? 0.75 : 1) * ratio;
    const companions = template.use === "base"
      ? baseline.map((part) => part.kind === "forma" ? { ...part, y: template.dimensions[1] * scale } : part)
      : baseline;
    return {
      id: nextId + index, label, asset: template, parts: [...companions, placeAsset(template, companions, scale, yaw)],
      detail: `约 ${Math.round(span * scale)} mm · ${yaw === 0 ? "正向" : `${yaw}°`}`,
    };
  });
}
