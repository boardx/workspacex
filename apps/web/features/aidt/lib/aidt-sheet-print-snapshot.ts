// The paginated print iframe has its own stylesheet. Resolve the sheet's visual
// styles here, while its Tailwind classes and theme tokens still apply.
const sheetProperties = [
  "color", "background-color", "border-top", "border-right", "border-bottom", "border-left",
  "border-radius", "box-shadow", "font-family", "font-size", "font-weight", "line-height", "letter-spacing",
  "padding", "margin", "gap", "flex-wrap", "flex-direction", "align-items", "justify-content", "grid-column", "grid-row",
  "min-width", "min-height", "white-space", "overflow-wrap", "text-align", "font-style", "background-image", "list-style",
] as const;

/** Resolve container queries at the printable width, including when the sidebar
 * is collapsed to one column. The original dimensions are restored before paint. */
export function snapshotAidtSheetForPrint(sheet: HTMLElement, width?: number): HTMLElement {
  if (!width) return cloneSheet(sheet);
  const previous = sheet.style.width;
  try {
    sheet.style.width = width + "px";
    return cloneSheet(sheet);
  } finally { sheet.style.width = previous; }
}

function cloneSheet(sheet: HTMLElement): HTMLElement {
  const snapshot = sheet.cloneNode(true) as HTMLElement;
  snapshot.style.removeProperty("width");
  const originals = [sheet, ...sheet.querySelectorAll<HTMLElement>("*")];
  const copies = [snapshot, ...snapshot.querySelectorAll<HTMLElement>("*")];
  originals.forEach((element, index) => {
    const style = getComputedStyle(element);
    const copy = copies[index]!;
    for (const property of sheetProperties) copy.style.setProperty(property, style.getPropertyValue(property));
    if (["flex", "grid", "none"].includes(style.display)) copy.style.display = style.display;
    if (element instanceof HTMLHRElement) copy.style.height = style.height;
    if (element.classList.contains("sr-only")) {
      copy.hidden = true;
      copy.style.display = "none";
    }
    if (element.tagName === "FIGURE" || element.closest("figure")) {
      copy.style.position = style.position;
      if (style.position === "absolute") copy.style.inset = style.inset;
    }
    if (element.dataset.aidtGridColumns) {
      copy.style.display = "grid";
      copy.style.gridTemplateColumns = `repeat(${element.dataset.aidtGridColumns}, minmax(0, 1fr))`;
    } else if (style.display === "grid") {
      // Preserve the card's equal columns while letting their widths fit the paper.
      const tracks = style.gridTemplateColumns.split(/\s+/).length;
      copy.style.gridTemplateColumns = `repeat(${tracks}, minmax(0, 1fr))`;
    }
    if (element instanceof HTMLImageElement && copy instanceof HTMLImageElement) {
      copy.src = element.currentSrc || element.src;
      copy.style.maxWidth = "100%";
      copy.style.objectFit = "contain";
      if (element.closest("header")) {
        copy.style.height = style.height;
        copy.style.width = "auto";
      }
    }
  });
  snapshot.querySelectorAll("[data-report-ui], [data-aidt-media-state] details, [data-aidt-media-state] a[download]").forEach(el => el.remove());
  snapshot.style.setProperty("print-color-adjust", "exact");
  return snapshot;
}
