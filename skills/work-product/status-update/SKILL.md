---
name: status-update
version: 1.0.3
capability_id: WX-WORK-S007
metadata:
  work:
    stableId: S007
    domain: "Shared"
    riskClass: low
    dependencies:
      required:
        - project.read
        - knowledge.read
      optional:
        - knowledge.search
        - citation.record
        - board.read
        - approval.read
        - workflow.receipt.read
        - principal.visibility.check
    provenance:
      - repo: "WorkspaceX"
        path: "skills/standard-context/project-status-report/SKILL.md"
        commit: "30c1c4332025151610502988b0379b95ff7298c7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/skills"
        path: "skills/internal-comms/SKILL.md"
        commit: "33375500bcea98d610eb30ce10ac4e59b89c390d"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/stakeholder-update/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S007
    inputSchema:
      type: object
      properties:
        updateKind:
          enum:
            - action-items
            - portfolio-rollup
            - approval-status
            - metric-status
            - subject-status
        subjects:
          type: array
          items:
            type: object
            properties:
              subjectRef:
                anyOf:
                  - type: object
                    properties:
                      kind:
                        const: project
                      projectId:
                        type: string
                    required:
                      - kind
                      - projectId
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: action-item
                      taskId:
                        type: string
                    required:
                      - kind
                      - taskId
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: action-item-proposal
                      changeSetId:
                        type: string
                      proposalId:
                        type: string
                    required:
                      - kind
                      - changeSetId
                      - proposalId
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: approval
                      approvalId:
                        type: string
                    required:
                      - kind
                      - approvalId
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: metric
                      metricId:
                        type: string
                      definitionVersion:
                        type: string
                      thresholdRef:
                        type: object
                        properties:
                          kpiTreeDesignRef:
                            type: string
                          kpiId:
                            type: string
                        required:
                          - kpiTreeDesignRef
                          - kpiId
                        additionalProperties: false
                    required:
                      - kind
                      - metricId
                      - definitionVersion
                    additionalProperties: false
              label:
                type: string
            required:
              - subjectRef
            additionalProperties: false
          minItems: 1
          maxItems: 50
        period:
          type: object
          properties:
            start:
              type: string
              format: date
            end:
              type: string
              format: date
            timezone:
              type: string
            calendar:
              enum:
                - CN-mainland
                - US-federal
                - none
          required:
            - start
            - end
            - timezone
            - calendar
          additionalProperties: false
        audience:
          type: object
          properties:
            kind:
              enum:
                - self
                - team
                - executive
                - cross-functional
                - customer-external
            recipientPrincipalIds:
              type: array
              items:
                type: string
          required:
            - kind
          additionalProperties: false
        priorSnapshotRef:
          type: object
          properties:
            snapshotId:
              type: string
          required:
            - snapshotId
          additionalProperties: false
        rulesConfig:
          type: object
          properties:
            scheduleToleranceWorkingDays:
              type: integer
              minimum: 0
            blockerMaxOpenWorkingDays:
              type: integer
              minimum: 1
            approvalNodeSlaWorkingDays:
              type: integer
              minimum: 1
            requireValidation:
              type: boolean
          additionalProperties: false
        evidence:
          type: array
          items:
            anyOf:
              - type: object
                properties:
                  kind:
                    const: project-overview
                  projectId:
                    type: string
                  observedAt:
                    type: string
                    format: date-time
                required:
                  - kind
                  - projectId
                  - observedAt
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    const: knowledge-citation
                  sourceId:
                    type: string
                  versionId:
                    type: string
                  projectId:
                    type: string
                  citationAnchor:
                    type: string
                  quote:
                    type: string
                  accessibleAt:
                    type: string
                    format: date-time
                required:
                  - kind
                  - sourceId
                  - versionId
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    const: extracted-fact
                  subjectIndex:
                    type: number
                  field:
                    enum:
                      - milestone
                      - blocker
                      - no-open-blockers
                  value:
                    anyOf:
                      - type: object
                        properties:
                          name:
                            type: string
                          targetDate:
                            type: string
                          forecastDate:
                            type:
                              - string
                              - 'null'
                        required:
                          - name
                          - targetDate
                          - forecastDate
                        additionalProperties: false
                      - type: object
                        properties:
                          summary:
                            type: string
                          openedAt:
                            type: string
                          ownerName:
                            type:
                              - string
                              - 'null'
                          mitigation:
                            type:
                              - string
                              - 'null'
                        required:
                          - summary
                          - openedAt
                          - ownerName
                          - mitigation
                        additionalProperties: false
                      - type: object
                        properties:
                          statedAt:
                            type: string
                        required:
                          - statedAt
                        additionalProperties: false
                  fromCitation:
                    type: object
                    properties:
                      sourceId:
                        type: string
                      versionId:
                        type: string
                      quote:
                        type: string
                        maxLength: 500
                    required:
                      - sourceId
                      - versionId
                      - quote
                    additionalProperties: false
                  check:
                    type: object
                    properties:
                      quoteFound:
                        type:
                          - boolean
                          - 'null'
                      valueInQuote:
                        type:
                          - boolean
                          - 'null'
                    required:
                      - quoteFound
                      - valueInQuote
                    additionalProperties: false
                required:
                  - kind
                  - subjectIndex
                  - field
                  - value
                  - fromCitation
                  - check
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    const: work-item-snapshot
                  item:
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
                      lastTransitionAt:
                        type: string
                        format: date-time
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
                  observedAt:
                    type: string
                    format: date-time
                  via:
                    enum:
                      - board.read
                      - caller
                required:
                  - kind
                  - item
                  - observedAt
                  - via
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    const: s142-changeset
                  changeSet:
                    type: object
                    properties:
                      changeSetId:
                        type: string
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
                      effectState:
                        const: proposed-not-applied
                    required:
                      - changeSetId
                      - proposals
                      - needsOwner
                      - findings
                      - effectState
                    additionalProperties: false
                  observedAt:
                    type: string
                    format: date-time
                required:
                  - kind
                  - changeSet
                  - observedAt
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    const: approval-node-snapshot
                  approvalId:
                    type: string
                  nodeId:
                    type: string
                  state:
                    enum:
                      - pending
                      - approved
                      - rejected
                      - withdrawn
                  enteredCurrentNodeAt:
                    type: string
                    format: date-time
                  observedAt:
                    type: string
                    format: date-time
                required:
                  - kind
                  - approvalId
                  - nodeId
                  - state
                  - enteredCurrentNodeAt
                  - observedAt
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    const: workflow-receipt
                  receiptId:
                    type: string
                  workflowInstanceId:
                    type: string
                required:
                  - kind
                  - receiptId
                  - workflowInstanceId
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    const: metric-reading
                  metricId:
                    type: string
                  definitionVersion:
                    type: string
                  value:
                    type:
                      - number
                      - 'null'
                  sampleSize:
                    type:
                      - number
                      - 'null'
                  windowStart:
                    type: string
                    format: date-time
                  windowEnd:
                    type: string
                    format: date-time
                  datasetId:
                    type: string
                  producedBy:
                    enum:
                      - S165
                      - caller
                required:
                  - kind
                  - metricId
                  - definitionVersion
                  - value
                  - sampleSize
                  - windowStart
                  - windowEnd
                  - producedBy
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    const: kpi-threshold
                  kpiTreeDesignRef:
                    type: string
                  kpiId:
                    type: string
                  thresholds:
                    type: object
                    properties:
                      warn:
                        type: number
                      critical:
                        type: number
                      direction:
                        enum:
                          - above
                          - below
                      minSampleSize:
                        type: number
                    required:
                      - warn
                      - critical
                      - direction
                    additionalProperties: false
                required:
                  - kind
                  - kpiTreeDesignRef
                  - kpiId
                  - thresholds
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    const: validation-report
                  report:
                    type: object
                    properties:
                      gate:
                        enum:
                          - pass
                          - pass-with-caveats
                          - block
                      rules:
                        type: array
                        items:
                          type: object
                          properties:
                            ruleId:
                              type: string
                            layer:
                              enum:
                                - schema
                                - relational
                                - derivation
                                - reconciliation
                                - profile
                            family:
                              enum:
                                - join-explosion
                                - survivorship
                                - partial-period
                                - denominator-shift
                                - average-of-averages
                                - timezone
                                - outcome-defined-segment
                            severity:
                              enum:
                                - blocker
                                - major
                                - minor
                            severitySource:
                              enum:
                                - default
                                - override
                            status:
                              enum:
                                - pass
                                - fail
                                - unverifiable
                            unverifiableReason:
                              enum:
                                - missing-primary-key
                                - missing-contract
                                - capability-denied
                                - sample-only
                            failureCount:
                              type: number
                            failures:
                              type: array
                              items:
                                type: object
                                properties:
                                  datasetId:
                                    type: string
                                  rowKey:
                                    type: string
                                  column:
                                    type: string
                                  observed:
                                    type: string
                                  expected:
                                    type: string
                                required:
                                  - datasetId
                                  - rowKey
                                  - observed
                                  - expected
                                additionalProperties: false
                            suggestedRemediation:
                              type: object
                              properties:
                                action:
                                  enum:
                                    - dedupe-by-key
                                    - exclude-partial-period
                                    - remap-account
                                    - re-query-at-grain
                                    - ask-owner
                                target:
                                  type: string
                                rationale:
                                  type: string
                              required:
                                - action
                                - target
                                - rationale
                              additionalProperties: false
                          required:
                            - ruleId
                            - layer
                            - severity
                            - severitySource
                            - status
                            - failureCount
                            - failures
                          additionalProperties: false
                          allOf:
                            - if:
                                properties:
                                  status:
                                    const: fail
                              then:
                                properties:
                                  failureCount:
                                    minimum: 1
                                  failures:
                                    minItems: 1
                            - if:
                                properties:
                                  status:
                                    const: pass
                              then:
                                properties:
                                  failureCount:
                                    const: 0
                      snapshots:
                        type: array
                        items:
                          type: object
                          properties:
                            datasetId:
                              type: string
                            sha256:
                              type: string
                            rowCount:
                              type: number
                            columns:
                              type: array
                              items:
                                type: object
                                properties:
                                  name:
                                    type: string
                                  inferredType:
                                    type: string
                                  nullRate:
                                    type: number
                                required:
                                  - name
                                  - inferredType
                                  - nullRate
                                additionalProperties: false
                          required:
                            - datasetId
                            - sha256
                            - rowCount
                            - columns
                          additionalProperties: false
                      ruleSetDigest:
                        type: string
                        pattern: ^[0-9a-f]{64}$
                    required:
                      - gate
                      - rules
                      - snapshots
                      - ruleSetDigest
                    additionalProperties: false
                  observedAt:
                    type: string
                    format: date-time
                required:
                  - kind
                  - report
                  - observedAt
                additionalProperties: false
        userProvidedFacts:
          type: array
          items:
            type: object
            properties:
              subjectIndex:
                type: number
              field:
                type: string
              value:
                type: string
              statedBy:
                const: caller
            required:
              - subjectIndex
              - field
              - value
              - statedBy
            additionalProperties: false
        statusOverrides:
          type: array
          items:
            type: object
            properties:
              subjectIndex:
                type: number
              status:
                enum:
                  - green
                  - yellow
                  - red
              reason:
                type: string
            required:
              - subjectIndex
              - status
              - reason
            additionalProperties: false
      required:
        - updateKind
        - subjects
        - period
        - audience
        - rulesConfig
        - evidence
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        schemaVersion:
          const: s007.v1
        updateKind:
          enum:
            - action-items
            - portfolio-rollup
            - approval-status
            - metric-status
            - subject-status
        period:
          type: object
          properties:
            start:
              type: string
            end:
              type: string
            timezone:
              type: string
            calendar:
              enum:
                - CN-mainland
                - US-federal
                - none
          required:
            - start
            - end
            - timezone
            - calendar
          additionalProperties: false
        asOf:
          type: string
          format: date-time
        audience:
          type: object
          properties:
            kind:
              enum:
                - self
                - team
                - executive
                - cross-functional
                - customer-external
            clearance:
              enum:
                - cleared
                - author-only
            clearanceBasis:
              enum:
                - server-verified-recipients
                - no-recipient-check-available
          required:
            - kind
            - clearance
            - clearanceBasis
          additionalProperties: false
        items:
          type: array
          items:
            type: object
            properties:
              subjectIndex:
                type: number
              subjectRef:
                anyOf:
                  - type: object
                    properties:
                      kind:
                        const: project
                      projectId:
                        type: string
                    required:
                      - kind
                      - projectId
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: action-item
                      taskId:
                        type: string
                    required:
                      - kind
                      - taskId
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: action-item-proposal
                      changeSetId:
                        type: string
                      proposalId:
                        type: string
                    required:
                      - kind
                      - changeSetId
                      - proposalId
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: approval
                      approvalId:
                        type: string
                    required:
                      - kind
                      - approvalId
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: metric
                      metricId:
                        type: string
                      definitionVersion:
                        type: string
                      thresholdRef:
                        type: object
                        properties:
                          kpiTreeDesignRef:
                            type: string
                          kpiId:
                            type: string
                        required:
                          - kpiTreeDesignRef
                          - kpiId
                        additionalProperties: false
                    required:
                      - kind
                      - metricId
                      - definitionVersion
                    additionalProperties: false
              displayName:
                type: string
              computedStatus:
                enum:
                  - green
                  - yellow
                  - red
                  - unknown
                  - needs-human-judgment
              ruleId:
                type: string
                minLength: 1
              unknownReason:
                enum:
                  - no-evidence
                  - stale-evidence
                  - missing-fact
                  - dependency-unavailable
                  - forbidden
                  - not-materialized
                  - version-mismatch
                  - validation-failed
                  - insufficient-sample
              humanJudgmentReason:
                enum:
                  - tolerance-not-configured
                  - no-threshold-defined
                  - threshold-inconsistent
                  - conflicting-evidence
                  - extraction-unverified
                  - no-due-date
                  - approval-withdrawn
              override:
                type: object
                properties:
                  status:
                    enum:
                      - green
                      - yellow
                      - red
                  reason:
                    type: string
                  overriddenBy:
                    type: string
                  verifiedAt:
                    type: string
                required:
                  - status
                  - reason
                  - overriddenBy
                  - verifiedAt
                additionalProperties: false
              effectiveStatus:
                enum:
                  - green
                  - yellow
                  - red
                  - unknown
                  - needs-human-judgment
              facts:
                type: array
                items:
                  type: object
                  properties:
                    field:
                      type: string
                    value:
                      type:
                        - string
                        - number
                        - 'null'
                    evidenceRefIds:
                      type: array
                      items:
                        type: string
                    provenance:
                      enum:
                        - stored
                        - extracted-verified
                        - model-extracted
                        - user-provided
                  required:
                    - field
                    - value
                    - evidenceRefIds
                    - provenance
                  additionalProperties: false
              missingFacts:
                type: array
                items:
                  type: string
              delta:
                anyOf:
                  - type: object
                    properties:
                      kind:
                        const: not-provable
                    required:
                      - kind
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: unchanged
                    required:
                      - kind
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: changed
                      from:
                        enum:
                          - green
                          - yellow
                          - red
                          - unknown
                          - needs-human-judgment
                      to:
                        enum:
                          - green
                          - yellow
                          - red
                          - unknown
                          - needs-human-judgment
                      changeReason:
                        type: string
                      changeEvidenceRefIds:
                        type: array
                        items:
                          type: string
                    required:
                      - kind
                      - from
                      - to
                      - changeReason
                      - changeEvidenceRefIds
                    additionalProperties: false
            required:
              - subjectIndex
              - subjectRef
              - displayName
              - computedStatus
              - ruleId
              - effectiveStatus
              - facts
              - missingFacts
              - delta
            additionalProperties: false
          minItems: 1
          maxItems: 50
        progress:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              subjectIndex:
                type: number
              evidenceRefIds:
                type: array
                items:
                  type: string
              periodBound:
                enum:
                  - in-period
                  - next-period
            required:
              - text
              - subjectIndex
              - evidenceRefIds
              - periodBound
            additionalProperties: false
        plans:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              subjectIndex:
                type: number
              evidenceRefIds:
                type: array
                items:
                  type: string
              periodBound:
                enum:
                  - in-period
                  - next-period
            required:
              - text
              - subjectIndex
              - evidenceRefIds
              - periodBound
            additionalProperties: false
        problems:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              subjectIndex:
                type: number
              evidenceRefIds:
                type: array
                items:
                  type: string
              periodBound:
                enum:
                  - in-period
                  - next-period
            required:
              - text
              - subjectIndex
              - evidenceRefIds
              - periodBound
            additionalProperties: false
        proposals:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              subjectIndex:
                type: number
            required:
              - text
            additionalProperties: false
        asks:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              askedOf:
                enum:
                  - audience
                  - named-owner
              ownerDisplayName:
                type: string
              dueBy:
                type: string
            required:
              - text
              - askedOf
            additionalProperties: false
        evidenceLedger:
          type: array
          items:
            type: object
            properties:
              evidenceRefId:
                type: string
              kind:
                enum:
                  - project-overview
                  - knowledge-citation
                  - extracted-fact
                  - work-item-snapshot
                  - s142-changeset
                  - approval-node-snapshot
                  - workflow-receipt
                  - metric-reading
                  - kpi-threshold
                  - validation-report
              locator:
                type: string
              observedAt:
                type:
                  - string
                  - 'null'
              verified:
                type: boolean
            required:
              - evidenceRefId
              - kind
              - locator
              - observedAt
              - verified
            additionalProperties: false
        redactions:
          type: array
          items:
            type: object
            properties:
              assertionHash:
                type: string
              reason:
                enum:
                  - recipient-not-cleared
                  - internal-only-field
                  - personal-data
                  - sensitivity-flag
            required:
              - assertionHash
              - reason
            additionalProperties: false
        sensitivityFlags:
          type: array
          items:
            type: object
            properties:
              kind:
                enum:
                  - possible-mnpi
                  - personal-data
                  - commercial-terms
              subjectIndex:
                type: number
              note:
                type: string
            required:
              - kind
              - subjectIndex
              - note
            additionalProperties: false
        counts:
          type: object
          properties:
            green:
              type: number
            yellow:
              type: number
            red:
              type: number
            unknown:
              type: number
            needsHumanJudgment:
              type: number
          required:
            - green
            - yellow
            - red
            - unknown
            - needsHumanJudgment
          additionalProperties: false
        renderedDraft:
          type: object
          properties:
            format:
              const: markdown
            body:
              type: string
            deliveryState:
              const: draft-not-sent
          required:
            - format
            - body
            - deliveryState
          additionalProperties: false
      required:
        - schemaVersion
        - updateKind
        - period
        - asOf
        - audience
        - items
        - progress
        - plans
        - problems
        - proposals
        - asks
        - evidenceLedger
        - redactions
        - sensitivityFlags
        - counts
        - renderedDraft
      additionalProperties: false
