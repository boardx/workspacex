---
name: okr-alignment
version: 1.0.1
capability_id: WX-WORK-S198
metadata:
  work:
    stableId: S198
    evalSuiteId: S198
    domain: Executive
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S198-okr-alignment.md
        commit: f8ced9185840656a825185d21b778c2d77b95da9
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - zh-CN
      - en-US
    jurisdictions:
      - CN
      - US
    inputSchema:
      type: object
      properties:
        compatibility:
          type: string
          const: S198-synthetic-cycle-v1
        cycle:
          type: object
          properties:
            name:
              type: string
              minLength: 1
              maxLength: 160
            start:
              type: string
              format: date
            end:
              type: string
              format: date
          required:
            - name
            - start
            - end
          additionalProperties: false
        objectives:
          type: array
          items:
            type: object
            properties:
              objectiveId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,120}$
              level:
                type: string
                enum:
                  - company
                  - division
                  - team
              text:
                type: string
                minLength: 1
                maxLength: 160
              alignsTo:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,120}$
                maxItems: 10
            required:
              - objectiveId
              - level
              - text
            additionalProperties: false
          minItems: 1
          maxItems: 100
        keyResults:
          type: array
          items:
            type: object
            properties:
              krId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,120}$
              objectiveId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,120}$
              type:
                type: string
                enum:
                  - outcome
                  - output
              baseline:
                anyOf:
                  - type: number
                  - type: "null"
              target:
                anyOf:
                  - type: number
                  - type: "null"
              ownerRef:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,120}$
              metricRef:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,120}$
            required:
              - krId
              - objectiveId
            additionalProperties: false
          maxItems: 200
        config:
          type: object
          properties:
            krPerObjective:
              type: object
              properties:
                min:
                  type: integer
                  minimum: 1
                  maximum: 30
                max:
                  type: integer
                  minimum: 1
                  maximum: 30
              required:
                - min
                - max
              additionalProperties: false
            outputShareThreshold:
              type: number
              minimum: 0
              maximum: 1
          additionalProperties: false
        syntheticOnly:
          type: boolean
          const: true
        mode:
          type: string
          const: cycle-setup-check
        source:
          type: object
          properties:
            artifactId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,120}$
            versionId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,120}$
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
          required:
            - artifactId
            - versionId
            - sha256
          additionalProperties: false
      required:
        - compatibility
        - cycle
        - objectives
        - keyResults
        - syntheticOnly
        - mode
        - source
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      anyOf:
        - type: object
          properties:
            ok:
              type: boolean
              const: true
            mode:
              type: string
              const: cycle-setup-check
            scope:
              type: string
              const: synthetic-structure-check
            cycle:
              type: object
              properties:
                name:
                  type: string
                  minLength: 1
                  maxLength: 160
                start:
                  type: string
                  format: date
                end:
                  type: string
                  format: date
              required:
                - name
                - start
                - end
              additionalProperties: false
            source:
              type: object
              properties:
                artifactId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,120}$
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,120}$
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - artifactId
                - versionId
                - sha256
              additionalProperties: false
            alignment:
              type: object
              properties:
                orphans:
                  type: array
                  items:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  maxItems: 100
                edges:
                  type: array
                  items:
                    type: object
                    properties:
                      from:
                        type: string
                        pattern: ^[A-Za-z0-9_-]{1,120}$
                      to:
                        type: string
                        pattern: ^[A-Za-z0-9_-]{1,120}$
                    required:
                      - from
                      - to
                    additionalProperties: false
                  maxItems: 1000
                levelsCoverage:
                  type: object
                  properties:
                    company:
                      type: integer
                      minimum: 0
                    division:
                      type: integer
                      minimum: 0
                    team:
                      type: integer
                      minimum: 0
                  required:
                    - company
                    - division
                    - team
                  additionalProperties: false
              required:
                - orphans
                - edges
                - levelsCoverage
              additionalProperties: false
            krQuality:
              type: array
              items:
                type: object
                properties:
                  krId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  flags:
                    type: array
                    items:
                      type: string
                      enum:
                        - no-baseline
                        - no-target
                        - no-owner
                        - no-metric-source
                        - output-type
                    maxItems: 5
                required:
                  - krId
                  - flags
                additionalProperties: false
              maxItems: 200
            coverage:
              type: object
              properties:
                objectivesWithoutKr:
                  type: array
                  items:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  maxItems: 100
                krCountOutOfRange:
                  type: array
                  items:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  maxItems: 100
                krWithoutObjective:
                  type: array
                  items:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  maxItems: 200
                outputShare:
                  anyOf:
                    - type: number
                      minimum: 0
                      maximum: 1
                    - type: "null"
                outputShareAboveThreshold:
                  type:
                    - boolean
                    - "null"
              required:
                - objectivesWithoutKr
                - krCountOutOfRange
                - krWithoutObjective
                - outputShare
                - outputShareAboveThreshold
              additionalProperties: false
            definitionRequests:
              type: array
              items:
                type: object
                properties:
                  krId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  need:
                    type: string
                    enum:
                      - metric-definition
                      - baseline
                required:
                  - krId
                  - need
                additionalProperties: false
              maxItems: 400
          required:
            - ok
            - mode
            - scope
            - cycle
            - source
            - alignment
            - krQuality
            - coverage
            - definitionRequests
          additionalProperties: false
        - type: object
          properties:
            ok:
              type: boolean
              const: false
            error:
              type: string
              enum:
                - OKR_INPUT_INVALID
                - OKR_ALIGNS_TO_LOWER_LEVEL
                - OKR_CYCLE_MISMATCH
          required:
            - ok
            - error
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S198 bounded cycle setup check

Call check(input) in scripts/check.cjs with an exact synthetic structured company, division and team OKR worksheet.

Check explicit hierarchical edges, missing measurable fields, orphan targets and output-type share.

Read-only structure check. Do not change objectives, assess individual performance or infer alignment.
