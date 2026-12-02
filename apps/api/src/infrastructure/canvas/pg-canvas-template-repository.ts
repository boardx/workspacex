/**
 * `CanvasTemplateRepository` 的 PostgreSQL 实现（#463）。
 *
 * ## 每一条查询都在 `withTenant` 里
 *
 * 隔离由 PG 的 RLS 强制（`canvas_templates_tenant` / `canvas_template_bindings_tenant`），
 * SQL 里那句 `WHERE org_id = $1` 是第二道，不是第一道。本文件**不使用** `withoutTenant`：
 * 那条路径是给健康探针的，策略 fail-closed，业务查询走它会读到零行并看起来像「没有数据」
 * 而不是「出错了」。
 *
 * ## 出门必须是 `Guarded<T>`
 *
 * `list()` 返回 `Guarded<CanvasTemplateListing>` + 一份**不披露**的 facts。可见性判定在
 * `application/canvas/list-templates.ts` 用 `decideCapabilityVisibility` 做——同
 * capability listing 的通道，因为契约声明 `TemplateVisibility` 与 `identity.VisibilityScope`
 * 是同一套语义。`guard()` 的 ref 用 `kind: "capability"` 不是将就：`capability_listings.kind`
 * 的闭集里逐字有 `'canvas-template'`，模板库就是组织配置的一部分。
 *
 * ## `usageCount` 是 `COUNT(*)`，库里没有可写的计数列
 *
 * 契约逐字要求它真实统计、不得估算。见迁移文件头那段「为什么不是一列 + 触发器同步」。
 */
import type { DatabasePort } from "../../application/ports/database.port";
import { AIDT_SHEET_CODES, defaultAidtSheetTemplate } from "@repo/contracts/aidt-sheet-templates";
import { guard } from "../../application/security/permission-filter";
import type {
  CanvasTemplateListing,
  CanvasTemplateRepository,
  CanvasTemplateVersionFacts,
  CreateTemplateOutcome,
  CreatedCanvasTemplate,
  GuardedCanvasTemplate,
  ListCanvasTemplatesQuery,
  MintTemplateVersionOutcome,
  GridCols,
  GridRows,
  PaperSize,
  PublishOutcome,
  SegmentBindingRow,
  UpdateDraftOutcome,
  UpdateMetadataOutcome,
} from "../../application/canvas/template-ports";
import type { TemplateStatus, TemplateVersionState } from "../../domain/canvas/template-lifecycle";
import type { VisibilityScope } from "../../domain/identity/roles";
import { toOrgId, type OrgId } from "../../domain/org-id";
import { PLATFORM_ORG_ID, isPlatformOwned } from "../../domain/canvas/platform-org";
import {
  BUILTIN_RECOMMEND_AFTER,
  generateDefaultPromptText,
} from "../../domain/canvas/builtin-template-config";

interface TemplateSqlRow {
  org_id: string;
  key: string;
  version: number;
  display_name: string;
  status: TemplateStatus;
  archived_from: "draft" | "trial" | "published" | null;
  builtin: boolean;
  visibility: VisibilityScope;
  owner_team_id: string | null;
  underlying_type: string;
  sections: unknown;
  usage_count: string;
  tags: readonly string[];
  title: string;
  footer: string;
  prompt_text: string;
  /** issue #2825——见 `toGuarded` 里的兜底注释。 */
  recommend_after: readonly string[];
  /** #2221——见 `template-ports.ts` 的 `layoutSource`/`builtinDerived` 完整语义。 */
  layout_source: "builtin-derived" | "user-edited";
  size: PaperSize;
  /** 网格密度（issue 用户直接交办，2026-09-10）——见 `canvas_templates.grid_cols` 列注释。 */
  grid_cols: GridCols;
  grid_rows: GridRows;
  created_at: Date;
  updated_at: Date;
}

/**
 * `INSERT` 里写死的字面量回来时必须还是它自己。契约那三个 `z.literal(...)` 是承诺，
 * 这里是承诺的产地 —— 在产地校验，出问题时错误指向这一行 SQL 而不是响应边界。
 */
function assertLiteral<T extends string | number | boolean>(
  actual: unknown,
  expected: T,
  column: string,
): T {
  if (actual !== expected) {
    throw new Error(
      `canvas_templates.${column} 应为 ${JSON.stringify(expected)}，实为 ${JSON.stringify(actual)}`,
    );
  }
  return expected;
}

/** Seed missing platform masters atomically. A key in any lifecycle state belongs
 * to its existing version history, including an intentionally archived template. */
