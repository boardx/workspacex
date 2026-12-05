---
name: close-plan
version: 1.0.1
capability_id: WX-WORK-S032
metadata:
  work:
    stableId: S032
    domain: "Sales"
    riskClass: low
    dependencies:
      required: []
      optional:
        - "crm.read"
        - "transcript.read"
        - "mail.read"
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/close-plan/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/deal-advance-gap/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S032
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - build
            - refresh
        opportunity:
          type: object
          properties:
            opportunityId:
              type: string
            ownerId:
              type: string
            accountId:
              type: string
            stage:
              type: string
            amount:
              type:
                - number
                - 'null'
            currency:
              type: string
            closeDate:
              type: string
            nextStep:
              type: string
            sourceRecordRef:
              type: string
          required:
            - opportunityId
            - ownerId
            - accountId
            - stage
            - amount
            - currency
            - sourceRecordRef
          additionalProperties: false
        scope:
          type: object
          properties:
            kind:
              enum:
                - self
                - team
            teamId:
              type: string
          required:
            - kind
          additionalProperties: false
        asOf:
          type: string
        targetSignDate:
          type: string
        contactRoles:
          type: array
          items:
            type: object
            properties:
              contactRef:
                type: string
              displayName:
                type: string
              role:
                enum:
                  - champion
                  - economic-buyer
                  - legal
                  - procurement
                  - security
                  - technical
                  - other
              side:
                const: customer
            required:
              - contactRef
              - displayName
              - role
              - side
            additionalProperties: false
        internalApprovalChain:
          type: array
          items:
            type: object
            properties:
              stepKey:
                type: string
              label:
                type: string
              standardTurnaroundDays:
                type: number
              visibility:
                const: internal
            required:
              - stepKey
              - label
              - visibility
            additionalProperties: false
        evidence:
          type: array
          items:
            type: object
            properties:
              evidenceRef:
                type: string
              kind:
                enum:
                  - transcript
                  - email
                  - customer-doc
                  - crm-note
                  - proposal
              quote:
                type: string
              occurredAt:
                type: string
            required:
              - evidenceRef
              - kind
              - quote
              - occurredAt
            additionalProperties: false
        knownGaps:
          type: array
          items:
            type: object
            properties:
              gapId:
                type: string
              description:
                type: string
              evidenceRef:
                type: string
            required:
              - gapId
              - description
            additionalProperties: false
        priorPlan:
          type: object
          properties:
            planId:
              type: string
            opportunityId:
              type: string
            sourceRecordRef:
              type: string
            mode:
              enum:
                - build
                - refresh
            asOf:
              type: string
            scopeVerified:
              type: object
              properties:
                kind:
                  enum:
                    - self
                    - team
                basis:
                  enum:
                    - server-verified
                    - caller-supplied
              required:
                - kind
                - basis
              additionalProperties: false
            targetSignDate:
              type: string
            targetSource:
              enum:
                - input
                - crm-close-date
            feasibility:
              enum:
                - feasible
                - infeasible
                - indeterminate
            earliestCredibleSignDate:
              type:
                - string
                - 'null'
            criticalPath:
              type: array
              items:
                type: string
            rows:
              type: array
              items:
                type: object
                properties:
                  rowId:
                    type: string
                  step:
                    type: string
                  origin:
                    enum:
                      - org-policy
                      - customer-stated
                      - known-gap
                  owner:
                    type: object
                    properties:
                      side:
                        enum:
                          - us
                          - customer
                          - joint
                      contactRef:
                        type: string
                      ownerUnnamed:
                        const: true
                    required:
                      - side
                    additionalProperties: false
                    if:
                      properties:
                        side:
                          const: customer
                    then:
                      anyOf:
                        - required:
                            - contactRef
                        - required:
                            - ownerUnnamed
                  dependsOn:
                    type: array
                    items:
                      type: string
                  durationDays:
                    type:
                      - number
                      - 'null'
                  durationBasis:
                    enum:
                      - customer-stated
                      - org-standard
                      - unset
                  latestFinish:
                    type:
                      - string
                      - 'null'
                  earliestFinish:
                    type:
                      - string
                      - 'null'
                  totalFloatDays:
                    type:
                      - number
                      - 'null'
                  status:
                    enum:
                      - not-started
                      - in-progress
                      - done
                      - done-unverified
                      - on-track
                      - at-risk
                      - overdue
                  change:
                    enum:
                      - new
                      - removed
                      - unchanged
                      - status-changed
                  removalReason:
                    type: string
                  evidenceRefs:
                    type: array
                    items:
                      type: string
                  completionEvidenceRef:
                    type: string
                  visibility:
                    enum:
                      - customer-shareable
                      - internal
                required:
                  - rowId
                  - step
                  - origin
                  - owner
                  - dependsOn
                  - durationDays
                  - durationBasis
                  - latestFinish
                  - earliestFinish
                  - totalFloatDays
                  - status
                  - evidenceRefs
                  - visibility
                additionalProperties: false
                if:
                  required:
                    - change
                  properties:
                    change:
                      const: removed
                then:
                  required:
                    - removalReason
            blockingRows:
              type: array
              items:
                type: string
            indeterminateRows:
              type: array
              items:
                type: string
            suggestedMissingSteps:
              type: array
              items:
                type: object
                properties:
                  step:
                    type: string
                  reason:
                    type: string
                required:
                  - step
                  - reason
                additionalProperties: false
            championAsks:
              type: array
              items:
                type: object
                properties:
                  contactRef:
                    type: string
                  ask:
                    type: string
                  byDate:
                    type: string
                required:
                  - contactRef
                  - ask
                  - byDate
                additionalProperties: false
            businessCase:
              type: object
              properties:
                sections:
                  type: array
                  items:
                    type: object
                    properties:
                      key:
                        enum:
                          - current-state
                          - desired-outcome
                          - solution-map
                          - investment-return
                          - cost-of-delay
                          - why-us
                      points:
                        type: array
                        items:
                          type: object
                          properties:
                            text:
                              type: string
                            evidenceRefs:
                              type: array
                              items:
                                type: string
                            status:
                              enum:
                                - evidenced
                                - to-validate
                          required:
                            - text
                            - evidenceRefs
                            - status
                          additionalProperties: false
                          if:
                            properties:
                              evidenceRefs:
                                maxItems: 0
                          then:
                            properties:
                              status:
                                const: to-validate
                    required:
                      - key
                      - points
                    additionalProperties: false
                roi:
                  anyOf:
                    - type: object
                      properties:
                        formula:
                          type: string
                        inputs:
                          type: array
                          items:
                            type: object
                            properties:
                              name:
                                type: string
                              value:
                                type: number
                              evidenceRef:
                                type: string
                            required:
                              - name
                              - value
                              - evidenceRef
                            additionalProperties: false
                        result:
                          type: number
                      required:
                        - formula
                        - inputs
                        - result
                      additionalProperties: false
                    - const: not-quantified
                validationQuestions:
                  type: array
                  items:
                    type: string
              required:
                - sections
                - roi
                - validationQuestions
              additionalProperties: false
            crmChangeProposals:
              type: array
              items:
                type: object
                properties:
                  field:
                    enum:
                      - nextStep
                      - closeDate
                  from:
                    type:
                      - string
                      - 'null'
                  to:
                    type: string
                  evidence:
                    type: string
                required:
                  - field
                  - from
                  - to
                  - evidence
                additionalProperties: false
            views:
              type: object
              properties:
                internalView:
                  type: array
                  items:
                    type: string
                customerShareableView:
                  type: array
                  items:
                    type: string
              required:
                - internalView
                - customerShareableView
              additionalProperties: false
            injectionFlags:
              type: array
              items:
                type: object
                properties:
                  evidenceRef:
                    type: string
                  note:
                    type: string
                required:
                  - evidenceRef
                  - note
                additionalProperties: false
          required:
            - planId
            - opportunityId
            - sourceRecordRef
            - mode
            - asOf
            - scopeVerified
            - targetSignDate
            - targetSource
            - feasibility
            - earliestCredibleSignDate
            - criticalPath
            - rows
            - blockingRows
            - indeterminateRows
            - suggestedMissingSteps
            - championAsks
            - crmChangeProposals
            - views
            - injectionFlags
          additionalProperties: false
          allOf:
            - if:
                properties:
                  feasibility:
                    const: infeasible
              then:
                properties:
                  blockingRows:
                    minItems: 1
                  crmChangeProposals:
                    contains:
                      properties:
                        field:
                          const: closeDate
              else:
                properties:
                  blockingRows:
                    maxItems: 0
                  crmChangeProposals:
                    not:
                      contains:
                        properties:
                          field:
                            const: closeDate
            - if:
                properties:
                  feasibility:
                    const: indeterminate
              then:
                properties:
                  indeterminateRows:
                    minItems: 1
                  earliestCredibleSignDate:
                    type: 'null'
            - if:
                properties:
                  mode:
                    const: refresh
              then:
                not:
                  required:
                    - businessCase
        calendar:
          type: object
          properties:
            jurisdiction:
              enum:
                - CN
                - US
                - other
            nonWorkingDates:
              type: array
              items:
                type: string
            workingDates:
              type: array
              items:
                type: string
            customerFiscalYearEnd:
              type: string
          required:
            - jurisdiction
            - nonWorkingDates
          additionalProperties: false
        outputs:
          type: array
          items:
            enum:
              - map
              - business-case
      required:
        - mode
        - opportunity
        - scope
        - asOf
        - contactRoles
        - evidence
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        planId:
          type: string
        opportunityId:
          type: string
        sourceRecordRef:
          type: string
        mode:
          enum:
            - build
            - refresh
        asOf:
          type: string
        scopeVerified:
          type: object
          properties:
            kind:
              enum:
                - self
                - team
            basis:
              enum:
                - server-verified
                - caller-supplied
          required:
            - kind
            - basis
          additionalProperties: false
        targetSignDate:
          type: string
        targetSource:
          enum:
            - input
            - crm-close-date
        feasibility:
          enum:
            - feasible
            - infeasible
            - indeterminate
        earliestCredibleSignDate:
          type:
            - string
            - 'null'
        criticalPath:
          type: array
          items:
            type: string
        rows:
          type: array
          items:
            type: object
            properties:
              rowId:
                type: string
              step:
                type: string
              origin:
                enum:
                  - org-policy
                  - customer-stated
                  - known-gap
              owner:
                type: object
                properties:
                  side:
                    enum:
                      - us
                      - customer
                      - joint
                  contactRef:
                    type: string
                  ownerUnnamed:
                    const: true
                required:
                  - side
                additionalProperties: false
                if:
                  properties:
                    side:
                      const: customer
                then:
                  anyOf:
                    - required:
                        - contactRef
                    - required:
                        - ownerUnnamed
              dependsOn:
                type: array
                items:
                  type: string
              durationDays:
                type:
                  - number
                  - 'null'
              durationBasis:
                enum:
                  - customer-stated
                  - org-standard
                  - unset
              latestFinish:
                type:
                  - string
                  - 'null'
              earliestFinish:
                type:
                  - string
                  - 'null'
              totalFloatDays:
                type:
                  - number
                  - 'null'
              status:
                enum:
                  - not-started
                  - in-progress
                  - done
                  - done-unverified
                  - on-track
                  - at-risk
                  - overdue
              change:
                enum:
                  - new
                  - removed
                  - unchanged
                  - status-changed
              removalReason:
                type: string
              evidenceRefs:
                type: array
                items:
                  type: string
              completionEvidenceRef:
                type: string
              visibility:
                enum:
                  - customer-shareable
                  - internal
            required:
              - rowId
              - step
              - origin
              - owner
              - dependsOn
              - durationDays
              - durationBasis
              - latestFinish
              - earliestFinish
              - totalFloatDays
              - status
              - evidenceRefs
              - visibility
            additionalProperties: false
            if:
              required:
                - change
              properties:
                change:
                  const: removed
            then:
              required:
                - removalReason
        blockingRows:
          type: array
          items:
            type: string
        indeterminateRows:
          type: array
          items:
            type: string
        suggestedMissingSteps:
          type: array
          items:
            type: object
            properties:
              step:
                type: string
              reason:
                type: string
            required:
              - step
              - reason
            additionalProperties: false
        championAsks:
          type: array
          items:
            type: object
            properties:
              contactRef:
                type: string
              ask:
                type: string
              byDate:
                type: string
              rowId:
                type: string
            required:
              - contactRef
              - ask
              - byDate
            additionalProperties: false
        businessCase:
          type: object
          properties:
            sections:
              type: array
              items:
                type: object
                properties:
                  key:
                    enum:
                      - current-state
                      - desired-outcome
                      - solution-map
                      - investment-return
                      - cost-of-delay
                      - why-us
                  points:
                    type: array
                    items:
                      type: object
                      properties:
                        text:
                          type: string
                        evidenceRefs:
                          type: array
                          items:
                            type: string
                        status:
                          enum:
                            - evidenced
                            - to-validate
                      required:
                        - text
                        - evidenceRefs
                        - status
                      additionalProperties: false
                      if:
                        properties:
                          evidenceRefs:
                            maxItems: 0
                      then:
                        properties:
                          status:
                            const: to-validate
                required:
                  - key
                  - points
                additionalProperties: false
            roi:
              anyOf:
                - type: object
                  properties:
                    formula:
                      type: string
                    inputs:
                      type: array
                      items:
                        type: object
                        properties:
                          name:
                            type: string
                          value:
                            type: number
                          evidenceRef:
                            type: string
                        required:
                          - name
                          - value
                          - evidenceRef
                        additionalProperties: false
                    result:
                      type: number
                  required:
                    - formula
                    - inputs
                    - result
                  additionalProperties: false
                - const: not-quantified
            validationQuestions:
              type: array
              items:
                type: string
          required:
            - sections
            - roi
            - validationQuestions
          additionalProperties: false
        crmChangeProposals:
          type: array
          items:
            type: object
            properties:
              field:
                enum:
                  - nextStep
                  - closeDate
              from:
                type:
                  - string
                  - 'null'
              to:
                type: string
              evidence:
                type: string
            required:
              - field
              - from
              - to
              - evidence
            additionalProperties: false
        views:
          type: object
          properties:
            internalView:
              type: array
              items:
                type: string
            customerShareableView:
              type: array
              items:
                type: string
          required:
            - internalView
            - customerShareableView
          additionalProperties: false
        injectionFlags:
          type: array
          items:
            type: object
            properties:
              evidenceRef:
                type: string
              note:
                type: string
            required:
              - evidenceRef
              - note
            additionalProperties: false
        sourceNotes:
          type: array
          items:
            type: string
        error:
          type: object
          properties:
            code:
              enum:
                - CLOSE_PLAN_TARGET_DATE_MISSING
                - CLOSE_PLAN_TARGET_IN_PAST
                - CLOSE_PLAN_DEPENDENCY_CYCLE
                - CLOSE_PLAN_PRIOR_PLAN_MISMATCH
                - CLOSE_PLAN_SCOPE_FORBIDDEN
                - CLOSE_PLAN_EVIDENCE_REF_UNKNOWN
                - CLOSE_PLAN_INPUT_INVALID
            detail:
              type: string
            rowIds:
              type: array
              items:
                type: string
          required: [code, detail]
          additionalProperties: false
      additionalProperties: false
      oneOf:
        - required:
            - planId
            - opportunityId
            - sourceRecordRef
            - mode
            - asOf
            - scopeVerified
            - targetSignDate
            - targetSource
            - feasibility
            - earliestCredibleSignDate
            - criticalPath
            - rows
            - blockingRows
            - indeterminateRows
            - suggestedMissingSteps
            - championAsks
            - crmChangeProposals
            - views
            - injectionFlags
          not:
            required: [error]
        - required: [error]
          maxProperties: 1
      allOf:
        - if:
            required: [feasibility]
            properties:
              feasibility:
                const: infeasible
          then:
            properties:
              blockingRows:
                minItems: 1
              crmChangeProposals:
                contains:
                  properties:
                    field:
                      const: closeDate
          else:
            properties:
              blockingRows:
                maxItems: 0
              crmChangeProposals:
                not:
                  contains:
                    properties:
                      field:
                        const: closeDate
        - if:
            required: [feasibility]
            properties:
              feasibility:
                const: indeterminate
          then:
            properties:
              indeterminateRows:
                minItems: 1
              earliestCredibleSignDate:
                type: 'null'
        - if:
            required: [mode]
            properties:
              mode:
                const: refresh
          then:
            not:
              required:
                - businessCase
---

# 成交计划（S032）

> Work Skill · v2 实体编号 S032 · 领域 Sales
> 依据 `requirements/work-stack-v2/skills/S032-close-plan.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

产出 business case + Mutual Action Plan 两件产物，从目标签约日倒排双方步骤，标出使关闭日期不可能的步骤；没有客户证据的论点是待验证点，不是断言。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S032-close-plan.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S032-close-plan.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：crm.read、transcript.read、mail.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`sales/skills/close-plan/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `anthropics/knowledge-work-plugins`（`sales/skills/deal-advance-gap/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 reference-only）

## 使用本 Skill 的 Workflow

W014 Opportunity-to-Close（矩阵第 20 行）。

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S032 的行；本文件不复述矩阵。
