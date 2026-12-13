#!/usr/bin/env node
/**
 * Full-repository technical debt asset inventory generator.
 *
 * Aggregates live measurements from repo-size, chinese-comments, unused-files,
 * and obsolete-workflows into a single machine-readable inventory JSON artifact
 * at `docs/tech-debt/asset-inventory.json`.
 *
 * Usage:
 *   node scripts/audit/inventory-report.mjs [--write]
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { scanChineseComments } from './chinese-comments.mjs';
import { scanWorkflows } from './obsolete-workflows.mjs';
import { scanRepositorySize } from './repo-size.mjs';
import { scanUnusedFiles } from './unused-files.mjs';

const DEFAULT_OUTPUT = 'docs/tech-debt/asset-inventory.json';

export function buildInventory(cwd = process.cwd()) {
  const repoSize = scanRepositorySize(cwd);
  const chineseComments = scanChineseComments(cwd);
  const unusedFiles = scanUnusedFiles(cwd);
  const workflows = scanWorkflows(cwd);

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    summary: {
      totalTrackedFiles: repoSize.totalTrackedFiles,
      totalMegabytes: repoSize.totalMegabytes,
      largeCodeFilesOver2000Lines: repoSize.largeCodeFiles.filter((f) => f.exceedsLimit).length,
      coreRuntimeFilesWithChineseComments: chineseComments.totalFiles,
      coreRuntimeChineseCommentBlocks: chineseComments.totalComments,
      unusedSourceFileCandidates: unusedFiles.candidateCount,
      githubActionsWorkflows: workflows.totalWorkflows,
    },
    classification: {
      delete: [
        {
          id: 'DEL-01',
          scope: 'Verified zero-reference dead files in apps/api/src',
          risk: 'low',
          status: 'round-1-executed',
        },
        {
          id: 'DEL-02',
          scope: 'Orphan root review provenance artifact (canonical-control.review.provenance.json)',
          risk: 'low',
          status: 'round-1-executed',
        },
        {
          id: 'DEL-03',
          scope: 'Unreferenced frontend components/lib utilities after dynamic-route verification',
          risk: 'medium',
          status: 'backlog',
        },
        {
          id: 'DEL-04',
          scope: 'Deprecated harness rules, one-off repair scripts, and derived state files',
          risk: 'medium',
          status: 'backlog',
        },
      ],
      archive: [
        {
          id: 'ARC-01',
          scope: 'phases/*/ui-preview*, phases/*/evidence/, phases/*/sprints/',
          risk: 'medium',
          status: 'backlog',
        },
        {
          id: 'ARC-02',
          scope: 'evidence/ and docs/evidence/ historical verification screenshots and logs',
          risk: 'medium',
          status: 'backlog',
        },
        {
          id: 'ARC-03',
          scope: 'skills/starter-packs/ historical version snapshots (164 files, ~113 MB)',
          risk: 'medium',
          status: 'backlog',
        },
        {
          id: 'ARC-04',
          scope: 'docs/design/ superseded drafts and implemented requirements/',
          risk: 'low',
          status: 'backlog',
        },
      ],
      split: [
        {
          id: 'SPL-01',
          scope: 'Internal operations plane (apps/coord-gateway, apps/devportal, apps/ops-console, apps/ops-telemetry, packages/coord-*) -> workspacex-cloud',
          risk: 'medium',
          status: 'backlog',
        },
        {
          id: 'SPL-02',
          scope: 'Design preview / dev tools / kitchen-sink routes (apps/web/app/preview, dev, kitchen-sink, lib/mock)',
          risk: 'medium',
          status: 'backlog',
        },
        {
          id: 'SPL-03',
          scope: 'Generic AI engineering harness (.harness/) -> workspacex-harness',
          risk: 'high',
          status: 'backlog',
        },
        {
          id: 'SPL-04',
          scope: 'Optional business extensions (research, survey, interview, recording, desktop) -> modular boundaries',
          risk: 'high',
          status: 'backlog',
        },
      ],
      replaceThenDelete: [
        {
          id: 'RPL-01',
          scope: 'Asset governance in-memory & always-* stubs (in-memory-asset-governance-repository, in-memory-review-clock-repository, always-active-asset-owner-status, always-passing-asset-gate-status)',
          risk: 'high',
          status: 'backlog',
        },
        {
          id: 'RPL-02',
          scope: 'Remaining active in-memory infrastructure stores (session, interview, mcp, rate-limiter) -> durable PG/Redis adapters',
          risk: 'high',
          status: 'backlog',
        },
        {
          id: 'RPL-03',
          scope: 'apps/api/src/kernel.module.ts (3,916 lines) -> domain-scoped NestJS modules',
          risk: 'high',
          status: 'backlog',
        },
      ],
      keep: [
        'apps/api (core runtime, domain logic, DB migrations)',
        'apps/web (production UI, core workflows, i18n)',
        'packages/contracts, packages/whiteboard-core, packages/fabric-markdown, packages/local-runtime',
        'docs/adr/, active architecture & API contract documentation',
        'Self-host compose, upgrade/backup/restore scripts, security & supply-chain checks',
      ],
    },
    repoSize,
    chineseCommentsSummary: {
      totalFiles: chineseComments.totalFiles,
      totalComments: chineseComments.totalComments,
      buckets: chineseComments.buckets,
      topFiles: chineseComments.files.slice(0, 50),
    },
    unusedFilesSummary: {
      candidateCount: unusedFiles.candidateCount,
      candidates: unusedFiles.candidates,
    },
    workflowsSummary: {
      totalWorkflows: workflows.totalWorkflows,
      targetRange: workflows.targetRange,
      manualOnlyCount: workflows.manualOnlyCount,
      byLane: workflows.byLane,
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const inventory = buildInventory(process.cwd());
  if (process.argv.includes('--write')) {
    const outPath = path.join(process.cwd(), DEFAULT_OUTPUT);
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(inventory, null, 2)}\n`, 'utf8');
    console.log(`Wrote asset inventory to ${DEFAULT_OUTPUT}`);
  } else {
    console.log(JSON.stringify(inventory.summary, null, 2));
  }
}