export async function seedPlatformAidtSheetTemplates(db: DatabasePort): Promise<number> {
  const org = toOrgId(PLATFORM_ORG_ID);
  const templates = AIDT_SHEET_CODES.map(defaultAidtSheetTemplate);
  return db.withTenant(org, async session => {
    const created = await session.query(
      `INSERT INTO canvas_templates
         (org_id, key, version, display_name, status, builtin, visibility, underlying_type,
          sections, tags, title, footer, size, grid_cols, grid_rows)
       SELECT $1, t.key, t.version, t."displayName", 'published', false, 'org-wide', 'canvas',
              t.sections, ARRAY['AIDT'], t.title, t.footer, t.size, t."gridCols", t."gridRows"
         FROM jsonb_to_recordset($2::jsonb) AS t(key text, version integer, "displayName" text,
              sections jsonb, title text, footer text, size text, "gridCols" integer, "gridRows" integer)
        WHERE NOT EXISTS (SELECT 1 FROM canvas_templates existing WHERE existing.org_id = $1 AND existing.key = t.key)
        ON CONFLICT DO NOTHING RETURNING key`,
      [org, JSON.stringify(templates)],
    );
    return created.rows.length;
  });
}

export class PgCanvasTemplateRepository implements CanvasTemplateRepository {
  constructor(private readonly db: DatabasePort) {}

  async list(query: ListCanvasTemplatesQuery): Promise<readonly GuardedCanvasTemplate[]> {
    // 空状态集合直接短路。`= ANY('{}')` 也会返回零行，但那要多打一次全表扫描，
    // 而「forBinding=true 且 filter=archived」这种必然为空的组合是正常调用（见
    // `statusesFor` 的注释），不是异常。
    if (query.statuses.length === 0) return [];

    return this.db.withTenant(query.orgId, async (s) => {
      const r = await s.query<TemplateSqlRow>(
        `SELECT t.org_id, t.key, t.version, t.display_name, t.status, t.archived_from, t.builtin,
                t.visibility, t.owner_team_id, t.underlying_type, t.sections, t.tags,
                t.title, t.footer, t.prompt_text, t.recommend_after, t.layout_source, t.size,
                t.grid_cols, t.grid_rows,
                t.created_at, t.updated_at,
                (SELECT count(*) FROM canvas_template_bindings b
                  WHERE b.org_id = t.org_id
                    AND b.template_key = t.key
                    AND b.template_version = t.version)::text AS usage_count
           FROM canvas_templates t
          WHERE (t.org_id = $1 OR t.org_id = $3) AND t.status = ANY($2::text[])
          ORDER BY t.key, t.version`,
        [query.orgId, [...query.statuses], PLATFORM_ORG_ID],
      );
      return r.rows.map((row) => this.toGuarded(row));
    });
  }

