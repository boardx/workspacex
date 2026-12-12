import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
/** The catalog's narrowly exempted configuration stores are callable only through this audited boundary. */
export function verifyAiCatalogBoundary(root) {
  const read = (p) => readFileSync(join(root, p), "utf8");
  const scope = read("src/infrastructure/agent/published-agent-sql.ts").replace(/\s/g, "");
  if (!scope.includes("catalog_release_enabled('agent',a.id,v.id)") ||
      !scope.includes("e.org_id=$1ANDe.kind='agent'ANDe.origin_id=a.id") ||
      scope.includes(".query("))
    throw new Error("ai_catalog_unbound_agent_grant");
  const controller = read(
    "src/interface/controllers/ai-catalog-admin.controller.ts",
  );
  const normalizedController = controller.replace(/\s/g, "");
  const platformRoutes = [
    ...normalizedController.matchAll(/@(?:Get|Post|Patch)\((?:['"]\/platform[^'"]*['"]|\[C\.operations\.\w+\.path,C\.operations\.\w+Platform\.path\]|C\.operations\.reviews?\.path)\)/g),
  ];
  if (
    platformRoutes.length !==
    [...controller.matchAll(/@UseGuards\(PlatformOperatorGuard\)/g)].length
  )
    throw new Error("ai_catalog_unguarded_platform_route");
  for (const method of [
    "list",
    "detail",
    "create",
    "update",
    "publish",
    "disable",
    "reviews",
    "review",
  ]) {
    const pattern = new RegExp(
      "@UseGuards\\(PlatformOperatorGuard\\)[\\s\\S]*?async " + method + "\\(",
    );
    if (!pattern.test(controller))
      throw new Error(`ai_catalog_missing_platform_guard:${method}`);
    const before = controller.slice(0, controller.indexOf(`async ${method}(`));
    if (
      before.lastIndexOf("@UseGuards(PlatformOperatorGuard)") <
      before.lastIndexOf("async ")
    )
      throw new Error(`ai_catalog_guard_not_adjacent:${method}`);
  }
  if (/\.query\(/.test(controller))
    throw new Error("ai_catalog_controller_sql");
  const service = read("src/application/ai-catalog/admin-service.ts")
    .replace(/\s/g, "")
    .replaceAll('"', "'");
  if (/\.query\(|\.withoutTenant\(/.test(service))
    throw new Error("ai_catalog_service_sql");
  if (
    !service.includes("p.orgId!==orgId") ||
    !service.includes("m.orgRole!=='admin'")
  )
    throw new Error("ai_catalog_membership_gate");
  for (const [method, gate] of [
    ["publicList", "orgMember(p,orgId)"],
    ["enable", "orgMember(p,orgId,true)"],
    ["disableTenant","orgMember(p,orgId,true)"],
  ]) {
    const body = service.split(`async${method}(`)[1]?.split(/}async\w+\(/)[0] ?? "";
    const transaction = body.indexOf("this.transaction(");
    if (body.indexOf(gate) < 0 || transaction < body.indexOf(gate))
      throw new Error(`ai_catalog_gate_order:${method}`);
  }
  const reviewPath = "src/interface/controllers/platform-skill-review.controller.ts";
  const review = read(reviewPath).replace(/\s/g, "");
  if (!review.includes("@UseGuards(PlatformOperatorGuard)@Controller()exportclassPlatformSkillReviewController"))
    throw new Error("ai_catalog_unguarded_legacy_review");
  for (const method of ["scan", "submit", "review"]) {
    if (!review.includes(`@Post(O.${method}.path)${method}(`) ||
        !review.includes(`returnthis.actions.${method}(p,id,body,PLATFORM_CATALOG_ORG_ID);`) ||
        review.includes('@Param("orgId")'))
      throw new Error(`ai_catalog_legacy_target_gate:${method}`);
  }
  const allowed = new Set([
    "src/kernel.module.ts",
    "src/infrastructure/ai-catalog/catalog-storage.ts",
  ]);
  const walk = (dir) =>
    readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? walk(`${dir}/${e.name}`)
        : e.name.endsWith(".ts")
          ? [`${dir}/${e.name}`]
          : [],
    );
  for (const path of walk("src")) {
    const text = read(path);
    if (
      /from ["'][^"']*ai-catalog\/admin-service["']/.test(text) &&
      ![
        "src/kernel.module.ts",
        "src/interface/controllers/ai-catalog-admin.controller.ts",
        reviewPath,
      ].includes(path)
    )
      throw new Error(`ai_catalog_unguarded_service_consumer:${path}`);

    // The canonical default-chat and authorized AIDT bootstrap use only this narrow operation.
    const catalogImports = path === "src/infrastructure/agent/pg-system-agent-repository.ts"
      ? text.replace('import { catalogEnsureRequiredAgent } from "../ai-catalog/catalog-storage";', "")
      : text;
    if (
      /from ["'][^"']*(?:ai-catalog\/author-storage|ai-catalog\/catalog-storage|ai-catalog\/agent-adapter|skill\/ai-catalog-skill-storage)["']/.test(
        catalogImports,
      ) &&
      !allowed.has(path)
    )
      throw new Error(`ai_catalog_untrusted_consumer:${path}`);
  }
  for (const path of [
    "src/infrastructure/ai-catalog/catalog-storage.ts",
    "src/infrastructure/ai-catalog/author-storage.ts",
    "src/infrastructure/ai-catalog/agent-adapter.ts",
    "src/infrastructure/skill/ai-catalog-skill-storage.ts",
  ]) {
    if (/\.withoutTenant\(/.test(read(path)))
      throw new Error(`ai_catalog_global_read:${path}`);
  }
}
