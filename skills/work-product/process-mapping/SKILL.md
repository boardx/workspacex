---
name: process-mapping
version: 1.0.1
capability_id: WX-WORK-S018
metadata:
  work:
    stableId: S018
    domain: "Operations"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
      optional:
        - project.read
        - sandbox.exec
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "operations/skills/process-doc/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "operations/skills/process-optimization/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "github/awesome-copilot"
        path: "skills/draw-io-diagram-generator/SKILL.md"
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S018
    inputSchema:
      type: object
      properties:
        processName:
          type: string
          minLength: 1
          maxLength: 120
        scopeHint:
          type: object
          properties:
            trigger:
              type: string
            endStates:
              type: array
              items:
                type: string
          additionalProperties: false
        sources:
          type: array
          items:
            type: object
            properties:
              sourceId:
                type: string
              versionId:
                type: string
              kind:
                enum:
                  - policy-doc
                  - sop
                  - system-config
                  - event-log
                  - ticket-export
                  - interview-transcript
                  - meeting-minutes
                  - chat-thread
              excerpt:
                type: string
                maxLength: 4000
              eventLog:
                type: object
                properties:
                  artifactId:
                    type: string
                  columns:
                    type: object
                    properties:
                      caseId:
                        type: string
                        minLength: 1
                      activity:
                        type: string
                        minLength: 1
                      timestamp:
                        type: string
                        minLength: 1
                      resource:
                        type: string
                    required:
                      - caseId
                      - activity
                      - timestamp
                    additionalProperties: false
                  timezone:
                    type: string
                required:
                  - artifactId
                  - columns
                  - timezone
                additionalProperties: false
            required:
              - sourceId
              - kind
            additionalProperties: false
            if:
              required:
                - eventLog
            then:
              properties:
                kind:
                  enum:
                    - event-log
                    - ticket-export
          minItems: 1
          maxItems: 200
          contains:
            properties:
              kind:
                enum:
                  - event-log
                  - ticket-export
                  - interview-transcript
                  - meeting-minutes
                  - chat-thread
        lens:
          enum:
            - standard
            - lean
            - quality
            - reengineering
            - automation-exposure
            - service-blueprint
        projectId:
          type: string
        priorMapId:
          type: string
        jurisdiction:
          enum:
            - CN
            - US
            - other
        locale:
          enum:
            - zh-CN
            - en-US
      required:
        - processName
        - sources
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        mapId:
          type: string
        processName:
          type: string
        aliases:
          type: array
          items:
            type: string
        lens:
          enum:
            - standard
            - lean
            - quality
            - reengineering
            - automation-exposure
            - service-blueprint
        baselineRef:
          type: string
        boundary:
          type: object
          properties:
            trigger:
              type: object
              properties:
                text:
                  type: string
                evidenceRefs:
                  type: array
                  items:
                    type: object
                    properties:
                      sourceId:
                        type: string
                      versionId:
                        type: string
                      anchor:
                        type: string
                      quote:
                        type: string
                    required:
                      - sourceId
                    additionalProperties: false
              required:
                - text
                - evidenceRefs
              additionalProperties: false
            endStates:
              type: array
              items:
                type: object
                properties:
                  endId:
                    type: string
                  text:
                    type: string
                  outcome:
                    enum:
                      - success
                      - rejected
                      - abandoned
                      - timeout
                      - other
                  evidenceRefs:
                    type: array
                    items:
                      type: object
                      properties:
                        sourceId:
                          type: string
                        versionId:
                          type: string
                        anchor:
                          type: string
                        quote:
                          type: string
                      required:
                        - sourceId
                      additionalProperties: false
                required:
                  - endId
                  - text
                  - outcome
                  - evidenceRefs
                additionalProperties: false
            suppliers:
              type: array
              items:
                type: string
            inputs:
              type: array
              items:
                type: string
            outputs:
              type: array
              items:
                type: string
            customers:
              type: array
              items:
                type: string
          required:
            - trigger
            - endStates
            - suppliers
            - inputs
            - outputs
            - customers
          additionalProperties: false
        lanes:
          type: array
          items:
            type: object
            properties:
              laneId:
                type: string
              label:
                type: string
              kind:
                enum:
                  - role
                  - system
                  - external-party
              stage:
                enum:
                  - frontstage
                  - backstage
            required:
              - laneId
              - label
              - kind
            additionalProperties: false
        nodes:
          type: array
          items:
            type: object
            properties:
              nodeId:
                type: string
              laneId:
                type: string
              kind:
                enum:
                  - start
                  - activity
                  - decision
                  - wait
                  - end
                  - unknown-path
              label:
                type: string
              basis:
                type: array
                items:
                  enum:
                    - documented
                    - observed
                    - reported
                minItems: 1
                uniqueItems: true
              evidenceRefs:
                type: array
                items:
                  type: object
                  properties:
                    sourceId:
                      type: string
                    versionId:
                      type: string
                    anchor:
                      type: string
                    quote:
                      type: string
                  required:
                    - sourceId
                  additionalProperties: false
              timing:
                anyOf:
                  - type: object
                    properties:
                      timingBasis:
                        const: measured
                      p50Minutes:
                        type: number
                      p90Minutes:
                        type: number
                      sampleCases:
                        type: integer
                        minimum: 1
                    required:
                      - timingBasis
                      - p50Minutes
                      - p90Minutes
                      - sampleCases
                    additionalProperties: false
                  - type: object
                    properties:
                      timingBasis:
                        const: estimated
                      minutes:
                        type: number
                      estimateSourceId:
                        type: string
                    required:
                      - timingBasis
                      - minutes
                      - estimateSourceId
                    additionalProperties: false
              lensTags:
                type: object
                properties:
                  valueClass:
                    enum:
                      - VA
                      - NVA-required
                      - NVA
                  valueReason:
                    type: string
                  inspectionPoint:
                    type: boolean
                  defectDetectedHere:
                    type: boolean
                  inputStructure:
                    enum:
                      - structured
                      - semi
                      - unstructured
                  judgmentDependence:
                    enum:
                      - rule
                      - experience
                      - discretion
                additionalProperties: false
            required:
              - nodeId
              - laneId
              - kind
              - label
              - basis
              - evidenceRefs
            additionalProperties: false
            if:
              properties:
                kind:
                  not:
                    const: unknown-path
            then:
              properties:
                evidenceRefs:
                  minItems: 1
        edges:
          type: array
          items:
            type: object
            properties:
              edgeId:
                type: string
              from:
                type: string
              to:
                type: string
              kind:
                enum:
                  - sequence
                  - handoff
                  - rework
              condition:
                type: string
              frequency:
                type: object
                properties:
                  casesOnEdge:
                    type: number
                  ofCases:
                    type: number
                required:
                  - casesOnEdge
                  - ofCases
                additionalProperties: false
            required:
              - edgeId
              - from
              - to
              - kind
            additionalProperties: false
        divergences:
          type: array
          items:
            type: object
            properties:
              divergenceId:
                type: string
              type:
                enum:
                  - skipped
                  - workaround
                  - reordered
                  - role-shift
                  - extra-loop
              documentedRef:
                type: object
                properties:
                  sourceId:
                    type: string
                  versionId:
                    type: string
                  anchor:
                    type: string
                  quote:
                    type: string
                required:
                  - sourceId
                additionalProperties: false
              practiceRefs:
                type: array
                items:
                  type: object
                  properties:
                    sourceId:
                      type: string
                    versionId:
                      type: string
                    anchor:
                      type: string
                    quote:
                      type: string
                  required:
                    - sourceId
                  additionalProperties: false
              affectedNodeIds:
                type: array
                items:
                  type: string
              note:
                type: string
            required:
              - divergenceId
              - type
              - practiceRefs
              - affectedNodeIds
              - note
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    type:
                      enum:
                        - skipped
                        - role-shift
                        - reordered
                then:
                  required:
                    - documentedRef
              - if:
                  properties:
                    type:
                      const: workaround
                then:
                  not:
                    required:
                      - documentedRef
                  properties:
                    practiceRefs:
                      minItems: 1
        metrics:
          type: object
          properties:
            handoffCount:
              type: number
            reworkEdgeCount:
              type: number
            laneCount:
              type: number
            leadTimeP50Minutes:
              type: number
            processTimeMinutes:
              type: number
            casesAnalyzed:
              type: number
            variantsObserved:
              type: number
          required:
            - handoffCount
            - reworkEdgeCount
            - laneCount
          additionalProperties: false
        unmappedClaims:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              sourceId:
                type: string
              reason:
                enum:
                  - no-evidence
                  - excerpt-mismatch
                  - out-of-boundary
                  - contradicted
            required:
              - text
              - sourceId
              - reason
            additionalProperties: false
        adjacentProcesses:
          type: array
          items:
            type: object
            properties:
              name:
                type: string
              connectsAtNodeId:
                type: string
            required:
              - name
              - connectsAtNodeId
            additionalProperties: false
        openQuestions:
          type: array
          items:
            type: object
            properties:
              questionId:
                type: string
              nodeId:
                type: string
              ask:
                type: string
              whoCouldAnswer:
                type: string
            required:
              - questionId
              - ask
              - whoCouldAnswer
            additionalProperties: false
        sourceWarnings:
          type: array
          items:
            type: object
            properties:
              sourceId:
                type: string
              warning:
                enum:
                  - not-readable
                  - excerpt-mismatch
                  - timezone-missing
                  - clock-skew
            required:
              - sourceId
              - warning
            additionalProperties: false
        injectionFlags:
          type: array
          items:
            type: object
            properties:
              sourceId:
                type: string
              note:
                type: string
            required:
              - sourceId
              - note
            additionalProperties: false
        personIndex:
          type: object
          additionalProperties:
            type: array
            items:
              type: string
        changesSincePrior:
          type: array
          items:
            type: object
            properties:
              nodeId:
                type: string
              change:
                enum:
                  - added
                  - removed
                  - relabeled
                  - moved-lane
            required:
              - nodeId
              - change
            additionalProperties: false
        rendered:
          type: object
          properties:
            mermaid:
              type: string
              pattern: ^flowchart(?:\s|$)
          required:
            - mermaid
          additionalProperties: false
        status:
          enum:
            - validated
            - draft-with-gaps
            - insufficient
      required:
        - mapId
        - processName
        - aliases
        - lens
        - boundary
        - lanes
        - nodes
        - edges
        - divergences
        - metrics
        - unmappedClaims
        - adjacentProcesses
        - openQuestions
        - sourceWarnings
        - injectionFlags
        - rendered
        - status
      additionalProperties: false
---

# 流程建模（S018）

> Work Skill · v2 实体编号 S018 · 领域 Operations
> 依据 `requirements/work-stack-v2/skills/S018-process-mapping.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

BPMN 子集作为元素词表，异常路径、等待时间、审批、交接为必测字段，每个元素带证据与 basis；不产出优化建议（归 S156）。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S018-process-mapping.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S018-process-mapping.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.read
- optional：project.read, sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。