  /**
   * 铸一行新的 `draft` v1（#496）。
   *
   * ## 占用判定与写入是**同一条语句**
   *
   * `INSERT ... SELECT ... WHERE NOT EXISTS (同 key 的任何版本)`，再叠一层
   * `ON CONFLICT (org_id, key, version) DO NOTHING`。两层各挡一种失效：
   *
   * · `NOT EXISTS` 挡的是「这个 key 已经有别的版本」——主键管不到它（主键含 version，
   *   已有 v2 时插 v1 完全合法），而那会让同一个 key 长出两条互不相干的谱系。
   * · `ON CONFLICT` 挡的是**并发**：READ COMMITTED 下两个事务的 `NOT EXISTS` 可以同时
   *   为真，此时先提交的那个让后者撞主键。没有这一层，后者会抛 23505 一路冒到 500，
   *   而调用方得到的是「服务器错误」而不是「key 被占了」。
   *
   * 两条路径都收敛成**零行返回** ⇒ `{created: false, reason: "key-taken"}`。
   * 用例因此不需要分辨是哪一种，也不该分辨：对调用方而言那是同一件事。
   *
   * ## `RETURNING` 回的是**库里那一行**
   *
   * 不是把入参原样组装成响应。`status` / `version` / `builtin` 是这条 SQL 写死的字面量，
   * 让它们从 RETURNING 回来，「服务端说了算」这件事就由库来兑现而不是由一段拼装代码兑现。
   */
  async create(cmd: {
    /** Authenticated application actor; omitted only by trusted host/bootstrap callers. */
    readonly actorId?: string;
    readonly auditAction?: "create" | "adopt";
    readonly adoptedChrome?: Pick<CanvasTemplateListing, "title" | "footer">;
    readonly orgId: OrgId;
    readonly key: string;
    readonly displayName: string;
    readonly underlyingType: string;
    readonly sections: CreatedCanvasTemplate["sections"];
    readonly visibility: VisibilityScope;
    readonly ownerTeamId: string | null;
    readonly tags: readonly string[];
    readonly size: PaperSize;
    readonly gridCols: GridCols;
    readonly gridRows: GridRows;
  }): Promise<CreateTemplateOutcome> {
    return this.db.withTenant(cmd.orgId, async (s) => {
      if (cmd.actorId) await s.query("SELECT set_config('app.canvas_template_actor', $1, true), set_config('app.canvas_template_action', $2, true)", [cmd.actorId, cmd.auditAction ?? "create"]);
      const r = await s.query<{
        key: string;
        version: number;
        display_name: string;
        status: string;
        builtin: boolean;
        visibility: VisibilityScope;
        underlying_type: string;
        sections: unknown;
        tags: readonly string[];
        layout_source: string;
        size: PaperSize;
        grid_cols: GridCols;
        grid_rows: GridRows;
      }>(
        `INSERT INTO canvas_templates
           (org_id, key, version, display_name, status, archived_from, builtin,
            visibility, owner_team_id, underlying_type, sections, tags, layout_source, size,
            grid_cols, grid_rows, title, footer)
         SELECT $1, $2, 1, $3, 'draft', NULL, false, $4, $5, $6, $7::jsonb, $8::text[], 'builtin-derived', $9,
                $10, $11, $12, $13
          WHERE NOT EXISTS (
            SELECT 1 FROM canvas_templates WHERE org_id = $1 AND key = $2
          )
         ON CONFLICT (org_id, key, version) DO NOTHING
         RETURNING key, version, display_name, status, builtin, visibility,
                   underlying_type, sections, tags, layout_source, size, grid_cols, grid_rows`,
        [
          cmd.orgId,
          cmd.key,
          cmd.displayName,
          cmd.visibility,
          cmd.ownerTeamId,
          cmd.underlyingType,
          JSON.stringify(cmd.sections),
          [...cmd.tags],
          cmd.size,
          cmd.gridCols,
          cmd.gridRows,
          cmd.adoptedChrome?.title ?? "",
          cmd.adoptedChrome?.footer ?? "",
        ],
      );
      const row = r.rows[0];
      if (row === undefined) return { created: false, reason: "key-taken" };
      return {
        created: true,
        template: {
          key: row.key,
          displayName: row.display_name,
          // ⚠ 断言而不是转型：这四栏是上面 SQL 写死的字面量，回来的值与契约的
          //   `z.literal(...)` 对不上时，是 SQL 被人改过 —— 那要在这里当场炸，
          //   而不是靠控制器出门时的 `out.parse` 去发现（那时已经查不到是哪一行 SQL）。
          version: assertLiteral(row.version, 1, "version"),
          status: assertLiteral(row.status, "draft", "status"),
          builtin: assertLiteral(row.builtin, false, "builtin"),
          visibility: row.visibility,
          underlyingType: row.underlying_type,
          // jsonb 回来的是已解析的 JS 值；形状由契约在控制器出门时二次校验（`.strict()`）。
          sections: row.sections as CreatedCanvasTemplate["sections"],
          tags: [...row.tags],
          layoutSource: assertLiteral(row.layout_source, "builtin-derived", "layout_source"),
          size: row.size,
          gridCols: row.grid_cols,
          gridRows: row.grid_rows,
        },
      };
    });
  }

