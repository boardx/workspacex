import { designHtmlPage, designPrototype } from "@repo/contracts";

type Screen = designPrototype.PrototypeScreen;

// The existing JSON parser on the patch endpoint accepts 100 KiB.
export const PROTOTYPE_PAGE_IMPORT_MAX_BYTES = 100 * 1024;

export function parsePrototypePageImport(text: string): Screen[] {
  const pages = designPrototype.DesignPrototypeWriteback.parse(JSON.parse(text)).map((page) => {
    if (page.root.type !== "html" || page.notes) {
      throw new Error("导入文件须使用 HTML 页面和原生跳转。");
    }
    return { ...page, links: [...designHtmlPage.htmlPageLinks(page.root.props.html)] };
  });
  if (designPrototype.validateLinks(pages).dropped.length > 0) throw new Error("文件包含无效的页面跳转。");
  return pages;
}

export function prototypePageImportOps(
  existing: readonly { readonly root?: designPrototype.PrototypeNode }[],
  pages: readonly Screen[],
): designPrototype.PrototypePatchOp[] {
  const ops: designPrototype.PrototypePatchOp[] = [];
  // Keep the existing first-page identity when present. For a blank first page,
  // insert at zero then remove the other pages in reverse order.
  const first = pages[0]!;
  const existingRootId = existing[0]?.root?.id;
  if (existingRootId) {
    ops.push({ op: "replace", id: existingRootId, node: first.root });
    ops.push({ op: "renameScreen", screen: 0, frame: first.frame });
  }
  for (let index = existing.length - 1; index >= (existingRootId ? 1 : 0); index--) {
    if (index === 0) ops.push({ op: "addScreen", at: 1, frame: first.frame, root: first.root });
    ops.push({ op: "removeScreen", screen: index });
  }
  if (existing.length === 0) ops.push({ op: "addScreen", at: 0, frame: first.frame, root: first.root });
  for (const [index, page] of pages.entries()) {
    if (index > 0) ops.push({ op: "addScreen", at: index, frame: page.frame, root: page.root });
  }
  for (const [screen, page] of pages.entries()) {
    ops.push({ op: "setLinks", screen, links: page.links ?? [] });
  }
  return designPrototype.DesignPrototypePatch.parse(ops);
}
