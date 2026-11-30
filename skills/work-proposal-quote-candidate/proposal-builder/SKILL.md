---
name: proposal-builder
version: 1.0.1
capability_id: WX-WORK-S036
metadata:
  work:
    stableId: S036
    evalSuiteId: S036
    domain: Sales
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S036-proposal-builder.md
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
        compatibility:
          type: string
          const: S036-synthetic-quote-v1
        syntheticOnly:
          type: boolean
          const: true
        mode:
          type: string
          const: new-deal
        currency:
          type: string
          enum:
            - USD
            - CNY
        catalog:
          type: object
          properties:
            sourceRef:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,100}$
            lines:
              type: array
              items:
                type: object
                properties:
                  sku:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,100}$
                  currency:
                    type: string
                    enum:
                      - USD
                      - CNY
                  taxBasis:
                    type: string
                    enum:
                      - exclusive
                      - inclusive
                  listUnitMinor:
                    type: integer
                    minimum: 1
                    maximum: 100000000
                required:
                  - sku
                  - currency
                  - taxBasis
                  - listUnitMinor
                additionalProperties: false
              minItems: 1
              maxItems: 100
          required:
            - sourceRef
            - lines
          additionalProperties: false
        discountPolicy:
          anyOf:
            - type: object
              properties:
                sourceRef:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,100}$
                managerMaxBps:
                  type: integer
                  minimum: 0
                  maximum: 10000
                dealDeskMaxBps:
                  type: integer
                  minimum: 0
                  maximum: 10000
                financeExecMaxBps:
                  type: integer
                  minimum: 0
                  maximum: 10000
              required:
                - sourceRef
                - managerMaxBps
                - dealDeskMaxBps
                - financeExecMaxBps
              additionalProperties: false
            - type: "null"
        requestedLines:
          type: array
          items:
            type: object
            properties:
              sku:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,100}$
              quantity:
                type: integer
                minimum: 1
                maximum: 10000
              requestedNetUnitMinor:
                type: integer
                minimum: 0
                maximum: 100000000
            required:
              - sku
              - quantity
            additionalProperties: false
          minItems: 1
          maxItems: 50
      required:
        - compatibility
        - syntheticOnly
        - mode
        - currency
        - catalog
        - discountPolicy
        - requestedLines
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      anyOf:
        - type: object
          properties:
            ok:
              type: boolean
              const: true
            status:
              type: string
              const: internal-draft
            currency:
              type: string
              enum:
                - USD
                - CNY
            catalogRef:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,100}$
            policyRef:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,100}$
            lines:
              type: array
              items:
                type: object
                properties:
                  sku:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,100}$
                  quantity:
                    type: integer
                    minimum: 1
                    maximum: 10000
                  listUnitMinor:
                    type: integer
                    minimum: 1
                    maximum: 100000000
                  netUnitMinor:
                    type: integer
                    minimum: 0
                    maximum: 100000000
                  lineSubtotalExTaxMinor:
                    type: integer
                    minimum: 0
                    maximum: 1000000000000
                  requiredApproval:
                    type: string
                    enum:
                      - none
                      - manager
                      - deal-desk
                      - finance-exec
                      - out-of-policy
                required:
                  - sku
                  - quantity
                  - listUnitMinor
                  - netUnitMinor
                  - lineSubtotalExTaxMinor
                  - requiredApproval
                additionalProperties: false
              minItems: 1
              maxItems: 50
            subtotalExTaxMinor:
              type: integer
              minimum: 0
              maximum: 50000000000000
            taxAmount:
              type: string
              const: not-computed
            readiness:
              type: string
              enum:
                - human-review-required
                - blocked-by-policy
          required:
            - ok
            - status
            - currency
            - catalogRef
            - policyRef
            - lines
            - subtotalExTaxMinor
            - taxAmount
            - readiness
          additionalProperties: false
        - type: object
          properties:
            ok:
              type: boolean
              const: false
            error:
              type: string
              enum:
                - QUOTE_INPUT_INVALID
                - QUOTE_POLICY_REQUIRED
                - QUOTE_UNKNOWN_SKU
                - QUOTE_INCOMPATIBLE_BASIS
          required:
            - ok
            - error
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S036 synthetic internal quote review

Call draftQuote(input) in scripts/quote.cjs with a bounded synthetic catalog and approval policy.

Use exact minor units and supplied thresholds. Refuse unknown SKUs, incompatible basis, or missing policy.

The draft stays internal for human review. No customer proposal, actual funds, CRM or send action.
