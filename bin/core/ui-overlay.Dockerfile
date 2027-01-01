## Fast local Core image: compiles NodePilot UI (with Beszel Monitoring) from source
## and overlays it onto the release-optimized Komodo Core v2 runtime image.
## For full Rust from-source compilation (requires >= 12 GiB RAM), use bin/core/aio.Dockerfile.

FROM node:26-alpine AS ui-builder
WORKDIR /builder
COPY ./ui ./ui
COPY ./client/core/ts ./client/core/ts
RUN cd client/core/ts && npm ci && npm run build
RUN cd ui && npm ci && npm run build

FROM ghcr.io/moghtech/komodo-core:2
COPY ./config/core.config.toml /config/.default.config.toml
RUN rm -rf /app/ui
COPY --from=ui-builder /builder/ui/dist /app/ui

LABEL komodo.skip="true"
LABEL org.opencontainers.image.source="https://github.com/TranDucAnh3103/NodePilot"
LABEL org.opencontainers.image.description="NodePilot Core (Komodo Engine + NodePilot UI)"
LABEL org.opencontainers.image.licenses="GPL-3.0-or-later"