  /**
   * 铸「基于既有模板开新版」的下一版本（#988）。
   *
   * `INSERT ... SELECT ... , coalesce(max(version), 0) + 1, ... WHERE EXISTS(同 key
   * 至少一个版本)`：版本号的计算与「这个 key 存在吗」的判定、以及写入，收在**同一条
   * 语句**里——同 `create()` 的「占用判定必须与写入同一条语句」纪律，理由对称：
   * 这里怕的不是「重复」而是「用同一个 max+1 撞号」，同一形状的并发窗口问题。
   * `ON CONFLICT (org_id, key, version) DO NOTHING` 是并发下真的算出同一个 `max+1`
   * 时的第二道防线（先提交的那个让后者撞主键，回退到零行）。
   */
  async mintVersion(cmd: {
    /** Authenticated application actor; omitted only by trusted host/bootstrap callers. */
    readonly actorId?: string;
    readonly orgId: OrgId;
    readonly key: string;
    readonly displayName: string;
    readonly underlyingType: string;
    readonly sections: CreatedCanvasTemplate["sections"];
    readonly visibility: VisibilityScope;
    readonly ownerTeamId: string | null;
    readonly tags: readonly string[];
    readonly builtinDerived: boolean;
    readonly size: PaperSize;
    readonly gridCols: GridCols;
    readonly gridRows: GridRows;
  }): Promise<MintTemplateVersionOutcome> {
    return this.db.withTenant(cmd.orgId, async (s) => {
      if (cmd.actorId) await s.query("SELECT set_config('app.canvas_template_actor', $1, true), set_config('app.canvas_template_action', $2, true)", [cmd.actorId, "mint"]);
      const r = await s.query<{
        key: string;
        version: number;
        display_name: string;
        status: string;
        builtin: boolean;
        visibility: VisibilityScope;
        underlying_type: string;
        sections: unknown;
        tags: readonly string[];
        layout_source: string;
        size: PaperSize;
        grid_cols: GridCols;
        grid_rows: GridRows;
      }>(
        `INSERT INTO canvas_templates
           (org_id, key, version, display_name, status, archived_from, builtin,
            visibility, owner_team_id, underlying_type, sections, tags, layout_source, size,
            grid_cols, grid_rows)
         SELECT $1, $2,
                (SELECT coalesce(max(version), 0) + 1
                   FROM canvas_templates WHERE org_id = $1 AND key = $2),
                $3, 'draft', NULL, false, $4, $5, $6, $7::jsonb, $8::text[],
                -- #2221：单调不可退回——该 key 若已有任一版本是 'user-edited'，
                -- 无论这次调用方传的是什么，都保持 'user-edited'。只有从没被标过的
                -- key，backfill 传 $9=true 才落 'builtin-derived'；真实编辑器调用
                -- （$9=false）恒落 'user-edited'。
                CASE
                  WHEN EXISTS (
                    SELECT 1 FROM canvas_templates
                     WHERE org_id = $1 AND key = $2 AND layout_source = 'user-edited'
                  ) THEN 'user-edited'
                  WHEN $9::boolean THEN 'builtin-derived'
                  ELSE 'user-edited'
                END,
                $10, $11, $12
          WHERE EXISTS (
            SELECT 1 FROM canvas_templates WHERE org_id = $1 AND key = $2
          )
         ON CONFLICT (org_id, key, version) DO NOTHING
         RETURNING key, version, display_name, status, builtin, visibility,
                   underlying_type, sections, tags, layout_source, size, grid_cols, grid_rows`,
        [
          cmd.orgId,
          cmd.key,
          cmd.displayName,
          cmd.visibility,
          cmd.ownerTeamId,
          cmd.underlyingType,
          JSON.stringify(cmd.sections),
          [...cmd.tags],
          cmd.builtinDerived,
          cmd.size,
          cmd.gridCols,
          cmd.gridRows,
        ],
      );
      const row = r.rows[0];
      // ⚠ 零行有两种成因：① key 真的不存在（`WHERE EXISTS` 为假）；② 并发下两个请求
      //   算出了同一个 `max+1`，`ON CONFLICT DO NOTHING` 吞掉了后到的那个。两者都归为
      //   `key-not-found` 是一处已知的粗粒度——签核材料未要求区分并发冲突与真不存在
      //   （`mintTemplateVersion.err` 闭集里没有专属的重试码），且触发②需要同一 key
      //   在同一毫秒级窗口内被两次「开新版」，管理台单人操作下概率可忽略。
      //   真出现时用户看到 `TEMPLATE_NOT_FOUND` 重试一次即可自愈（第二次请求会看到
      //   已提交的版本，`max+1` 算出新号）。
      if (row === undefined) return { minted: false, reason: "key-not-found" };
      return {
        minted: true,
        template: {
          key: row.key,
          displayName: row.display_name,
          // ⚠ 断言而不是转型，同 `create()`：`status`/`builtin` 是这条 SQL 写死的字面量。
          version: row.version,
          status: assertLiteral(row.status, "draft", "status"),
          builtin: assertLiteral(row.builtin, false, "builtin"),
          visibility: row.visibility,
          underlyingType: row.underlying_type,
          sections: row.sections as CreatedCanvasTemplate["sections"],
          tags: [...row.tags],
          layoutSource: row.layout_source === "user-edited" ? "user-edited" : "builtin-derived",
          size: row.size,
          gridCols: row.grid_cols,
          gridRows: row.grid_rows,
        },
      };
    });
  }

