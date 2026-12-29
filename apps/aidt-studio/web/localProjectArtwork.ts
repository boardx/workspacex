// The web picker renders inline SVG. The offline Studio uses the same geometry
// in an image URL, including before the project has an ID.
export function hashString(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  return hash >>> 0;
}

const landscapes = [
  ['#f5e9de', '#d77551', '#bd7656', '#934934', '#532f31'],
  ['#f4efdf', '#eeaa55', '#99aa7d', '#4a8070', '#184c49'],
  ['#f3ecf4', '#e79983', '#a7a0c7', '#766893', '#403758'],
  ['#e9f0f4', '#f39a6d', '#8eafc5', '#4c7b98', '#203f60'],
] as const;

const waves = Array.from({ length: 12 }, (_, i) => ({
  transform: `translate(0 ${i * 12})`,
  d: 'M-5 194 C178 199 198 303 395 303 S560 289 645 322',
}));

export function projectLandscape(hash: number) {
  const [sky, sun, far, mid, near] = landscapes[hash % landscapes.length]!;
  const horizon = 150 + (hash >>> 6) % 72;
  return {
    sky,
    transform: hash & 4096 ? 'translate(640 0) scale(-1 1)' : undefined,
    sun: { cx: 350 + (hash >>> 9) % 150, cy: 106, r: 58, fill: sun },
    hills: [
      { d: 'M0 156 Q70 93 122 117 T243 146 Q298 104 352 145 T510 141 Q570 91 640 116 V360 H0Z', fill: far, opacity: '.34' },
      { d: `M0 100 C96 108 167 232 332 ${horizon} S531 113 640 174 V360 H0Z`, fill: far },
      { d: 'M0 249 C125 207 222 304 407 222 S549 169 640 155 V360 H0Z', fill: mid },
      { d: 'M0 180 C190 189 215 291 395 290 S565 274 640 307 V360 H0Z', fill: near },
    ],
    waves,
    birds: {
      d: 'M173 76q8 -1 12 6q4 -9 13 -10 M216 58q6 0 9 5q2 -6 9 -8 M224 93q5 -1 7 3q3 -5 8 -6',
      stroke: near,
    },
  };
}

export function projectArtwork(name: string): string {
  const { sky, transform, sun, hills, waves, birds } = projectLandscape(hashString(name.trim()));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
    <rect width="640" height="360" fill="${sky}"/>
    <g${transform ? ` transform="${transform}"` : ''}>
      <circle cx="${sun.cx}" cy="${sun.cy}" r="${sun.r}" fill="${sun.fill}"/>
      ${hills.map(({ d, fill, opacity }) => `<path d="${d}" fill="${fill}"${opacity ? ` opacity="${opacity}"` : ''}/>`).join('')}
      <g stroke="${sky}" stroke-width="1.5" opacity=".45" fill="none">
        ${waves.map(wave => `<path transform="${wave.transform}" d="${wave.d}"/>`).join('')}
      </g>
      <path d="${birds.d}" stroke="${birds.stroke}" stroke-width="2.8" stroke-linecap="round" fill="none"/>
    </g>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export const DT_STEP_COLORS = [
  ["#4f46e5", "#6366f1"], ["#2563eb", "#60a5fa"], ["#16a34a", "#22c55e"],
  ["#ea580c", "#f59e0b"], ["#e11d48", "#f97316"], ["#991b1b", "#dc2626"],
] as const;

export function groupLabel(title: string) {
  const ordinal = title.match(/^第\s*([一二三四五六七八九十百零〇两0-9]{1,3})\s*组/u)?.[1]
    ?? title.match(/^Group\s+(\d{1,3})\b/i)?.[1];
  return { glyph: ordinal ?? Array.from(title)[0] ?? "+", size: ordinal?.length === 3 ? 118 : 150 };
}

// Keep the default group cover stable when the viewer joins or leaves the group.
export function groupCoverArtwork(seed: string, label: string) {
  const hash = hashString(seed || label || 'aidt');
  const offset = (hash >> 4) % 120;
  function hex(cx: number, cy: number, radius: number, opacity: number) {
    const points = Array.from({ length: 6 }, (_, i) => {
      const angle = (Math.PI / 3) * i + Math.PI / 6;
      return `${(cx + radius * Math.cos(angle)).toFixed(1)},${(cy + radius * Math.sin(angle)).toFixed(1)}`;
    }).join(' ');
    return { points, opacity };
  }
  return {
    colors: DT_STEP_COLORS[hash % DT_STEP_COLORS.length]!,
    ...groupLabel(label.trim()),
    shapes: [hex(470 + offset / 3, 90, 120, 0.12), hex(560, 260, 80, 0.1),
      hex(120 - offset / 4, 300, 90, 0.08), hex(330, 40, 46, 0.1)],
  };
}
