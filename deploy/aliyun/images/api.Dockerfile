# Build from repository root. NODE_IMAGE must be a reviewed digest-pinned image.
ARG NODE_IMAGE
FROM ${NODE_IMAGE} AS base
ARG APT_MIRROR=https://deb.debian.org
RUN set -eu; \
    apt_host="${APT_MIRROR#*://}"; apt_host="${apt_host%%/*}"; \
    case "$apt_host" in ''|*[!a-zA-Z0-9.-]*) exit 2;; esac; \
    sed -Ei "s#//deb\.debian\.org#//${apt_host}#g" /etc/apt/sources.list.d/debian.sources; \
    apt-get update; \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends chromium fonts-noto-cjk; \
    rm -rf /var/lib/apt/lists/*
ARG NPM_REGISTRY=https://registry.npmjs.org
WORKDIR /opt/workspacex
RUN corepack enable && npm_config_registry="$NPM_REGISTRY" corepack prepare pnpm@9.15.0 --activate
# Assemble the same source tree for typechecking and production. Overlay it
# after each frozen install so application edits leave both installs cached.
FROM base AS api-source
COPY --chown=node:node packages ./packages
COPY --chown=node:node shared ./shared
COPY --chown=node:node skills/localizations ./skills/localizations
COPY --chown=node:node skills/starter-packs ./skills/starter-packs
COPY --chown=node:node skills/work-customer-success/customer-escalation/scripts ./skills/work-customer-success/customer-escalation/scripts
COPY --chown=node:node skills/work-resolution/response-drafting/references/commitment-lexicon.json ./skills/work-resolution/response-drafting/references/commitment-lexicon.json
COPY --chown=node:node skills/work-research/executive-briefing/references/briefing-lexicon.json ./skills/work-research/executive-briefing/references/briefing-lexicon.json
COPY --chown=node:node skills/work-research/executive-briefing/scripts ./skills/work-research/executive-briefing/scripts
COPY --chown=node:node skills/work-research/risk-assessment/references/risk-scoring.json ./skills/work-research/risk-assessment/references/risk-scoring.json
# Official role workflow references are resolved from these canonical runtime assets.
COPY --chown=node:node requirements/work-stack-v2/workflows ./requirements/work-stack-v2/workflows
COPY --chown=node:node apps/api ./apps/api
COPY --chown=node:node apps/local-asr-gateway ./apps/local-asr-gateway
COPY --chown=node:node apps/skill-sandbox ./apps/skill-sandbox
COPY --chown=node:node apps/deep-agent-service/langgraph.json ./apps/api/config/agent-graphs.json
COPY --chown=node:node deploy/aliyun/images/api.tsconfig.json ./apps/api/tsconfig.release.json

FROM base AS sources
COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY --chown=node:node patches ./patches
COPY --chown=node:node packages/cloud-deploy/package.json ./packages/cloud-deploy/
COPY --chown=node:node packages/contracts/package.json ./packages/contracts/
COPY --chown=node:node packages/coord-protocol/package.json ./packages/coord-protocol/
COPY --chown=node:node packages/dev-mode-accounts/package.json ./packages/dev-mode-accounts/
COPY --chown=node:node packages/fabric-markdown/package.json ./packages/fabric-markdown/
COPY --chown=node:node packages/whiteboard-core/package.json ./packages/whiteboard-core/
COPY --chown=node:node apps/api/package.json ./apps/api/
COPY --chown=node:node apps/local-asr-gateway/package.json ./apps/local-asr-gateway/
COPY --chown=node:node apps/skill-sandbox/package.json ./apps/skill-sandbox/

FROM sources AS build-dependencies
COPY --chown=node:node apps/web/package.json ./apps/web/
RUN --mount=type=cache,id=workspacex-cloud-pnpm,target=/root/.local/share/pnpm/store npm_config_registry="$NPM_REGISTRY" pnpm install --frozen-lockfile --filter @repo/api... --filter web...
# Match the Web release build heap budget for TypeScript's full program.
ENV NODE_OPTIONS=--max-old-space-size=3072

# Share incremental diagnostics with Web on the same builder. Only this
# stage can produce the marker required by the application build.
FROM build-dependencies AS contracts-check
COPY packages/contracts/tsconfig.json packages/contracts/tsconfig.release.json ./packages/contracts/
COPY packages/contracts/src ./packages/contracts/src
RUN --network=none --mount=type=cache,id=workspacex-contracts-tsc-v1,target=/var/cache/workspacex-contracts-tsc,sharing=locked \
    pnpm --filter @repo/contracts exec tsc -p tsconfig.release.json --incremental --tsBuildInfoFile /var/cache/workspacex-contracts-tsc/contracts.tsbuildinfo --diagnostics \
 && printf typechecked > /contracts-typecheck.ok

FROM build-dependencies AS build
COPY --from=api-source --chown=node:node /opt/workspacex/ ./
# TypeScript revalidates changed inputs and their dependents. Only compiler
# state is shared. The success marker must come from this build's check.
RUN --network=none --mount=type=cache,id=workspacex-api-tsc-v1,target=/var/cache/workspacex-api-tsc,sharing=locked \
    pnpm --filter @repo/api exec tsc -p tsconfig.release.json --incremental --tsBuildInfoFile /var/cache/workspacex-api-tsc/api.tsbuildinfo --diagnostics \
 && printf typechecked > /api-typecheck.ok
# The thumbnail renderer imports Web modules transitively. Only its bundle
# depends on the Web source tree, so a page edit never invalidates API tsc.
COPY --chown=node:node apps/web ./apps/web
RUN --network=none node apps/api/scripts/build-board-thumbnail-renderer.mjs
COPY --from=contracts-check /contracts-typecheck.ok /contracts-typecheck.ok

# Only production dependencies enter the distributed runtime layers.
FROM sources AS runtime
ARG ENABLE_AIDT_MODULE=1
ARG ENABLE_PROJECT_MEMBER_CHAT=1
RUN case "$ENABLE_AIDT_MODULE" in 0|1) ;; *) exit 1;; esac \
 && case "$ENABLE_PROJECT_MEMBER_CHAT" in 0|1) ;; *) exit 1;; esac
ENV ENABLE_AIDT_MODULE=${ENABLE_AIDT_MODULE} ENABLE_PROJECT_MEMBER_CHAT=${ENABLE_PROJECT_MEMBER_CHAT}
COPY --chown=node:node apps/api/scripts/prune-optional-canvas-runtime.mjs ./apps/api/scripts/
RUN --mount=type=cache,id=workspacex-cloud-pnpm,target=/root/.local/share/pnpm/store npm_config_registry="$NPM_REGISTRY" pnpm --filter-prod @repo/api... install --prod --frozen-lockfile \
 && node apps/api/scripts/prune-optional-canvas-runtime.mjs /opt/workspacex
COPY --from=api-source --chown=node:node /opt/workspacex/ ./
COPY --from=build /opt/workspacex/apps/api/generated/board-thumbnail-renderer.js /opt/workspacex/apps/api/generated/board-thumbnail-renderer.js
COPY --from=build /api-typecheck.ok /opt/workspacex/.api-typecheck.ok
ENV NODE_ENV=production
ENV SKILL_STARTER_PACK_ROOT=/opt/workspacex/skills/starter-packs
USER node
WORKDIR /opt/workspacex/apps/api
RUN set -eu; for entry in \
  src/main.ts \
  src/infrastructure/db/migrate-cli.ts \
  scripts/prepare-starter-roles.ts \
  scripts/provision-admin.ts \
  scripts/provision-admin-compatibility.ts \
  scripts/data-readiness.ts \
  scripts/cloud-service-readiness.ts \
  scripts/backup-target-readiness.ts \
  scripts/verify-oss-storage.ts \
  scripts/cloud-business-probe.ts; \
  do test -r "$entry"; done; \
  test -r ../../packages/contracts/package.json; \
  test -r ../../skills/localizations/work-stack-v2.json; \
  test -n "$(find migrations -maxdepth 1 -type f -print -quit)"; \
  node --import tsx --input-type=module -e "await import('./src/application/work-eval/loopback-agents.ts'); await import('zod'); const {loadInterviewReportSkill}=await import('./src/infrastructure/skill/interview-report-skill.ts'); const {FileSkillStarterPackSource,resolveSkillStarterPackRoot}=await import('./src/infrastructure/skill/file-skill-starter-pack-source.ts'); await loadInterviewReportSkill(new FileSkillStarterPackSource(resolveSkillStarterPackRoot()))"; \
  node --import tsx scripts/verify-official-role-packs.ts
# Only the release identity varies on a tag-only rebuild. Keep the complete
# runtime verification above this ARG so identical inputs reuse its result.
ARG SOURCE_REVISION
RUN test "${#SOURCE_REVISION}" = 40
LABEL org.opencontainers.image.revision=$SOURCE_REVISION
EXPOSE 3200
CMD ["node", "--import", "tsx", "src/main.ts"]