  private toGuarded(row: TemplateSqlRow): GuardedCanvasTemplate {
    return {
      facts: {
        key: row.key,
        version: row.version,
        scope: row.visibility,
        ownerTeamId: row.owner_team_id,
      },
      listing: guard(
        // `key@version` 而不是裸 key：同一个 key 的两个版本是两行、可以有不同的可见性，
        // 用裸 key 做 ref 会让两条判定共用一个身份。
        { kind: "capability", id: `canvas-template:${row.key}@${row.version}` },
        {
          key: row.key,
          displayName: row.display_name,
          version: row.version,
          status: row.status,
          builtin: row.builtin,
          visibility: row.visibility,
          underlyingType: row.underlying_type,
          // jsonb 回来的是已解析的 JS 值。形状由 `canvas_templates.sections` 的写入方保证，
          // 并由控制器出门时的 `listTemplates.out.parse` 二次校验 —— 契约里 `SectionDef`
          // 是 `.strict()` 的，所以库里混进一个多余字段会在响应边界当场红，
          // 而不是被前端在联调时发现。
          sections: row.sections as CanvasTemplateListing["sections"],
          usageCount: Number(row.usage_count),
          tags: [...row.tags],
          title: row.title,
          footer: row.footer,
          // ⚠ 内置模板的 `prompt_text` 历史上有可能仍是空串（回填脚本未对该 org 跑过，
          //   或该 org 是在回填之后才建的）。读路径兜底跟 `backfill-canvas-builtin-
          //   templates.ts` 用同一份 `generateDefaultPromptText`，保证顾问打开编辑器
          //   永远看到一份可用的默认提示词，而不用等人再手动跑一次回填脚本。
          //   非内置模板（用户自建）留空是合法状态，不兜底。
          promptText:
            row.prompt_text === "" && row.builtin
              ? generateDefaultPromptText(
                  row.display_name,
                  (row.sections as { readonly name: string; readonly type?: "便利贴列表" | "短文本" | "长文本" }[]).map(
                    (s) => ({ name: s.name, type: s.type === "短文本" ? "短文本" : "便利贴列表" }),
                  ),
                )
              : row.prompt_text,
          // ⚠ 与上面 `promptText` 完全同一条兜底纪律（issue #2825）：内置模板从未被
          //   组织配置过推荐关系时（该列仍是 `{}`），回落到 `BUILTIN_RECOMMEND_AFTER`
          //   这份唯一默认表，让 chat 的模板推荐开箱可用，而不用等谁跑一次回填脚本。
          //   组织一旦在 template-admin 里存过（哪怕存成空数组"我就是不要推荐"），
          //   库里的值就不再是默认那份 `{}`……
          //   ⚠ 这里有一个已知且刻意接受的局限：`text[]` 分不出"没配过"与"配成了空"，
          //   所以内置模板被显式清空后，读回来仍是默认表。清空一个内置模板的推荐关系
          //   要靠把它配成一份不含任何 key 的**显式**列表这条路走不通——需要的是一个
          //   可空列（`null` = 没配过）。本次不引入，因为 `prompt_text` 的既有兜底
          //   有一模一样的局限（空串既是"没写"也是"写成了空"），两处保持同一形状比
          //   为其中一处单独发明一套三态语义更容易被下一个人读懂；真要区分时，两处
          //   一起改成可空列。
          recommendAfter:
            row.recommend_after.length === 0 && row.builtin
              ? [...(BUILTIN_RECOMMEND_AFTER[row.key] ?? [])]
              : [...row.recommend_after],
          layoutSource: row.layout_source,
          size: row.size,
          gridCols: row.grid_cols,
          gridRows: row.grid_rows,
          createdAt: row.created_at.toISOString(),
          updatedAt: row.updated_at.toISOString(),
          // ⚠ 判据是**这一行落在哪个 org**，不是 `builtin`：组织 fork 走一份之后它仍然
          //   是 builtin key，却已经是自己的行了。两者合成一个字段，「已加入我的组织的
          //   用户画像」与「还没加入的平台用户画像」在响应体上就完全同形。
          platform: isPlatformOwned(row.org_id),
        },
      ),
    };
  }

