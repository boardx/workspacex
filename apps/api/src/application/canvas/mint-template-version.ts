/**
 * `mintTemplateVersion` —— 「基于既有模板开新版」，本束「编辑」的真实语义（#988）。
 *
 * ## 已由人类签核（#496 → #988）
 *
 * `packages/contracts/src/canvas.ts` 的 `mintTemplateVersion` 是 2026-08-17 人类在
 * `design-signoff.md` 里签核确认的操作（不是待补签状态）。见该操作文件头的完整背景。
 *
 * ## 与 `createTemplate` 共用判定，不重写一遍
 *
 * 同 `create-template.ts` 那条「不变量写五遍，漏掉的那一遍不会有任何东西报警」的理由，
 * 本用例复用同一个 `requireTemplateAdmin`。
 *
 * ## `layoutSource`（#2221）
 *
 * 第三个参数 `options.fromBackfill` 是**内部标记，不进契约 `in`**——只有
 * `backfill-canvas-builtin-templates.ts` 会显式传 `true`，任何走 HTTP 控制器进来的
 * 真实调用（编辑器「基于此开新版」）永远拿到 `undefined`/`false`，因为控制器不读、
 * 也不可能读到这个 TS 层面的第三参数。真实编辑 ⇒ `layout_source` 写 `user-edited`；
 * backfill ⇒ 写 `builtin-derived`（除非该 key 已经被标过 `user-edited`，那种情况下
 * 仓储层强制保持不退回——见 `template-ports.ts` 的 `mintVersion.builtinDerived`）。
 */
import type { OrgId } from "../../domain/org-id";
import { canvas } from "@repo/contracts";
import { CanvasError } from "./errors";
import { requireTemplateAdmin, type CanvasTemplateAdminDeps } from "./template-admin";
import type {
  CanvasTemplateRepository,
  PlatformTemplateVisibility,
  MintedCanvasTemplateVersion,
  PaperSize,
  GridCols,
  GridRows,
} from "./template-ports";

export type MintTemplateVersionDeps = CanvasTemplateAdminDeps & {
  readonly templates: CanvasTemplateRepository;
};

export interface MintTemplateVersionInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly key: string;
  readonly displayName: string;
  readonly underlyingType: string;
  readonly sections: MintedCanvasTemplateVersion["sections"];
  readonly visibility: PlatformTemplateVisibility;
  /** 契约 `.strict()` 允许省略；省略与显式 `null` 在这里同义，都不含团队。 */
  readonly ownerTeamId?: null | undefined;
  readonly tags?: readonly string[];
  /** 省略在契约层归一成 `"A1"`——**不**继承上一版，见契约 `mintTemplateVersion.in.size` 文件头。 */
  readonly size?: PaperSize;
  /**
   * 网格密度——同 `size` 的归一规则：省略在这里落成默认 12×8（既有模板的坐标都是在
   * 12×8 上拖出来的），**不**继承上一版。见契约 `GridCols`/`GridRows` 文件头。
   */
  readonly gridCols?: GridCols;
  readonly gridRows?: GridRows;
}

export interface MintTemplateVersionOptions {
  /**
   * #2221：仅供 `backfill-canvas-builtin-templates.ts` 调用——不进契约 `in`，HTTP
   * 控制器不读、也读不到这个 TS 层面的第三参数，外部调用方无法伪造。
   */
  readonly fromBackfill?: boolean;
}

export async function mintTemplateVersion(
  deps: MintTemplateVersionDeps,
  input: MintTemplateVersionInput,
  options?: MintTemplateVersionOptions,
): Promise<MintedCanvasTemplateVersion> {
  await requireTemplateAdmin(deps, input);

  const outcome = await deps.templates.mintVersion({
    actorId: input.userId,
    orgId: input.orgId,
    key: input.key,
    displayName: input.displayName,
    underlyingType: input.underlyingType,
    sections: input.sections,
    visibility: input.visibility,
    ownerTeamId: null,
    tags: input.tags ?? [],
    builtinDerived: options?.fromBackfill === true,
    size: input.size ?? "A1",
    gridCols: input.gridCols ?? canvas.DEFAULT_GRID_COLS,
    gridRows: input.gridRows ?? canvas.DEFAULT_GRID_ROWS,
  });

  if (!outcome.minted) {
    throw new CanvasError("TEMPLATE_NOT_FOUND");
  }
  return outcome.template;
}
