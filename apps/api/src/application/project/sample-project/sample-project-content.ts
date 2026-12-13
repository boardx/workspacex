/**
 * backlog E2 -- **single source of content** for the built-in sanitized sample project.
 *
 * Needed for the first-value-moment funnel step "get a cited answer on the sample project":
 * every new org gets a ready-to-query project with a few short materials right out of the box.
 * This file holds those materials, **all fictional**:
 *   · Company "Qinghe Tea", people (referred to as "Sample Person A/B/C", "Interviewee A3"), and figures are fabricated;
 *   · Contains no real companies, names, or contact info; every document starts with a "Sample Material (Fictional)" notice.
 *
 * ⚠ Text here is gated by `scanForPii` in `domain/project/sample-content-pii.ts`
 *   (`tests/project/sample-project-pii-gate.test.ts`): anything shaped like a phone number,
 *   landline, email, national ID, or bank card number fails the gate. Edit content here and keep
 *   that test green -- never keep a second copy elsewhere.
 */

/** Project name. Includes "Sample" and "Deletable" wording so users recognize it immediately in the project list. */
export const SAMPLE_PROJECT_NAME = "【示例】青禾茶饮新品调研（虚构数据，可删除）";

/**
 * Tag marking the sample project (`project_tags`). Idempotency criterion: if the org already has
 * a project with this tag (including archived) ⇒ do not re-seed. Archiving the project counts as
 * "deleting" it, and backfill scripts will not re-create it.
 */
export const SAMPLE_PROJECT_TAG = "内置示例";

/** Container kind: general project (materials + Q&A; research projects merged into general as of #4615), not a workshop (no agenda needed). */
export const SAMPLE_PROJECT_KIND = "general" as const;

export interface SampleDocument {
  readonly filename: string;
  readonly body: string;
}

const DISCLAIMER =
  "> 示例材料（虚构）：本文件由系统内置，用于演示「上传材料 → 提问 → 带引用的回答」。" +
  "公司、人物、数字均为编造，与任何真实主体无关。可随示例项目一起删除。";

export const SAMPLE_DOCUMENTS: readonly SampleDocument[] = [
  {
    filename: "01-项目背景.md",
    body: `# 青禾茶饮 · 春季新品调研 项目背景

${DISCLAIMER}

## 目标
青禾茶饮（虚构）计划在春季推出一款低糖果茶「青柚轻乳」。本次调研要回答三个问题：
1. 目标顾客是否愿意为低糖选项多付 2 元？
2. 新品名称「青柚轻乳」是否容易理解？
3. 首发应选在哪类门店？

## 范围与时间
- 调研周期：第 1 周至第 4 周（虚构）。
- 覆盖 3 类门店：写字楼店、社区店、校园店。
- 负责人：示例人员甲（产品），示例人员乙（门店运营）。

## 预算
总预算 3 万元，其中问卷与访谈 1.2 万元，试饮物料 1.8 万元。
`,
  },
  {
    filename: "02-顾客访谈纪要.md",
    body: `# 顾客访谈纪要（共 12 位受访者，已脱敏）

${DISCLAIMER}

## 关键发现
- 12 位受访者中有 8 位表示「如果口感不打折，愿意为低糖多付 2 元」。
- 写字楼店的受访者最在意出杯速度，平均可接受等待时间约 5 分钟。
- 校园店的受访者对价格最敏感，只有 2 位愿意多付 2 元。
- 名称「青柚轻乳」：7 位能猜到是柚子加奶，5 位以为是纯茶。

## 典型原话（受访者以编号代称）
- 受访者 A3：「下午要开会，买杯不太甜的刚好。」
- 受访者 C7：「学生党，贵两块就换别家了。」
`,
  },
  {
    filename: "03-试饮数据与结论.md",
    body: `# 试饮数据与初步结论

${DISCLAIMER}

## 试饮数据（虚构）
| 门店类型 | 试饮人数 | 愿意购买比例 | 复购意向 |
| --- | --- | --- | --- |
| 写字楼店 | 120 | 68% | 高 |
| 社区店 | 90 | 52% | 中 |
| 校园店 | 150 | 31% | 低 |

## 初步结论
1. **首发门店**：建议先在写字楼店首发，愿意购买比例最高（68%）。
2. **定价**：写字楼店可接受溢价 2 元；校园店建议维持原价或推出小杯。
3. **命名**：约四成受访者误解名称，建议在菜单上补一句「柚子果肉 + 鲜奶」。

## 待办
- 示例人员丙：第 5 周前出菜单文案两版，供 A/B 测试。
`,
  },
];
