---
name: sql-query
version: 1.0.2
capability_id: WX-WORK-S160
metadata:
  work:
    stableId: S160
    domain: "Data"
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: "anthropics/knowledge-work-plugins（本地克隆 `scratchpad/upstream/kwp`）"
        path: "data/skills/write-query/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "github/awesome-copilot（`scratchpad/upstream/awesome-copilot`）"
        path: "skills/postgresql-optimization/SKILL.md"
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S160
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - answer
            - reconcile
        question:
          type: string
          minLength: 1
          maxLength: 2000
        spec:
          type: object
          properties:
            grain:
              type: array
              items:
                type: string
              minItems: 1
              maxItems: 6
            measures:
              type: array
              items:
                type: object
                properties:
                  name:
                    type: string
                  aggregate:
                    enum:
                      - count
                      - count_distinct
                      - sum
                      - avg
                      - ratio
                      - min
                      - max
                  numerator:
                    type: string
                  denominator:
                    type: string
                required:
                  - name
                  - aggregate
                additionalProperties: false
                if:
                  properties:
                    aggregate:
                      const: ratio
                then:
                  required:
                    - numerator
                    - denominator
            filters:
              type: array
              items:
                type: object
                properties:
                  field:
                    type: string
                  op:
                    enum:
                      - '='
                      - '!='
                      - in
                      - '>='
                      - <
                  value:
                    anyOf:
                      - type: string
                      - type: array
                        items:
                          type: string
                required:
                  - field
                  - op
                  - value
                additionalProperties: false
            timeWindow:
              type: object
              properties:
                field:
                  type: string
                from:
                  type: string
                to:
                  type: string
                timezone:
                  type: string
              required:
                - field
                - from
                - to
                - timezone
              additionalProperties: false
            expectedMaxRows:
              type: integer
              minimum: 1
              maximum: 100000
          required:
            - grain
            - measures
          additionalProperties: false
        reconcile:
          type: object
          properties:
            leftView:
              type: string
            rightView:
              type: string
            key:
              type: array
              items:
                type: string
            compare:
              type: array
              items:
                type: string
          required:
            - leftView
            - rightView
            - key
            - compare
          additionalProperties: false
        weekStart:
          enum:
            - monday
            - sunday
      required:
        - mode
        - question
      additionalProperties: false
      if:
        properties:
          mode:
            const: reconcile
      then:
        required:
          - reconcile
      else:
        not:
          required:
            - reconcile
    outputSchema:
      type: object
      properties:
        status:
          enum:
            - answered
            - needs_clarification
            - refused
        spec:
          type: object
          properties:
            grain:
              type: array
              items:
                type: string
              minItems: 1
              maxItems: 6
            measures:
              type: array
              items:
                type: object
                properties:
                  name:
                    type: string
                  aggregate:
                    enum:
                      - count
                      - count_distinct
                      - sum
                      - avg
                      - ratio
                      - min
                      - max
                  numerator:
                    type: string
                  denominator:
                    type: string
                required:
                  - name
                  - aggregate
                additionalProperties: false
                if:
                  properties:
                    aggregate:
                      const: ratio
                then:
                  required:
                    - numerator
                    - denominator
            filters:
              type: array
              items:
                type: object
                properties:
                  field:
                    type: string
                  op:
                    enum:
                      - '='
                      - '!='
                      - in
                      - '>='
                      - <
                  value:
                    anyOf:
                      - type: string
                      - type: array
                        items:
                          type: string
                required:
                  - field
                  - op
                  - value
                additionalProperties: false
            timeWindow:
              type: object
              properties:
                field:
                  type: string
                from:
                  type: string
                to:
                  type: string
                timezone:
                  type: string
              required:
                - field
                - from
                - to
                - timezone
              additionalProperties: false
            expectedMaxRows:
              type: integer
              minimum: 1
              maximum: 100000
          required:
            - grain
            - measures
          additionalProperties: false
        sql:
          type: string
          maxLength: 16384
        sqlSha256:
          type: string
          pattern: ^[0-9a-f]{64}$
        dataSourceId:
          type: string
        schemaSnapshot:
          type: array
          items:
            type: object
            properties:
              view:
                type: string
              columns:
                type: array
                items:
                  type: string
            required:
              - view
              - columns
            additionalProperties: false
        result:
          type: object
          properties:
            columns:
              type: array
              items:
                type: string
            rows:
              type: array
              items:
                type: object
                additionalProperties: {}
              maxItems: 100
            rowCount:
              type: integer
              minimum: 0
              maximum: 100
            truncated:
              const: false
          required:
            - columns
            - rows
            - rowCount
            - truncated
          additionalProperties: false
        probeFindings:
          type: array
          items:
            type: object
            properties:
              kind:
                enum:
                  - join_fanout
                  - zero_denominator
                  - null_in_grain
                  - window_edge
              detail:
                type: string
              affectedGroups:
                type: number
            required:
              - kind
              - detail
              - affectedGroups
            additionalProperties: false
        assumptions:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
              text:
                type: string
              alternative:
                type: string
            required:
              - id
              - text
            additionalProperties: false
        clarifications:
          type: array
          items:
            type: string
        error:
          anyOf:
            - type: object
              properties:
                code:
                  const: SPEC_AMBIGUOUS
                missing:
                  type: array
                  items:
                    enum:
                      - grain
                      - measures
                      - timeWindow
                      - timezone
                      - denominator
              required:
                - code
                - missing
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: COLUMN_NOT_IN_SCHEMA
                column:
                  type: string
              required:
                - code
                - column
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: RESULT_TRUNCATED
                expectedMaxRows:
                  type: number
              required:
                - code
                - expectedMaxRows
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: STATEMENT_NOT_SUPPORTED
              required:
                - code
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: SOURCE_REFUSED
                retryable:
                  const: false
              required:
                - code
                - retryable
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: BUSY
                retryable:
                  const: true
              required:
                - code
                - retryable
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: UPSTREAM_REVIEW_REQUIRED
                retryable:
                  const: false
              required:
                - code
                - retryable
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: PERMISSION_DENIED
                retryable:
                  const: false
              required:
                - code
                - retryable
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: INPUT_INVALID
                issues:
                  type: array
                  items:
                    type: string
              required:
                - code
                - issues
              additionalProperties: false
        toolCalls:
          type: integer
          minimum: 0
          maximum: 4
      required:
        - status
        - spec
        - sql
        - sqlSha256
        - dataSourceId
        - schemaSnapshot
        - probeFindings
        - assumptions
        - toolCalls
      additionalProperties: false
      allOf:
        - if:
            properties:
              status:
                const: answered
          then:
            required:
              - result
            not:
              required:
                - error
          else:
            not:
              required:
                - result
        - if:
            properties:
              status:
                const: needs_clarification
          then:
            required:
              - clarifications
            properties:
              clarifications:
                minItems: 1
