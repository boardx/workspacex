import { t } from './i18n';

export interface ScreenPlan {
  title: string;
  subtitle: string;
  accent: string;
  layout: 'mobile' | 'desktop';
  sections: { title: string; body: string }[];
  cta: string;
}

function validPlan(value: ScreenPlan | undefined): value is ScreenPlan {
  return !!value && ['desktop', 'mobile'].includes(value.layout) &&
    [value.title, value.subtitle, value.cta].every(s => typeof s === 'string') &&
    /^#[a-f0-9]{6}$/i.test(value.accent) &&
    Array.isArray(value.sections) && value.sections.length > 0 && value.sections.length <= 6 &&
    value.sections.every(item => item && typeof item.title === 'string' && typeof item.body === 'string');
}

// Draw text directly onto a raster. Model content never becomes DOM, CSS or external resources.
export function screenPreview(plan: ScreenPlan | undefined, style: string) {
  if (!validPlan(plan)) throw new Error(t('未获得完整的界面方案，请调整提示词。', 'Incomplete UI plan. Revise your prompt.'));
  const mobile = plan.layout === 'mobile';
  const schematic = style === 'wireframe';
  const accent = schematic ? '#364152' : plan.accent;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(accent.slice(i, i + 2), 16));
  const onAccent = r * 0.299 + g * 0.587 + b * 0.114 > 155 ? '#151a25' : '#ffffff';
  const ink = '#192436', secondary = '#536178', line = '#dce2eb';
  const width = mobile ? 414 : 1024;
  const rowH = mobile ? 106 : 110;
  const top = mobile ? 172 : 184;
  const height = Math.max(mobile ? 746 : 650, top + plan.sections.length * rowH + 114);
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(t('当前浏览器无法绘制原型。', 'This browser cannot draw prototypes.'));
  ctx.scale(2, 2);
  const rect = (x: number, y: number, w: number, h: number, fill: string, radius = 0, border = '') => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, schematic ? Math.min(3, radius) : radius);
    ctx.fillStyle = fill;
    ctx.fill();
    if (border) {
      ctx.strokeStyle = border;
      ctx.stroke();
    }
  };
  const label = (raw: string, x: number, y: number, maxWidth: number, size: number, weight = 500,
    color = ink, maxLines = 1, align: CanvasTextAlign = 'left') => {
    ctx.font = weight + ' ' + size + 'px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = align;
    const chars = Array.from(raw.trim().replace(/\s+/g, ' '));
    for (let row = 0; row < maxLines && chars.length; row++) {
      let text = '';
      while (chars.length && ctx.measureText(text + chars[0]).width <= maxWidth) text += chars.shift();
      if (row === maxLines - 1 && chars.length) {
        while (text && ctx.measureText(text + '…').width > maxWidth) text = Array.from(text).slice(0, -1).join('');
        text += '…';
      }
      ctx.fillText(text, x, y + row * (size + 5));
    }
  };
  const pad = mobile ? 20 : 40;
  const left = mobile ? pad : 270;
  const content = width - left - pad;
  rect(0, 0, width, height, schematic ? '#fff' : '#f4f6fa');
  if (mobile) {
    label('9:41', pad, 26, 64, 14, 650);
    for (let i = 0; i < 4; i++) rect(width - 77 + i * 5, 23 - i * 3, 3, 4 + i * 3, ink, 1);
    rect(width - 47, 15, 23, 12, '#ffffff', 3, ink);
    rect(width - 45, 17, 18, 8, ink, 2);
    rect(width - 22, 18, 2, 6, ink, 1);
  } else {
    rect(0, 0, 230, height, '#ffffff');
    rect(229, 0, 1, height, line);
    rect(24, 28, 30, 30, accent, 8);
    rect(31, 35, 16, 16, onAccent, 5);
    rect(36, 40, 6, 6, accent, 2);
    label(plan.title, 66, 49, 145, 18, 700);
    plan.sections.forEach((section, i) => {
      if (!i) rect(14, 98, 202, 42, accent, 9);
      label(section.title, 32, 125 + 52 * i, 168, 15, i ? 500 : 650, i ? secondary : onAccent);
    });
  }
  label(plan.title, left, mobile ? 84 : 85, content, mobile ? 27 : 34, 700);
  label(plan.subtitle, left, mobile ? 115 : 124, content, mobile ? 15 : 17, 400, secondary, 2);
  plan.sections.forEach((section, index) => {
    const y = top + rowH * index;
    const x = left + (mobile ? 61 : 76);
    rect(left, y, content, rowH - 12, '#ffffff', 14, schematic ? secondary : line);
    rect(left + 16, y + 18, mobile ? 32 : 40, mobile ? 32 : 40, accent, 9);
    label(String(index + 1).padStart(2, '0'), left + (mobile ? 32 : 36), y + (mobile ? 39 : 43), 32, 14, 700, onAccent, 1, 'center');
    label(section.title, x, y + 33, width - pad - x - 28, mobile ? 17 : 19, 650);
    label(section.body, x, y + 57, width - pad - x - 28, mobile ? 14 : 15, 400, secondary, 2);
    label('›', width - pad - 22, y + 52, 18, 22, 500, secondary);
  });
  const buttonWidth = mobile ? content : 260;
  rect(width - pad - buttonWidth, height - 86, buttonWidth, 52, accent, 14);
  label(plan.cta, width - pad - buttonWidth / 2, height - 54, buttonWidth - 28, 17, 650, onAccent, 1, 'center');
  if (mobile) rect(width / 2 - 62, height - 13, 124, 5, ink, 3);
  return canvas.toDataURL('image/jpeg', 0.92);
}
