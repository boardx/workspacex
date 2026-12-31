import type { CaptureArea } from "./capture-feedback";

type Bounds = Pick<DOMRect, "left" | "right" | "top" | "bottom">;
type Target = { area: CaptureArea; order: number[]; selectable: boolean };

const controls = "button, input, select, textarea, a[href], [role=button], [role=tab], [role=switch], [contenteditable=true]";
const panels = "article, section, aside, nav, dialog, [role=dialog], [role=menu], [role=listbox], figure, img, video, canvas, pre, table, iframe";

function intersect(box: Bounds, clip: Bounds): Bounds {
  return {
    left: Math.max(clip.left, Math.floor(box.left)),
    right: Math.min(clip.right, Math.ceil(box.right)),
    top: Math.max(clip.top, Math.floor(box.top)),
    bottom: Math.min(clip.bottom, Math.ceil(box.bottom)),
  };
}

function hasSurface(style: CSSStyleDeclaration) {
  const fill = style.backgroundColor;
  return (fill && fill !== "transparent" && fill !== "rgba(0, 0, 0, 0)")
    || (style.boxShadow && style.boxShadow !== "none")
    || (parseFloat(style.borderLeftWidth) > 0 && parseFloat(style.borderTopWidth) > 0);
}

// Compare each stacking context before its descendants. A large z-index inside
// a background card must not outrank a dialog covering that card.
function frontFirst(a: Target, b: Target) {
  for (let i = 0; i < Math.min(a.order.length, b.order.length); i++) {
    const diff = b.order[i]! - a.order[i]!;
    if (diff) return diff;
  }
  return b.order.length - a.order.length;
}

/**
 * Snapshot visible rectangles once per snip. The modal sets pointer-events:none
 * on the body and aria-hidden on the app, so browser hit tests miss the page.
 * The returned picker performs no layout reads and holds no element references.
 */
export function createTargetPicker(): (x: number, y: number) => CaptureArea | null {
  const viewport = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  const targets: Target[] = [];
  let index = 0;

  function visit(element: Element, clip: Bounds, stack: number[]) {
    if (!(element instanceof HTMLElement)
      || element.matches("[data-html2canvas-ignore], [hidden], script, style, template, link, noscript")) return;
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return;
    const rect = element.getBoundingClientRect();
    const bounds = intersect(rect, style.position === "fixed" ? viewport : clip);
    const width = bounds.right - bounds.left;
    const height = bounds.bottom - bounds.top;
    const z = Number.parseInt(style.zIndex, 10);
    const context = Number.isFinite(z) || style.position === "fixed" || style.position === "sticky";
    const layer = context ? [...stack, z || 0, ++index] : stack;
    const control = element.matches(controls);

    // A retained fullscreen dialog hides the app beneath it. Don't offer
    // the whole viewport or select a button that is no longer visible.
    const selectable = width * height < viewport.right * viewport.bottom * 0.96;
    if (width >= (control ? 18 : 40) && height >= (control ? 16 : 24)
      && (selectable || element.matches("dialog, [role=dialog]"))
      && (control || element.matches(panels) || hasSurface(style))) {
      targets.push({
        area: { x: bounds.left, y: bounds.top, width, height },
        order: [...layer, 0, ++index],
        selectable,
      });
    }

    // Treat a control and its icon or label as one object.
    if (control || !element.childElementCount) return;
    const clipX = /hidden|clip|scroll|auto/.test(style.overflowX);
    const clipY = /hidden|clip|scroll|auto/.test(style.overflowY);
    if ((clipX && width <= 0) || (clipY && height <= 0)) return;
    const parent = style.position === "fixed" ? viewport : clip;
    const inner = {
      left: clipX ? bounds.left : parent.left,
      right: clipX ? bounds.right : parent.right,
      top: clipY ? bounds.top : parent.top,
      bottom: clipY ? bounds.bottom : parent.bottom,
    };
    for (const child of element.children) visit(child, inner, layer);
  }

  for (const child of document.body.children) visit(child, viewport, []);
  targets.sort(frontFirst);
  return (x, y) => {
    const target = targets.find(({ area }) =>
      x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height,
    );
    return target?.selectable ? target.area : null;
  };
}
