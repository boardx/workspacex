import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {zodToJsonSchema} from 'zod-to-json-schema';
import {AuditSupportInput,AuditSupportOutput} from '../src/audit-support-candidate';
const root=resolve(fileURLToPath(new URL('../../..',import.meta.url)));
const source=`---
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
    inputSchema: ${JSON.stringify(zodToJsonSchema(AuditSupportInput,{$refStrategy:'none'}))}
    outputSchema: ${JSON.stringify(zodToJsonSchema(AuditSupportOutput,{$refStrategy:'none'}))}
---
# Audit Support — bounded candidate 0.1.0

## 解决什么问题
对调用方提供的合成控制样本检查字段是否齐全，保留缺失与范围拒绝；此候选不提供审计意见。

This original method checks the presence of caller-supplied synthetic control fields, preserving missing values and refusing foreign-project evidence. It does not assess financial statements, controls effectiveness, regulatory compliance or source authenticity. No locale-specific professional rules or approvals are implemented. This is a narrow implementation of the existing S086 bounded input/output contract, pending independent review and G0–G5 qualification.

Run only through the existing skill sandbox: put validated bounded input into request.json and execute scripts/check.cjs. Read audit-support.json, validate against the output contract, and present the human-decision marker. No retrieval capabilities or external providers are needed for this supplied-material-only slice. Neither the sandbox script nor this pack grants permission to retrieve project data.

The upstream audit-xls artifact is reference-only: its spreadsheet audit method is not implemented or copied here. Exact source and license inspection is recorded in references/provenance.json. CN/US metadata describes input language availability only; professional overlays are absent. No professional availability is claimed.

Do not bind this candidate to D063 or any official role as if qualified. No Skill pin, workflow, directory promotion or organization installation is made by the pack builder.
`;
const target=resolve(root,'skills/work-audit/audit-support/SKILL.md');
if(process.argv.includes('--check')){if(readFileSync(target,'utf8')!==source)throw new Error('S086_SCHEMA_DRIFT');}else writeFileSync(target,source);