---

# SQL 查询（S160）

> Work Skill · v2 实体编号 S160 · 领域 Data
> 依据 `requirements/work-stack-v2/skills/S160-sql-query.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

回答一个具体问题：「把一个已界定好的数据问题，变成一条在已授权只读数据源上可执行、结果口径可解释、可复算的 SQL，并拿回有界的结果行。」

## 核实只读来源与执行结果

1. 仅使用环境授权的数据源。先列出视图、核对可用列，再执行单条只读 `SELECT`。日期型窗口按声明时区把起止日期转换成本地午夜，用起点 `>=` 和终点 `<` 过滤时间戳。跨时区时保留 `AT TIME ZONE`，不要用 `BETWEEN` 带入结束时刻。
2. 查询成功且结果在行数和大小限制内时，使用 `status = "answered"`，将执行器返回的 `result` 原样写入报告。用报告中原始 SQL 的 UTF-8 字节计算 SHA-256 并写入 `sqlSha256`；执行器提供摘要时沿用其摘要。保持 SQL 原文以避免摘要与文本不一致。
3. `toolCalls` 使用实际只读调用次数，包含查视图、读结构与查数据，上限为 4。没有完整执行结果时返回澄清或拒绝的状态，并省略 `result`。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S160-sql-query.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S160-sql-query.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：（见实体文档）
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins（本地克隆 `scratchpad/upstream/kwp`）`（`data/skills/write-query/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `github/awesome-copilot（`scratchpad/upstream/awesome-copilot`）`（`skills/postgresql-optimization/SKILL.md`，commit `6c4d33b9cfca…`，MIT，策略 reference-only）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S160 的行；本文件不复述矩阵。
