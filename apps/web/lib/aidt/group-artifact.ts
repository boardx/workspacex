import sanitizeHtml from "sanitize-html";
import { templateAttributes, templateStyles } from "../../../aidt-studio/web/artifactRules";

// Keep the editable Studio template fields, print layout and inline raster images.
// Only the template's own local assets may load from a URL. Other members can
// write snapshots directly to the API, so the read path must apply this too.
const raster = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/]+={0,2}$/i;
const asset = /^(?:\.\/|\/(?:_aidt\/)?)?assets\/(?:logo-(?:horizontal|workspacex)\.png|samples\/[a-z0-9_-]+\.(?:jpg|png))$/i;

export function cleanGroupArtifact(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [
      "article", "header", "main", "footer", "section", "div", "p", "span", "figcaption", "figure",
      "label", "h1", "h2", "h3", "b", "strong", "i", "em", "u", "small", "br", "ul", "ol", "li",
      "table", "thead", "tbody", "tr", "th", "td", "button", "img",
    ],
    allowedAttributes: templateAttributes,
    allowedStyles: { "*": templateStyles },
    allowedSchemes: ["data"],
    allowProtocolRelative: false,
    exclusiveFilter: ({ tag, attribs }) => tag === "img" &&
      (!attribs.src || (!raster.test(attribs.src) && !asset.test(attribs.src))),
  });
}