  async findVersion(
    orgId: OrgId,
    key: string,
    version: number,
  ): Promise<CanvasTemplateVersionFacts | null> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<{
        key: string;
        version: number;
        status: TemplateStatus;
        archived_from: "draft" | "trial" | "published" | null;
        builtin: boolean;
      }>(
        `SELECT key, version, status, archived_from, builtin
           FROM canvas_templates
          WHERE org_id = $1 AND key = $2 AND version = $3`,
        [orgId, key, version],
      );
      const row = r.rows[0];
      if (row === undefined) return null;
      return {
        key: row.key,
        version: row.version,
        builtin: row.builtin,
        state:
          row.archived_from === null
            ? { status: row.status }
            : { status: row.status, archivedFrom: row.archived_from },
      };
    });
  }

  /**
   * 2026-08-23，**待人类补签**——`WHERE status = 'draft'` 与写入在同一条语句里，
   * 理由同 `create()`/`mintVersion()`：状态判定不能与写入隔一个窗口。
   *
   * 零行有两种成因，`RETURNING` 之外单独一次查询才能分清是哪一种——见 `updateDraft()`
   * 接口文档。这条 disambiguation 查询只在失败路径上跑，不影响成功路径的单语句写入。
   */
  async updateDraft(cmd: {
    /** Authenticated application actor; omitted only by trusted host/bootstrap callers. */
    readonly actorId?: string;
    readonly orgId: OrgId;
    readonly key: string;
    readonly version: number;
    readonly displayName: string;
    readonly sections: CreatedCanvasTemplate["sections"];
    readonly visibility: VisibilityScope;
    readonly tags: readonly string[];
    readonly size: PaperSize;
    readonly gridCols: GridCols;
    readonly gridRows: GridRows;
  }): Promise<UpdateDraftOutcome> {
    return this.db.withTenant(cmd.orgId, async (s) => {
      if (cmd.actorId) await s.query("SELECT set_config('app.canvas_template_actor', $1, true), set_config('app.canvas_template_action', $2, true)", [cmd.actorId, "edit"]);
      const r = await s.query<{
        key: string;
        version: number;
        display_name: string;
        status: string;
        builtin: boolean;
        visibility: VisibilityScope;
        underlying_type: string;
        sections: unknown;
        tags: readonly string[];
        layout_source: string;
        size: PaperSize;
        grid_cols: GridCols;
        grid_rows: GridRows;
      }>(
        // #2221：本操作是「编辑器保存草稿的分区/几何」，恒写 'user-edited'——不需要
        // 单调不可退回的 CASE（backfill 不走这条路径，见 `update-template-draft.ts`）。
        `UPDATE canvas_templates
            SET display_name = $4, sections = $5::jsonb, visibility = $6, tags = $7::text[],
                layout_source = 'user-edited', size = $8, grid_cols = $9, grid_rows = $10,
                updated_at = now()
          WHERE org_id = $1 AND key = $2 AND version = $3 AND status = 'draft'
         RETURNING key, version, display_name, status, builtin, visibility,
                   underlying_type, sections, tags, layout_source, size, grid_cols, grid_rows`,
        [
          cmd.orgId, cmd.key, cmd.version, cmd.displayName,
          JSON.stringify(cmd.sections), cmd.visibility, [...cmd.tags], cmd.size,
          cmd.gridCols, cmd.gridRows,
        ],
      );
      const row = r.rows[0];
      if (row === undefined) {
        const exists = await s.query(
          `SELECT 1 FROM canvas_templates WHERE org_id = $1 AND key = $2 AND version = $3`,
          [cmd.orgId, cmd.key, cmd.version],
        );
        return { updated: false, reason: exists.rows[0] === undefined ? "not-found" : "not-draft" };
      }
      return {
        updated: true,
        template: {
          key: row.key,
          version: row.version,
          status: assertLiteral(row.status, "draft", "status"),
          displayName: row.display_name,
          builtin: assertLiteral(row.builtin, false, "builtin"),
          visibility: row.visibility,
          underlyingType: row.underlying_type,
          sections: row.sections as CreatedCanvasTemplate["sections"],
          tags: [...row.tags],
          layoutSource: assertLiteral(row.layout_source, "user-edited", "layout_source"),
          size: row.size,
          gridCols: row.grid_cols,
          gridRows: row.grid_rows,
        },
      };
    });
  }

  /**
   * 2026-08-25，**待人类补签**（R2）——`displayName`/`tags` 原地改写，**没有状态
   * 限定**（不像 `updateDraft` 要求 `status='draft'`）：`WHERE` 只认 `org_id/key/
   * version`，`sections` 完全不在 `SET` 子句里，物理上不可能被这条 SQL 改动。
   */
  async updateMetadata(cmd: {
    /** Authenticated application actor; omitted only by trusted host/bootstrap callers. */
    readonly actorId?: string;
    readonly orgId: OrgId;
    readonly key: string;
    readonly version: number;
    readonly displayName: string;
    readonly tags: readonly string[];
    /** 版面装帧。空串 = 不画那一带，与 NULL 同义（见迁移文件头）。 */
    readonly title: string;
    readonly footer: string;
    readonly promptText: string;
    /** issue #2825——全量替换，同 `tags`（省略等于清空，见契约那条注释）。 */
    readonly recommendAfter: readonly string[];
  }): Promise<UpdateMetadataOutcome> {
    return this.db.withTenant(cmd.orgId, async (s) => {
      if (cmd.actorId) await s.query("SELECT set_config('app.canvas_template_actor', $1, true), set_config('app.canvas_template_action', $2, true)", [cmd.actorId, "edit"]);
      const r = await s.query<{
        key: string;
        version: number;
        display_name: string;
        status: string;
        builtin: boolean;
        visibility: VisibilityScope;
        underlying_type: string;
        tags: readonly string[];
        title: string;
        footer: string;
        prompt_text: string;
        recommend_after: readonly string[];
      }>(
        // ⚠ `sections` 仍然不在 SET 里——本操作对任何状态生效，靠的就是它物理上碰不到
        //   内容。加进来会让「改装帧」变成一条能绕过不可变快照的路径。
        `UPDATE canvas_templates
            SET display_name = $4, tags = $5::text[], title = $6, footer = $7, prompt_text = $8,
                recommend_after = $9::text[], updated_at = now()
          WHERE org_id = $1 AND key = $2 AND version = $3
         RETURNING key, version, display_name, status, builtin, visibility,
                   underlying_type, tags, title, footer, prompt_text, recommend_after`,
        [
          cmd.orgId, cmd.key, cmd.version, cmd.displayName, [...cmd.tags],
          cmd.title, cmd.footer, cmd.promptText, [...cmd.recommendAfter],
        ],
      );
      const row = r.rows[0];
      if (row === undefined) return { updated: false };
      return {
        updated: true,
        template: {
          key: row.key,
          version: row.version,
          status: row.status as TemplateStatus,
          displayName: row.display_name,
          builtin: row.builtin,
          visibility: row.visibility,
          underlyingType: row.underlying_type,
          tags: [...row.tags],
          title: row.title,
          footer: row.footer,
          promptText: row.prompt_text,
          // ⚠ 这里**不**走 `toGuarded` 里那份内置兜底：本响应回的是「这次写进去的是
          //   什么」，兜底是「读的时候没有配置就给个默认」。写回显里掺兜底，会让
          //   一次"把内置模板的推荐关系清空"的保存看起来没生效（回来的还是默认表），
          //   而库里其实已经空了——下一次列表读取又会显示默认，两处说法不一致。
          recommendAfter: [...row.recommend_after],
        },
      };
    });
  }

  /**
   * 归档同 key 的其它 published 版本 + 把本版本置为 published，**一个事务**
   * （`withTenant` 一次调用就是一个事务，见 `pg-database.ts`）。
   *
   * ⚠ 顺序不能反：先归档旧版再置新版。反过来会在事务中途出现两个 published，
   *   而 `canvas_templates_one_published_per_key` 是**立即**生效的唯一索引（不是
   *   DEFERRABLE），那一刻就会失败。索引挡住了这个顺序错误，这条注释只是说明为什么。
   */
  async publish(cmd: {
    /** Authenticated application actor; omitted only by trusted host/bootstrap callers. */
    readonly actorId?: string;
    readonly orgId: OrgId;
    readonly key: string;
    readonly version: number;
    readonly visibility: VisibilityScope;
  }): Promise<PublishOutcome> {
    return this.db.withTenant(cmd.orgId, async (s) => {
      if (cmd.actorId) await s.query("SELECT set_config('app.canvas_template_actor', $1, true), set_config('app.canvas_template_action', $2, true)", [cmd.actorId, "publish"]);
      const archived = await s.query<{ key: string; version: number }>(
        `UPDATE canvas_templates
            SET status = 'archived', archived_from = 'published', updated_at = now()
          WHERE org_id = $1 AND key = $2 AND version <> $3 AND status = 'published'
          RETURNING key, version`,
        [cmd.orgId, cmd.key, cmd.version],
      );
      await s.query(
        `UPDATE canvas_templates
            SET status = 'published', archived_from = NULL, visibility = $4, updated_at = now()
          WHERE org_id = $1 AND key = $2 AND version = $3`,
        [cmd.orgId, cmd.key, cmd.version, cmd.visibility],
      );
      return {
        archivedVersions: archived.rows.map((r) => ({ key: r.key, version: r.version })),
      };
    });
  }

  async setState(
    orgId: OrgId,
    key: string,
    version: number,
    next: TemplateVersionState,
    actorId?: string,
  ): Promise<void> {
    await this.db.withTenant(orgId, async (s) => {
      if (actorId) await s.query("SELECT set_config('app.canvas_template_actor', $1, true)", [actorId]);
      await s.query(
        `UPDATE canvas_templates
            SET status = $4, archived_from = $5, updated_at = now()
          WHERE org_id = $1 AND key = $2 AND version = $3`,
        [orgId, key, version, next.status, next.archivedFrom ?? null],
      );
    });
  }

  /**
   * ⚠ `DISTINCT`，不是裸 SELECT：契约问的是「有 N 个**议程环节**仍绑定此模板」。
   *   一个环节最多绑两个模板（I-6），所以去不去重今天恰好同值；不去重的那天，
   *   一个环节的两条绑定会被数成两个环节。
   */
  async listBoundSegmentIds(
    orgId: OrgId,
    key: string,
    version: number,
  ): Promise<readonly string[]> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<{ agenda_segment_id: string }>(
        `SELECT DISTINCT agenda_segment_id
           FROM canvas_template_bindings
          WHERE org_id = $1 AND template_key = $2 AND template_version = $3
          ORDER BY agenda_segment_id`,
        [orgId, key, version],
      );
      return r.rows.map((row) => row.agenda_segment_id);
    });
  }

  /* ─────────────────── #493：`bindTemplateToSegment` 的写入面 ─────────────────── */

  async findSegmentWorkshopId(orgId: OrgId, agendaSegmentId: string): Promise<string | null> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<{ workshop_id: string }>(
        `SELECT workshop_id FROM agenda_segments WHERE org_id = $1 AND id = $2`,
        [orgId, agendaSegmentId],
      );
      return r.rows[0]?.workshop_id ?? null;
    });
  }

  async listSegmentBindings(
    orgId: OrgId,
    agendaSegmentId: string,
  ): Promise<readonly SegmentBindingRow[]> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<{ id: string; template_key: string; template_version: number }>(
        `SELECT id, template_key, template_version
           FROM canvas_template_bindings
          WHERE org_id = $1 AND agenda_segment_id = $2
          ORDER BY template_key`,
        [orgId, agendaSegmentId],
      );
      return r.rows.map((row) => ({
        bindingId: row.id,
        agendaSegmentId,
        templateKey: row.template_key,
        boundTemplateVersion: row.template_version,
      }));
    });
  }

  /**
   * ⚠ `ON CONFLICT ... DO NOTHING` + `RETURNING`，**不是**先 `SELECT` 再决定要不要插。
   *   先查后写在并发下两条都会进去，而唯一约束
   *   `canvas_template_bindings_segment_key_uniq` 本来就会挡住第二条——让数据库判，
   *   应用层只翻译结果（同 `advance-agenda-segment.ts` 对 `SEGMENT_ALREADY_ACTIVE` 的纪律）。
   *
   * ⚠ 冲突目标写成约束名而不是列清单：列清单写错一列，`ON CONFLICT` 就落到另一个
   *   （或没有）索引上，插入会在并发下开始真的抛 23505 而不是安静返回零行——
   *   两种行为在单线程测试里完全同形。
   */
  async insertSegmentBinding(cmd: {
    readonly orgId: OrgId;
    readonly bindingId: string;
    readonly agendaSegmentId: string;
    readonly workshopId: string;
    readonly templateKey: string;
    readonly templateVersion: number;
  }): Promise<"inserted" | "conflict"> {
    return this.db.withTenant(cmd.orgId, async (s) => {
      const r = await s.query<{ id: string }>(
        `INSERT INTO canvas_template_bindings
           (id, org_id, agenda_segment_id, workshop_id, template_key, template_version)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT ON CONSTRAINT canvas_template_bindings_segment_key_uniq DO NOTHING
         RETURNING id`,
        [
          cmd.bindingId, cmd.orgId, cmd.agendaSegmentId, cmd.workshopId,
          cmd.templateKey, cmd.templateVersion,
        ],
      );
      return r.rows.length === 1 ? "inserted" : "conflict";
    });
  }
}
