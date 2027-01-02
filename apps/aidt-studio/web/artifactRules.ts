// Shared with the server-side group artifact sanitizer. The Studio also uses
// these rules to recognize its own template after storage.
const allowedStyle = /^(?!.*(?:url|image|attr|expression|var|import)\s*\()[a-z0-9#.,% ()-]+$/i;
export const templateStyles: Record<string, RegExp[]> = Object.fromEntries([
  "display", "align-items", "justify-content", "grid-column", "grid-template-columns", "gap",
  "flex-shrink", "flex-wrap", "width", "height", "max-height", "object-fit", "white-space",
  "margin", "margin-bottom", "padding", "padding-bottom", "padding-left", "color", "background",
  "border", "border-bottom", "border-collapse", "border-radius", "font-size", "font-weight", "text-align",
].map((name) => [name, [allowedStyle]]));

export const templateAttributes: Record<string, string[]> = {
  "*": ["class", "style", "role", "aria-label", "aria-multiline", "contenteditable",
    "data-field", "data-title", "data-placeholder", "data-persona-portrait", "data-proto-type"],
  article: ["id"],
  img: ["src", "alt", "data-zoom-caption", "data-prototype-3d-id"],
  button: ["type", "data-proto-filter"],
  td: ["colspan", "rowspan"],
};
