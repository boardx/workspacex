---
name: brand-review
version: 0.1.0
capability_id: WX-WORK-S045
metadata:
  work:
    stableId: S045
    evalSuiteId: S045
    domain: Marketing & Growth
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S045-brand-review.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - en-US
    jurisdictions:
      - CN
      - US
    inputSchema:
      type: object
      properties:
        syntheticOnly:
          type: boolean
          const: true
        locale:
          type: string
          const: en-US
        channel:
          type: string
          enum:
            - landing-page
            - product-email
            - in-app
        artifactVersionId:
          type: string
          minLength: 1
          maxLength: 80
        contentSha256:
          type: string
          pattern: ^[a-f0-9]{64}$
        text:
          type: string
          minLength: 1
          maxLength: 8000
        styleguide:
          type: object
          properties:
            styleguideVersion:
              type: string
              minLength: 1
              maxLength: 80
            channel:
              type: string
              enum:
                - landing-page
                - product-email
                - in-app
            rules:
              type: array
              items:
                type: object
                properties:
                  ruleId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  token:
                    type: string
                    maxLength: 80
                    pattern: ^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$
                  kind:
                    type: string
                    enum:
                      - required
                      - avoid
                required:
                  - ruleId
                  - token
                  - kind
                additionalProperties: false
              minItems: 1
              maxItems: 50
          required:
            - styleguideVersion
            - channel
            - rules
          additionalProperties: false
      required:
        - syntheticOnly
        - locale
        - channel
        - artifactVersionId
        - contentSha256
        - text
        - styleguide
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: brand-terminology-only
        result:
          type: string
          enum:
            - terminology-aligned
            - revision-requested
        disposition:
          type: string
          const: human-review-required
        channel:
          type: string
          enum:
            - landing-page
            - product-email
            - in-app
        artifactVersionId:
          type: string
          minLength: 1
          maxLength: 80
        contentSha256:
          type: string
          pattern: ^[a-f0-9]{64}$
        styleguideVersion:
          type: string
          minLength: 1
          maxLength: 80
        findings:
          type: array
          items:
            type: object
            properties:
              ruleId:
                type: string
                minLength: 1
                maxLength: 80
              token:
                type: string
                maxLength: 80
                pattern: ^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$
              status:
                type: string
                enum:
                  - required-present
                  - required-missing
                  - avoided
                  - forbidden-present
              anchor:
                anyOf:
                  - type: object
                    properties:
                      start:
                        type: integer
                        minimum: 0
                      end:
                        type: integer
                        exclusiveMinimum: 0
                      quote:
                        type: string
                        minLength: 1
                        maxLength: 80
                    required:
                      - start
                      - end
                      - quote
                    additionalProperties: false
                  - type: "null"
            required:
              - ruleId
              - token
              - status
              - anchor
            additionalProperties: false
          minItems: 1
          maxItems: 50
      required:
        - scope
        - result
        - disposition
        - channel
        - artifactVersionId
        - contentSha256
        - styleguideVersion
        - findings
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S045 synthetic brand terminology review

Call review(input) in scripts/review.cjs for channel-specific en-US terminology checks on synthetic content.

Require a frozen text digest and explicitly supplied style guide. Report required or avoided tokens with first-occurrence UTF-16 offsets.

Only assess terminology. A matching report still requires human review and does not approve publication.
