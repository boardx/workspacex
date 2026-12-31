import { AidtCover } from '@repo/contracts/aidt-cover';
import { groupCoverArtwork, hashString, projectLandscape } from './localProjectArtwork';

const face = 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
const titleWidth = 480;

function segments(text: string, granularity: 'word' | 'grapheme'): string[] {
  if (typeof Intl.Segmenter !== 'function') return Array.from(text);
  return Array.from(new Intl.Segmenter(undefined, { granularity }).segment(text), part => part.segment);
}

function drawTitle(ctx: CanvasRenderingContext2D, title: string) {
  const words = segments(title, 'word');
  const width = (text: string) => ctx.measureText(text).width;
  for (const size of [88, 80, 72, 64, 56, 48, 44]) {
    ctx.font = `700 ${size}px ${face}`;
    // Keep complete words together. Only break a token that cannot fit on its own.
    const tokens = words.flatMap(word => width(word) > titleWidth ? segments(word, 'grapheme') : word);
    const lines = [''];
    for (const token of tokens) {
      const line = lines.length - 1;
      if (lines[line] && width(lines[line] + token) > titleWidth) {
        if (lines.length === 3) {
          lines.push(token);
          break;
        }
        lines.push(token.trimStart());
      } else {
        lines[line] = (lines[line] + token).trimStart();
      }
    }
    if (size > 44 && (lines.length > 3 || (size > 72 && lines.length > 2))) continue;
    if (lines.length > 3) {
      // Trim the displayed line only. The saved name always remains complete.
      lines.pop();
      const tail = segments(lines[2]!, 'grapheme');
      while (tail.length && width(tail.join('') + '…') > titleWidth) tail.pop();
      lines[2] = tail.join('').trimEnd() + '…';
    }
    ctx.textBaseline = 'middle';
    lines.forEach((line, i) => ctx.fillText(line.trim(), 64, 276 + (i - (lines.length - 1) / 2) * size * 1.2, titleWidth));
    return;
  }
}

function drawArtwork(ctx: CanvasRenderingContext2D, name: string, variant: 'project' | 'group') {
  const { sky, sun, hills, birds, waves } = projectLandscape(hashString(name));
  const group = variant === 'group' ? groupCoverArtwork(name, name) : null;
  const ink = group ? '#1c2035' : birds.stroke;
  const paper = group ? '#f7f6f2' : sky;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, 960, 540);
  ctx.fillStyle = ink;
  ctx.font = `700 26px ${face}`;
  ctx.fillText('AIDT', 64, 88);
  ctx.fillRect(64, 462, 480, 2);
  ctx.fillStyle = group ? group.colors[0] : sun.fill;
  ctx.fillRect(64, 458, 80, 10);
  ctx.fillRect(148, 458, 10, 10);

  // Frame the familiar project landscape or group monogram in a tall arch.
  ctx.save();
  ctx.beginPath();
  ctx.arc(748, 220, 156, Math.PI, 2 * Math.PI);
  ctx.lineTo(904, 470);
  ctx.lineTo(592, 470);
  ctx.clip();
  if (group) {
    const gradient = ctx.createLinearGradient(592, 470, 904, 64);
    gradient.addColorStop(0, group.colors[0]);
    gradient.addColorStop(1, group.colors[1]);
    ctx.fillStyle = gradient;
    ctx.fillRect(592, 64, 312, 406);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${group.size}px ${face}`;
    ctx.fillText(group.glyph, 748, 285, 238);
    ctx.translate(448, 104);
    for (const { points, opacity } of group.shapes) {
      ctx.globalAlpha = opacity;
      ctx.fill(new Path2D('M' + points + 'Z'));
    }
  } else {
    ctx.translate(446, 114);
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = birds.stroke;
    ctx.fillRect(0, -50, 640, 410);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(302, 78, sun.r + 12, 0, 2 * Math.PI);
    ctx.fillStyle = sun.fill;
    ctx.fill();
    for (const hill of hills) {
      ctx.fillStyle = hill.fill;
      ctx.globalAlpha = Number(hill.opacity ?? 1);
      ctx.fill(new Path2D(hill.d));
    }
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = sky;
    for (const wave of waves) {
      ctx.stroke(new Path2D(wave.d));
      ctx.translate(0, 12);
    }
  }
  ctx.restore();
  ctx.fillStyle = ink;
}

/** An explicit, device-only choice after image generation failed. Never calls a provider. */
export function createTitleCover(name: string, variant: 'project' | 'group'): string {
  const title = name.trim().replace(/\s+/g, ' ');
  if (!title) throw new Error('A title is required');
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  drawArtwork(ctx, title, variant);
  drawTitle(ctx, title);
  for (const quality of [0.92, 0.8, 0.64, 0.45]) {
    const jpeg = canvas.toDataURL('image/jpeg', quality);
    if (AidtCover.safeParse(jpeg).success) return jpeg;
  }
  throw new Error('Could not encode title cover');
}
