# Build from repository root. One image serves any prepared same-origin /api domain.
ARG NODE_IMAGE
FROM ${NODE_IMAGE} AS build-dependencies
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

# Share incremental diagnostics with API on the same builder. Only this
# stage can produce the marker required by the application build.
FROM build-dependencies AS contracts-check
COPY packages/contracts/tsconfig.json packages/contracts/tsconfig.release.json ./packages/contracts/
COPY packages/contracts/src ./packages/contracts/src
RUN --network=none --mount=type=cache,id=workspacex-contracts-tsc-v1,target=/var/cache/workspacex-contracts-tsc,sharing=locked \
    pnpm --filter @repo/contracts exec tsc -p tsconfig.release.json --incremental --tsBuildInfoFile /var/cache/workspacex-contracts-tsc/contracts.tsbuildinfo --diagnostics \
 && printf typechecked > /contracts-typecheck.ok

FROM build-dependencies AS builder
# AIDT imports @repo/contracts/aidt-cover. Keep unrelated workspace edits out of this layer.
COPY packages/contracts/src/aidt-cover.ts ./packages/contracts/src/
COPY apps/aidt-studio ./apps/aidt-studio
RUN --network=none pnpm --filter @workspacex/aidt-studio build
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
 && NEXT_WEBPACK_LOGGING=summary-server,summary-client WORKSPACEX_RELEASE_BUILD=1 NODE_OPTIONS=--max-old-space-size=3072 node apps/web/scripts/with-release-typecheck.mjs pnpm --filter web build \
 && test -f apps/web/.next/standalone/apps/web/server.js \
 && node apps/web/scripts/assert-runtime-image-dependencies.mjs apps/web/.next/standalone
COPY --from=contracts-check /contracts-typecheck.ok /contracts-typecheck.ok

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
