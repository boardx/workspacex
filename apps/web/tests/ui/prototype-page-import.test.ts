import { describe, expect, it } from "vitest";
import { designHtmlPage, designPrototype } from "@repo/contracts";
import { parsePrototypePageImport, prototypePageImportOps } from "@/lib/prototype-page-import";

const first = { frame: "旧页", root: { id: "existing", type: "html" as const, props: { html: designHtmlPage.sanitizeHtmlPage("<div>旧内容</div>").html } } };

function page(frame: string, html: string, id = "imported") {
  const clean = designHtmlPage.sanitizeHtmlPage(html).html;
  return { frame, root: { id, type: "html" as const, props: { html: clean } }, links: designHtmlPage.htmlPageLinks(clean) };
}

describe("prototype page import", () => {
  it("replaces the canvas and retains both native navigation and the original root identity", () => {
    const next = [page("待处理", '<button data-goto="1">确认</button>'), page("已确认", '<button data-goto="0">重新演练</button>')];
    const parsed = parsePrototypePageImport(JSON.stringify(next));
    const current = [first, { ...first, frame: "旧第二页", root: { ...first.root, id: "existing-two" } }];
    const updated = designPrototype.applyPrototypePatch(current, prototypePageImportOps(current, parsed));
    expect(updated.map((screen) => screen.frame)).toEqual(["待处理", "已确认"]);
    expect(updated[0]?.root?.id).toBe("existing");
    expect(updated.map((screen) => screen.links)).toEqual(next.map((screen) => screen.links));
  });

  it("rejects unsanitized HTML and dangling navigation before the canvas is changed", () => {
    const unsafe = [{ ...first, root: { ...first.root, props: { html: "<script>alert(1)</script>" } } }];
    expect(() => parsePrototypePageImport(JSON.stringify(unsafe))).toThrow();
    expect(() => parsePrototypePageImport(JSON.stringify([page("断链", '<button data-goto="2">打开</button>')]))).toThrow();
  });
});
