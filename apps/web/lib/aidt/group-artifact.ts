import sanitizeHtml from "sanitize-html";

// Keep the editable Studio template fields, print layout and inline raster images.
// Only the template's own local assets may load from a URL. Other members can
// write snapshots directly to the API, so the read path must apply this too.
const allowedStyle = /^(?!.*(?:url|image|attr|expression|var|import)\s*\()[a-z0-9#.,% ()-]+$/i;
const templateStyles = Object.fromEntries([
  "display", "align-items", "justify-content", "grid-column", "grid-template-columns", "gap",
  "flex-shrink", "flex-wrap", "width", "height", "max-height", "object-fit", "white-space",
  "margin", "margin-bottom", "padding", "padding-bottom", "padding-left", "color", "background",
  "border", "border-bottom", "border-collapse", "border-radius", "font-size", "font-weight", "text-align",
].map((name) => [name, [allowedStyle]]));

const raster = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/]+={0,2}$/i;
const asset = /^(?:\.\/|\/(?:_aidt\/)?)?assets\/(?:logo-(?:horizontal|workspacex)\.png|samples\/[a-z0-9_-]+\.(?:jpg|png))$/i;

export function cleanGroupArtifact(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [
      "article", "header", "main", "footer", "section", "div", "p", "span", "figcaption", "figure",
      "label", "h1", "h2", "h3", "b", "strong", "i", "em", "u", "small", "br", "ul", "ol", "li",
      "table", "thead", "tbody", "tr", "th", "td", "button", "img",
    ],
    allowedAttributes: {
      "*": ["class", "style", "role", "aria-label", "aria-multiline", "contenteditable",
        "data-field", "data-title", "data-placeholder", "data-persona-portrait", "data-proto-type"],
      article: ["id"],
      img: ["src", "alt", "data-zoom-caption", "data-prototype-3d-id"],
      button: ["type", "data-proto-filter"],
      td: ["colspan", "rowspan"],
    },
    allowedStyles: { "*": templateStyles },
    allowedSchemes: ["data"],
    allowProtocolRelative: false,
    exclusiveFilter: ({ tag, attribs }) => tag === "img" &&
      (!attribs.src || (!raster.test(attribs.src) && !asset.test(attribs.src))),
  });
}
