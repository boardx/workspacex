---
name: problem-framing
version: 1.2.0
capability_id: WX-WORK-S064
metadata:
  work:
    stableId: S064
    evalSuiteId: S064
    domain: Product & Design
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S064-problem-framing.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - en-US
      - zh-CN
    jurisdictions:
      - CN
      - US
    inputSchema:
      type: object
      properties:
        syntheticOnly:
          type: boolean
          const: true
        frameId:
          type: string
          minLength: 1
          maxLength: 400
          pattern: \S
        locale:
          type: string
          enum:
            - en-US
            - zh-CN
        rawFeatureRequest:
          type: string
          minLength: 1
          maxLength: 400
          pattern: \S
        featureTerms:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 400
            pattern: \S
          minItems: 1
          maxItems: 5
        impliedProblems:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 400
            pattern: \S
          minItems: 1
          maxItems: 3
        actor:
          type: object
          properties:
            role:
              type: string
              minLength: 1
              maxLength: 400
              pattern: \S
            situation:
              type: string
              minLength: 1
              maxLength: 400
              pattern: \S
          required:
            - role
            - situation
          additionalProperties: false
        observedStruggles:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 400
            pattern: \S
          minItems: 1
          maxItems: 5
        inScope:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 400
            pattern: \S
          minItems: 1
          maxItems: 5
        outOfScope:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
                minLength: 1
                maxLength: 400
                pattern: \S
              reason:
                type: string
                minLength: 1
                maxLength: 400
                pattern: \S
            required:
              - text
              - reason
            additionalProperties: false
          maxItems: 5
        outcomeSignals:
          type: array
          items:
            type: string
            enum:
              - less-rework
              - fewer-status-requests
              - fewer-missed-handoffs
              - shorter-wait
          minItems: 1
          maxItems: 3
        falsifiers:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 400
            pattern: \S
          maxItems: 5
        alternativeFrames:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
                minLength: 1
                maxLength: 400
                pattern: \S
              discriminatingQuestion:
                type: string
                minLength: 1
                maxLength: 400
                pattern: \S
            required:
              - text
              - discriminatingQuestion
            additionalProperties: false
          maxItems: 5
      required:
        - syntheticOnly
        - frameId
        - locale
        - rawFeatureRequest
        - featureTerms
        - impliedProblems
        - actor
        - observedStruggles
        - inScope
        - outOfScope
        - outcomeSignals
        - falsifiers
        - alternativeFrames
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        frameId:
          type: string
          minLength: 1
          maxLength: 400
          pattern: \S
        version:
          type: number
          const: 1
        status:
          type: string
          enum:
            - draft
            - needs-choice
            - too-broad
            - solution-in-disguise
        locale:
          type: string
          enum:
            - en-US
            - zh-CN
        intake:
          type: object
          properties:
            kind:
              type: string
              const: feature-request
          required:
            - kind
          additionalProperties: false
        strippedSolution:
          type: object
          properties:
            original:
              type: string
              minLength: 1
              maxLength: 400
              pattern: \S
            impliedProblems:
              type: array
              items:
                type: string
                minLength: 1
                maxLength: 400
                pattern: \S
              minItems: 1
              maxItems: 3
          required:
            - original
            - impliedProblems
          additionalProperties: false
        actor:
          type: object
          properties:
            role:
              type: string
              minLength: 1
              maxLength: 400
              pattern: \S
            situation:
              type: string
              minLength: 1
              maxLength: 400
              pattern: \S
          required:
            - role
            - situation
          additionalProperties: false
        struggle:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
                minLength: 1
                maxLength: 400
                pattern: \S
              grounding:
                type: object
                properties:
                  kind:
                    type: string
                    const: assumption
                required:
                  - kind
                additionalProperties: false
            required:
              - text
              - grounding
            additionalProperties: false
          minItems: 1
          maxItems: 5
        costOfInaction:
          type: object
          properties:
            user:
              type: string
              const: unknown
            business:
              type: string
              const: unknown
            trust:
              type: string
              const: unknown
          required:
            - user
            - business
            - trust
          additionalProperties: false
        inScope:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 400
            pattern: \S
          minItems: 1
          maxItems: 5
        outOfScope:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
                minLength: 1
                maxLength: 400
                pattern: \S
              reason:
                type: string
                minLength: 1
                maxLength: 400
                pattern: \S
            required:
              - text
              - reason
            additionalProperties: false
          maxItems: 5
        outcomeSignals:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 400
            pattern: \S
          minItems: 1
          maxItems: 3
        falsifiers:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 400
            pattern: \S
          maxItems: 5
        alternativeFrames:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
                minLength: 1
                maxLength: 400
                pattern: \S
              discriminatingQuestion:
                type: string
                minLength: 1
                maxLength: 400
                pattern: \S
            required:
              - text
              - discriminatingQuestion
            additionalProperties: false
          maxItems: 5
        statement:
          type: string
          maxLength: 900
        openQuestions:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
                minLength: 1
                maxLength: 400
                pattern: \S
              suggestTo:
                type: string
                enum:
                  - S062
                  - S009
            required:
              - text
              - suggestTo
            additionalProperties: false
          maxItems: 20
        handoff:
          type: object
          properties: {}
          additionalProperties: false
      required:
        - frameId
        - version
        - status
        - locale
        - intake
        - strippedSolution
        - actor
        - struggle
        - costOfInaction
        - inScope
        - outOfScope
        - outcomeSignals
        - falsifiers
        - alternativeFrames
        - statement
        - openQuestions
        - handoff
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S064 structured synthetic problem framing

Validate the structured synthetic fixture and call frame(input) in scripts/frame.cjs.

Keep competing problems open for selection, and require explicit boundaries, falsifiers and qualitative outcome directions.

Treat supplied observations as assumptions. This slice neither extracts problems from free text nor resolves evidence, human choices, or downstream handoff.
