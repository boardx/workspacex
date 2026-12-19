# Build from repository root. One image serves any prepared same-origin /api domain.
ARG NODE_IMAGE
FROM ${NODE_IMAGE} AS builder
ARG NPM_REGISTRY=https://registry.npmjs.org
WORKDIR /opt/workspacex
ENV NEXT_TELEMETRY_DISABLED=1
RUN corepack enable && npm_config_registry="$NPM_REGISTRY" corepack prepare pnpm@9.15.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY patches ./patches
# Keep the install layer independent of source edits. The release tests check
# these manifests against the transitive workspace dependencies of both apps.
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/coord-protocol/package.json ./packages/coord-protocol/
COPY packages/dev-mode-accounts/package.json ./packages/dev-mode-accounts/
COPY packages/fabric-markdown/package.json ./packages/fabric-markdown/
COPY packages/whiteboard-core/package.json ./packages/whiteboard-core/
COPY apps/aidt-studio/package.json ./apps/aidt-studio/
COPY apps/web/package.json ./apps/web/
RUN --mount=type=cache,id=workspacex-cloud-pnpm,target=/root/.local/share/pnpm/store npm_config_registry="$NPM_REGISTRY" pnpm install --frozen-lockfile --filter web... --filter @workspacex/aidt-studio...
# Build the independent embedded app before workspace source edits can
# invalidate it. The release contracts check needs only its own sources.
COPY apps/aidt-studio ./apps/aidt-studio
RUN --network=none pnpm --filter @workspacex/aidt-studio build
COPY packages/contracts ./packages/contracts
RUN --network=none pnpm --filter @repo/contracts exec tsc -p tsconfig.release.json
COPY packages ./packages
COPY shared ./shared
COPY skills/localizations ./skills/localizations
COPY skills/aidt-methods-candidates ./skills/aidt-methods-candidates
COPY skills/aidt-methods/aidt-empathize/starter.json ./skills/aidt-methods/aidt-empathize/starter.json
COPY apps/web ./apps/web
# Next typechecks the checked-in Playwright config and its external imports.
# These fixtures stay in the builder; the runtime copies only standalone output.
COPY tests/fixtures/cn-six-business ./tests/fixtures/cn-six-business
ENV NEXT_PUBLIC_API_URL=/api API_INTERNAL_URL=http://api:3200
ARG NEXT_PUBLIC_ENABLE_AIDT=1
ARG NEXT_PUBLIC_ENABLE_PROJECT_MEMBER_CHAT=1
ENV NEXT_PUBLIC_ENABLE_AIDT=${NEXT_PUBLIC_ENABLE_AIDT} NEXT_PUBLIC_ENABLE_PROJECT_MEMBER_CHAT=${NEXT_PUBLIC_ENABLE_PROJECT_MEMBER_CHAT}
# Persist only Next's incremental compiler state. Never share standalone output
# or public assets between builds, and serialize writers for each flag set.
RUN --network=none --mount=type=cache,id=workspacex-next-${NEXT_PUBLIC_ENABLE_AIDT}-${NEXT_PUBLIC_ENABLE_PROJECT_MEMBER_CHAT},target=/opt/workspacex/apps/web/.next/cache,sharing=locked \
    rm -rf apps/web/public/_aidt \
 && mkdir -p apps/web/public/_aidt \
 && cp -r apps/aidt-studio/dist/. apps/web/public/_aidt/ \
 && test -f apps/web/public/_aidt/index.html \
 && if test -d apps/web/.next/cache/webpack; then echo "Next.js webpack cache present"; else echo "Next.js webpack cache empty"; fi \
 && NEXT_WEBPACK_LOGGING=summary-server,summary-client WORKSPACEX_RELEASE_BUILD=1 NODE_OPTIONS=--max-old-space-size=3072 pnpm --filter web build \
 && test -f apps/web/.next/standalone/apps/web/server.js \
 && node apps/web/scripts/assert-runtime-image-dependencies.mjs apps/web/.next/standalone
# A clean runtime starts from the same pinned base: no builder dependencies/cache layers.
FROM ${NODE_IMAGE} AS runtime
WORKDIR /opt/workspacex
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
ENV NEXT_PUBLIC_API_URL=/api API_INTERNAL_URL=http://api:3200
COPY --from=builder --chown=node:node /opt/workspacex/apps/web/.next/standalone ./
COPY --from=builder --chown=node:node /opt/workspacex/apps/web/public ./apps/web/public
COPY --from=builder --chown=node:node /opt/workspacex/apps/web/.next/static ./apps/web/.next/static
ARG SOURCE_REVISION
RUN test "${#SOURCE_REVISION}" = 40
LABEL org.opencontainers.image.revision=$SOURCE_REVISION
USER node
WORKDIR /opt/workspacex/apps/web
EXPOSE 3000
CMD ["node", "server.js"]
