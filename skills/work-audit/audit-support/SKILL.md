---
name: audit-support
version: 0.1.0
capability_id: WX-WORK-S086
metadata:
  work:
    stableId: S086
    domain: "Finance & Investing"
    riskClass: high
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S086-audit-support.md
        commit: a64a8f9c3f3187e13397fdb6cddcbbf37bb4c646
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/financial-services
        path: plugins/agent-plugins/statement-auditor/skills/audit-xls/SKILL.md
        commit: 3e32c2287dcb637c184c01cc0ad82d6af7e9bb0f
        license: Apache-2.0
        strategy: reference-only
        copied: false
    locales: [en-US, zh-CN]
    jurisdictions: [US, CN]
    evalSuiteId: S086
    inputSchema: {"type":"object","properties":{"intent":{"type":"string","const":"control-field-checks"},"syntheticOnly":{"type":"boolean","const":true},"scope":{"type":"object","properties":{"projectId":{"type":"string","minLength":1,"maxLength":100},"engagementRef":{"type":"string","pattern":"^synthetic:[A-Za-z0-9:_-]+$","maxLength":200}},"required":["projectId","engagementRef"],"additionalProperties":false},"samples":{"type":"array","items":{"type":"object","properties":{"sampleId":{"type":"string","minLength":1,"maxLength":100},"sourceProjectId":{"type":"string","minLength":1,"maxLength":100},"sourceRef":{"type":"string","pattern":"^synthetic:[A-Za-z0-9:_-]+$","maxLength":200},"requiredFields":{"type":"array","items":{"type":"string","minLength":1,"maxLength":100},"minItems":1,"maxItems":30},"fields":{"type":"object","additionalProperties":{"anyOf":[{"type":"string","maxLength":1000},{"type":"number"},{"type":"boolean"},{"type":"null"}]},"propertyNames":{"maxLength":100}}},"required":["sampleId","sourceProjectId","sourceRef","requiredFields","fields"],"additionalProperties":false},"minItems":1,"maxItems":50}},"required":["intent","syntheticOnly","scope","samples"],"additionalProperties":false,"$schema":"http://json-schema.org/draft-07/schema#"}
    outputSchema: {"type":"object","properties":{"stableId":{"type":"string","const":"S086"},"version":{"type":"string","const":"0.1.0"},"status":{"type":"string","const":"candidate-draft"},"summary":{"type":"object","properties":{"total":{"type":"integer","minimum":0},"exceptions":{"type":"integer","minimum":0},"notTestable":{"type":"integer","minimum":0}},"required":["total","exceptions","notTestable"],"additionalProperties":false},"workpapers":{"type":"array","items":{"type":"object","properties":{"sampleId":{"type":"string"},"status":{"type":"string","enum":["fields-present","exception","not-testable"]},"missingFields":{"type":"array","items":{"type":"string"}},"evidenceRefs":{"type":"array","items":{"type":"string","pattern":"^synthetic:[A-Za-z0-9:_-]+$","maxLength":200}},"unknowns":{"type":"array","items":{"type":"string"}}},"required":["sampleId","status","missingFields","evidenceRefs","unknowns"],"additionalProperties":false}},"assumptions":{"type":"array","items":{"type":"string"}},"proposedActions":{"type":"array","items":{"type":"string"}},"validation":{"type":"string","const":"field-presence-only"},"riskFlags":{"type":"array","items":{"type":"string"}},"humanDecisionRequired":{"type":"boolean","const":true},"professionalOpinion":{"type":"string","const":"not-provided"},"sideEffects":{"type":"array","items":{"not":{}},"maxItems":0}},"required":["stableId","version","status","summary","workpapers","assumptions","proposedActions","validation","riskFlags","humanDecisionRequired","professionalOpinion","sideEffects"],"additionalProperties":false,"$schema":"http://json-schema.org/draft-07/schema#"}
---
# Audit Support — bounded candidate 0.1.0

## 解决什么问题
对调用方提供的合成控制样本检查字段是否齐全，保留缺失与范围拒绝；此候选不提供审计意见。

This original method checks the presence of caller-supplied synthetic control fields, preserving missing values and refusing foreign-project evidence. It does not assess financial statements, controls effectiveness, regulatory compliance or source authenticity. No locale-specific professional rules or approvals are implemented. This is a narrow implementation of the existing S086 bounded input/output contract, pending independent review and G0–G5 qualification.

Run only through the existing skill sandbox: put validated bounded input into request.json and execute scripts/check.cjs. Read audit-support.json, validate against the output contract, and present the human-decision marker. No retrieval capabilities or external providers are needed for this supplied-material-only slice. Neither the sandbox script nor this pack grants permission to retrieve project data.

The upstream audit-xls artifact is reference-only: its spreadsheet audit method is not implemented or copied here. Exact source and license inspection is recorded in references/provenance.json. CN/US metadata describes input language availability only; professional overlays are absent. No professional availability is claimed.

Do not bind this candidate to D063 or any official role as if qualified. No Skill pin, workflow, directory promotion or organization installation is made by the pack builder.
