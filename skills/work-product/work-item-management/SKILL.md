---
name: work-item-management
version: 1.0.1
capability_id: WX-WORK-S142
metadata:
  work:
    stableId: S142
    domain: "Operations & Project"
    riskClass: low
    dependencies:
      required:
        - board.read
      optional: []
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "productivity/skills/task-management/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/sprint-planning/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
      - repo: "github/awesome-copilot"
        path: "skills/github-issues/SKILL.md"
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S142
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - materialize
            - sprint-commit
            - hygiene-review
            - direct
        projectId:
          type:
            - string
            - 'null'
        candidates:
          type: array
          items:
            type: object
            properties:
              candidateId:
                type: string
              title:
                type: string
              ownerHint:
                anyOf:
                  - type: object
                    properties:
                      principalId:
                        type: string
                      displayName:
                        type: string
                      side:
                        enum:
                          - us
                          - them
                          - unknown
                    additionalProperties: false
                  - type: 'null'
              executorHint:
                type:
                  - string
                  - 'null'
              dueAsStated:
                type:
                  - string
                  - 'null'
              riskLevel:
                anyOf:
                  - const: R1
                  - const: R2
                  - const: R3
                  - type: 'null'
              waitingOn:
                type:
                  - string
                  - 'null'
              predecessorCandidateIds:
                type: array
                items:
                  type: string
              sourceRefs:
                type: array
                items:
                  type: object
                  properties:
                    kind:
                      enum:
                        - s017-task
                        - s154-step
                        - s141-request
                        - s068-backlog
                        - chat-turn
                    id:
                      type: string
                  required:
                    - kind
                    - id
                  additionalProperties: false
                minItems: 1
            required:
              - candidateId
              - title
              - ownerHint
              - sourceRefs
            additionalProperties: false
          maxItems: 200
        existingItems:
          type: array
          items:
            type: object
            properties:
              taskId:
                type: string
              title:
                type: string
              status:
                enum:
                  - inbox
                  - todo
                  - in_progress
                  - review
                  - done
              ownerUserId:
                type: string
              executor:
                type:
                  - string
                  - 'null'
              dueAt:
                type:
                  - string
                  - 'null'
              riskLevel:
                anyOf:
                  - const: R1
                  - const: R2
                  - const: R3
                  - type: 'null'
              waitingOn:
                type:
                  - string
                  - 'null'
              projectId:
                type:
                  - string
                  - 'null'
              originRefs:
                type: array
                items:
                  type: string
            required:
              - taskId
              - title
              - status
              - ownerUserId
              - executor
              - dueAt
              - riskLevel
              - waitingOn
              - projectId
            additionalProperties: false
        activeMemberIds:
          type: array
          items:
            type: string
        auditLastTransitionAt:
          type: object
          additionalProperties:
            type: string
        anchorAt:
          type: string
          format: date-time
        asOf:
          type: string
          format: date-time
        timeZone:
          type: string
        locale:
          enum:
            - zh-CN
            - en-US
        workCalendarRef:
          type: string
        staleDays:
          type: number
        waitingDays:
          type: number
      required:
        - mode
        - projectId
        - existingItems
        - anchorAt
        - asOf
        - timeZone
        - locale
      additionalProperties: false
      if:
        properties:
          mode:
            const: hygiene-review
      then:
        required:
          - activeMemberIds
      else:
        required:
          - candidates
    outputSchema:
      type: object
      properties:
        changeSetId:
          type: string
        mode:
          enum:
            - materialize
            - sprint-commit
            - hygiene-review
            - direct
        projectId:
          type:
            - string
            - 'null'
        proposals:
          type: array
          items:
            anyOf:
              - type: object
                properties:
                  kind:
                    const: create
                  proposalId:
                    type: string
                  candidateId:
                    type: string
                  fields:
                    type: object
                    properties:
                      title:
                        type: string
                      ownerUserId:
                        type: string
                        not:
                          pattern: '^agent:'
                      executor:
                        type:
                          - string
                          - 'null'
                      dueAt:
                        type:
                          - string
                          - 'null'
                      riskLevel:
                        anyOf:
                          - const: R1
                          - const: R2
                          - const: R3
                          - type: 'null'
                      waitingOn:
                        type:
                          - string
                          - 'null'
                      status:
                        enum:
                          - todo
                          - in_progress
                          - review
                          - done
                    required:
                      - title
                      - ownerUserId
                      - executor
                      - dueAt
                      - riskLevel
                      - waitingOn
                      - status
                    additionalProperties: false
                  dueDerivation:
                    type: object
                    properties:
                      stated:
                        type:
                          - string
                          - 'null'
                      kind:
                        enum:
                          - absolute
                          - relative-resolved
                          - unresolvable
                          - none
                      calendar:
                        type: string
                    required:
                      - stated
                      - kind
                    additionalProperties: false
                  originRefs:
                    type: array
                    items:
                      type: string
                  possibleDuplicateOf:
                    type: array
                    items:
                      type: string
                  executableVia:
                    const: POST /tasks
                required:
                  - kind
                  - proposalId
                  - candidateId
                  - fields
                  - dueDerivation
                  - originRefs
                  - executableVia
                additionalProperties: false
                if:
                  properties:
                    dueDerivation:
                      properties:
                        kind:
                          const: unresolvable
                then:
                  properties:
                    fields:
                      properties:
                        dueAt:
                          type: 'null'
                    dueDerivation:
                      properties:
                        stated:
                          type: string
              - type: object
                properties:
                  kind:
                    const: transition
                  proposalId:
                    type: string
                  taskId:
                    type: string
                  from:
                    enum:
                      - inbox
                      - todo
                      - in_progress
                      - review
                      - done
                  to:
                    enum:
                      - inbox
                      - todo
                      - in_progress
                      - review
                      - done
                  reason:
                    type:
                      - string
                      - 'null'
                  reasonEvidence:
                    type: array
                    items:
                      type: string
                  precheck:
                    anyOf:
                      - type: object
                        properties:
                          allowed:
                            const: true
                        required:
                          - allowed
                        additionalProperties: false
                      - type: object
                        properties:
                          allowed:
                            const: false
                          reasonCode:
                            enum:
                              - UNKNOWN_STATUS
                              - NOOP_TRANSITION
                              - INBOX_REENTRY_FORBIDDEN
                              - REASON_REQUIRED
                              - GLOBAL_SCOPE_CROSS_PROJECT_FORBIDDEN
                        required:
                          - allowed
                          - reasonCode
                        additionalProperties: false
                  executableVia:
                    const: PATCH /tasks/:id/status
                required:
                  - kind
                  - proposalId
                  - taskId
                  - from
                  - to
                  - reason
                  - reasonEvidence
                  - precheck
                  - executableVia
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    const: update
                  proposalId:
                    type: string
                  taskId:
                    type: string
                  diff:
                    type: object
                    properties:
                      title:
                        type: string
                      ownerUserId:
                        type: string
                      executor:
                        type:
                          - string
                          - 'null'
                      dueAt:
                        type:
                          - string
                          - 'null'
                      waitingOn:
                        type:
                          - string
                          - 'null'
                    additionalProperties: false
                  executableVia:
                    const: proposed-unwired
                required:
                  - kind
                  - proposalId
                  - taskId
                  - diff
                  - executableVia
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    enum:
                      - merge-suggestion
                      - noop-duplicate
                  proposalId:
                    type: string
                  candidateId:
                    type: string
                  taskId:
                    type: string
                  matchBasis:
                    enum:
                      - origin-ref
                      - title-similarity
                  similarity:
                    type: number
                required:
                  - kind
                  - proposalId
                  - candidateId
                  - taskId
                  - matchBasis
                additionalProperties: false
        dependencyProposals:
          type: array
          items:
            type: object
            properties:
              fromRef:
                type: string
              toRef:
                type: string
              kind:
                const: blocked-by
              executableVia:
                const: proposed-unwired
            required:
              - fromRef
              - toRef
              - kind
              - executableVia
            additionalProperties: false
        needsOwner:
          type: array
          items:
            type: object
            properties:
              candidateId:
                type: string
              taskId:
                type: string
              reason:
                enum:
                  - ambiguous-name
                  - external-party
                  - agent-as-owner
                  - not-in-org
                  - missing
              ownerCandidates:
                type: array
                items:
                  type: string
            required:
              - reason
              - ownerCandidates
            additionalProperties: false
        needsTitle:
          type: array
          items:
            type: string
        findings:
          type: array
          items:
            type: object
            properties:
              taskId:
                type: string
              kind:
                enum:
                  - overdue
                  - stale
                  - waiting-too-long
                  - closure-unverified
                  - not-evaluated
              detail:
                type: string
            required:
              - taskId
              - kind
              - detail
            additionalProperties: false
        unwiredFields:
          type: array
          items:
            type: object
            properties:
              proposalId:
                type: string
              field:
                enum:
                  - sprintId
                  - sourceKind
                  - originRefs
              value:
                type: string
            required:
              - proposalId
              - field
              - value
            additionalProperties: false
        openQuestions:
          type: array
          items:
            type: string
        warnings:
          type: array
          items:
            type: string
        effectState:
          const: proposed-not-applied
      required:
        - changeSetId
        - mode
        - projectId
        - proposals
        - dependencyProposals
        - needsOwner
        - needsTitle
        - findings
        - unwiredFields
        - openQuestions
        - warnings
        - effectState
      additionalProperties: false
---

# 工作项管理（S142）

> Work Skill · v2 实体编号 S142 · 领域 Operations & Project
> 依据 `requirements/work-stack-v2/skills/S142-work-item-management.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

只出建卡/流转/更新/依赖提议，不自行写入；建卡前必须重跑一次读取判重；changeSetId/proposalId 由输入哈希派生保证幂等重放。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S142-work-item-management.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S142-work-item-management.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：board.read
- optional：无
- 完整依赖与授权边界见实体文档对应章节。
