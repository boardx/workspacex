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

// Palette and composition are picked independently so nearby projects need
// neither a saved thumbnail nor a request to an image service.
const palettes = [
  ['#271775', '#7254ff', '#ff5985', '#ffbc39', '#fff5dc'],
  ['#ffd439', '#ff632d', '#e93377', '#5232ca', '#fff6dc'],
  ['#ff7151', '#ffba31', '#9413a1', '#351883', '#ffefcf'],
  ['#92eada', '#06ad98', '#124edc', '#ff674e', '#fff3c9'],
  ['#3545e6', '#171373', '#ff5b32', '#ffd549', '#ffeecf'],
  ['#fab3e1', '#fd5986', '#6333dc', '#262273', '#fff59b'],
  ['#004948', '#00ac8b', '#b9ed41', '#ff7052', '#fff4d2'],
] as const;

export function projectCoverArtwork(name: string) {
  const seed = hashString(name.trim());
  const [paper, ink, accent, pop, light] = palettes[(seed >>> 2) % palettes.length]!;
  const paths: { d: string; fill: string; transform?: string }[] = [];
  function path(fill: string, d: string, transform?: string) {
    paths.push({ d, fill, transform });
  }
  function disc(fill: string, x: number, y: number, r: number) {
    path(fill, `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`);
  }
  function spark(fill: string, x: number, y: number, size: number) {
    path(fill, 'M0 -1Q.07 -.07 1 0Q.07 .07 0 1Q-.07 .07 -1 0Q-.07 -.07 0 -1Z',
      `translate(${x} ${y}) scale(${size})`);
  }

  switch ((seed >>> 6) % 4) {
    case 0: // Ideas radiating from one seed
      disc(ink, 48, 380, 240);
      disc(pop, 610, -25, 215);
      for (let i = 0; i < 12; i++) {
        const turn = `translate(320 180) rotate(${i * 30 + 10})`;
        path(i % 2 ? light : accent, 'M0 0C-28 -72 -70 -161 0 -172C70 -161 28 -72 0 0', turn);
        path(i % 2 ? pop : ink, 'M0 0V-172C70 -161 28 -72 0 0', turn);
      }
      disc(paper, 320, 180, 58);
      spark(light, 320, 180, 48);
      break;
    case 1: // Parallel strands changing direction together
      disc(ink, 90, 40, 174);
      disc(pop, 540, 357, 183);
      [accent, pop, light, paper, ink].forEach((fill, i) => {
        path(fill, 'M-10 265H134Q180 265 213 224L354 51Q396 0 456 0H650V31H456Q412 31 379 71L238 244Q196 296 134 296H-10Z',
          `translate(0 ${(i - 1) * 30})`);
      });
      disc(light, 333, 233, 45);
      disc(accent, 340, 226, 45);
      spark(light, 349, 219, 25);
      break;
    case 2: // Intersecting orbits
      disc(ink, 300, 173, 231);
      for (const angle of [-28, 28, 0]) {
        path(angle ? light : pop,
          'M-270 0a270 76 0 1 0 540 0a270 76 0 1 0 -540 0M-266 0a266 72 0 1 1 532 0a266 72 0 1 1 -532 0',
          `translate(320 180) rotate(${angle})`);
      }
      disc(pop, 320, 180, 94);
      disc(accent, 320, 180, 81);
      spark(light, 320, 180, 72);
      disc(pop, 190, 77, 22);
      disc(light, 484, 240, 14);
      break;
    default: // Folded geometric pinwheel
      disc(ink, 0, 0, 315);
      disc(accent, 640, 360, 315);
      [light, pop, ink, accent].forEach((fill, i) => {
        const turn = `translate(320 180) rotate(${i * 90 - 15})`;
        path(fill, 'M0 0V-158H158Q158 0 0 0Z', turn);
        path(i % 2 ? light : pop, 'M0 0V-158Q82 -79 0 0Z', turn);
      });
      disc(paper, 320, 180, 40);
      spark(light, 320, 180, 34);
  }
  spark(light, 94, 118, 36);
  spark(pop, 132, 76, 15);
  spark(light, 560, 264, 48);
  disc(light, 514, 302, 7);
  return { paper, paths, transform: seed & 1 ? 'translate(640 0) scale(-1 1)' : undefined };
}

export function projectArtwork(name: string): string {
  const { paper, paths, transform } = projectCoverArtwork(name);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
    <rect width="640" height="360" fill="${paper}"/>
    <g${transform ? ` transform="${transform}"` : ''}>
      ${paths.map(p => `<path d="${p.d}" fill="${p.fill}"${p.transform ? ` transform="${p.transform}"` : ''}/>`).join('')}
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