---

# 状态更新（S007）

> Work Skill · v2 实体编号 S007 · 领域 Shared
> 依据 `requirements/work-stack-v2/skills/S007-status-update.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

Progress/Plans/Problems 三段时间窗，G/Y/R 由规则定色而非主观判断，每条断言挂证据，受众清算由服务端核实而非调用方声明。

项目里程碑等抽取事实必须由已授权的原文逐条核实。若对应核验仍未执行，例如 `check.quoteFound` 或 `check.valueInQuote` 为 `null`，按 SR-P1 输出 `computedStatus: "needs-human-judgment"`、`effectiveStatus: "needs-human-judgment"` 和 `humanJudgmentReason: "extraction-unverified"`。读取项目概览只能确认该项目可见，不能证明引文或提取值。不要把未核实事实标成 `extracted-verified`，也不要用它给状态定色。核验明确为 false 的抽取事实按缺失处理。

项目概览已取得但没有可核验的里程碑时，按 SR-P2 输出 `effectiveStatus: "unknown"`、`unknownReason: "missing-fact"` 和 `missingFacts: ["milestones"]`。空的回流记录或缺少蓝图都无法确认里程碑。草稿说明里程碑资料缺失，待核实后再判断进度。概览本身不可读时按读取失败规则处理。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S007-status-update.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S007-status-update.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：project.read, knowledge.read
- optional：knowledge.search, citation.record, board.read, approval.read, workflow.receipt.read, principal.visibility.check
- 完整依赖与授权边界见实体文档对应章节。
