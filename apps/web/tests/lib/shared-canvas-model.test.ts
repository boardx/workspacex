import { describe, expect, it } from "vitest";
import { getBuiltinTemplate, getTemplate, registerTemplate } from "@repo/fabric-markdown/templates";
import { buildSharedCanvasModel } from "@/lib/canvas/shared-canvas-model";

describe("shared workshop canvases", () => {
  it.each(["persona", "jtbd", "maau"])("projects all six notes in each %s section", key => {
    const spec = getBuiltinTemplate(key)!;
    const labels = spec.sections.map(section => Array.from({ length: 6 }, (_, i) => section.name + " " + (i + 1)));
    const code = ["模板: " + key, ...spec.sections.flatMap((section, i) => [
      "## " + section.name, ...labels[i]!.map(label => "- " + label),
    ])].join("\n");
    const model = buildSharedCanvasModel(code, spec);
    const sticky = model.nodes.filter(node => node.shape === "sticky");
    expect(sticky.map(node => node.label)).toEqual(labels.flat());
    for (const node of sticky) {
      const area = spec.sections.find(section => node.label.startsWith(section.name))!;
      expect(Math.abs(node.x - area.x) + node.width / 2).toBeLessThanOrEqual(area.w / 2);
      expect(Math.abs(node.y - area.y) + node.height / 2).toBeLessThanOrEqual(area.h / 2);
    }
  });

  it("ignores a signed-in reader's private layout and heading rules even for a matching key", () => {
    const original = getTemplate("jtbd")!;
    const replacement = { ...original, title: "Private", sections: [{ ...original.sections[0]!, name: "Internal" }] };
    try {
      registerTemplate(replacement);
      const spec = getBuiltinTemplate("jtbd")!;
      const model = buildSharedCanvasModel("模板: jtbd\n核心任务：保留快照中的便签", spec);
      expect(model.nodes.filter(node => node.shape === "sticky").map(node => node.label)).toEqual(["保留快照中的便签"]);
      expect(JSON.stringify(model)).not.toMatch(/Private|Internal/);
      expect(getTemplate("jtbd")).toBe(replacement);
    } finally {
      registerTemplate(original);
    }
  });
});
