import { templateToModel, type TemplateSpec } from "@repo/fabric-markdown/templates";
import { ENGINE_STICKY } from "./auto-template-layout";
import { capFenceBulletsToCapacity, sectionRenderCapacities } from "./cap-fence-bullets";
import { stickyWidthOverride } from "./explicit-template-layout";

export function buildSharedCanvasModel(code: string, spec: TemplateSpec) {
  // Some native sections (notably persona) are slightly too narrow for their
  // default three columns. Fit the notes before capping them to the frame.
  const layout: TemplateSpec = {
    ...spec,
    pdfPage: undefined, // The reviewed snapshot never includes an external PDF background.
    sections: spec.sections.map(section => {
      if (section.sticky?.w || spec.sticky) return section;
      const cols = section.sticky?.perRow ?? ENGINE_STICKY.perRow;
      return { ...section, sticky: { ...section.sticky, ...stickyWidthOverride(section.w, cols) } };
    }),
  };
  const preview = capFenceBulletsToCapacity(code, sectionRenderCapacities(layout));
  return templateToModel(preview, layout.key, layout);
}
