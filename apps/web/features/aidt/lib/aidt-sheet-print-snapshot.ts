// The paginated print iframe has its own stylesheet. Resolve the sheet's visual
// styles here, while its Tailwind classes and theme tokens still apply.
const sheetProperties = [
  "color", "background-color", "border-top", "border-right", "border-bottom", "border-left",
  "border-radius", "box-shadow", "font-family", "font-size", "font-weight", "line-height", "letter-spacing",
  "padding", "margin", "gap", "flex-wrap", "align-items", "justify-content", "grid-column",
  "min-width", "white-space", "overflow-wrap",
] as const;

export function snapshotAidtSheetForPrint(sheet: HTMLElement): HTMLElement {
  const snapshot = sheet.cloneNode(true) as HTMLElement;
  const originals = [sheet, ...sheet.querySelectorAll<HTMLElement>("*")];
  const copies = [snapshot, ...snapshot.querySelectorAll<HTMLElement>("*")];
  originals.forEach((element, index) => {
    const style = getComputedStyle(element);
    const copy = copies[index]!;
    for (const property of sheetProperties) copy.style.setProperty(property, style.getPropertyValue(property));
    if (style.display === "flex" || style.display === "grid") copy.style.display = style.display;
    if (style.display === "grid") {
      // Preserve the card's equal columns while letting their widths fit the paper.
      const tracks = style.gridTemplateColumns.split(/\s+/).length;
      copy.style.gridTemplateColumns = `repeat(${tracks}, minmax(0, 1fr))`;
    }
    if (element instanceof HTMLImageElement && copy instanceof HTMLImageElement) {
      copy.src = element.currentSrc || element.src;
      copy.style.height = style.height;
      copy.style.width = "auto";
    }
  });
  snapshot.style.setProperty("print-color-adjust", "exact");
  return snapshot;
}
