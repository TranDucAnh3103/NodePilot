# AGENTS.md — NodePilot v2 (Komodo Engine)

## Architecture Overview
NodePilot v2 is a direct fork and surgical rebrand of [`moghtech/komodo`](https://github.com/moghtech/komodo) (`GPL-3.0-or-later`).
The legacy Go/SQLite implementation is preserved on the `legacy-go` git branch.

### Workspace Layout
- `bin/core` (`komodo_core`, binary `core`): Central Axum API, RBAC, webhooks, WebSockets, OpenAPI (`/docs`), MongoDB/FerretDB/DocumentDB persistence.
- `bin/periphery` (`komodo_periphery`, binary `periphery`): Target-host agent managing Docker/Swarm, Compose stacks, Git repos, builds, terminals, and host/container/process stats.
- `bin/cli` (`komodo_cli`, binary `km`): Command-line interface for Core API.
- `client/core/rs`, `client/core/ts`, `client/periphery`: Shared Rust & TypeScript SDK clients (`ui` links `file:../client/core/ts`).
- `lib/*`: Shared internal crates (`database`, `transport`, `encoding`, `command`, `git`, `interpolate`, `formatting`, `environment`).
- `ui/`: React 19 + TypeScript 7 + Mantine 9 + TanStack Query/Table + Monaco Editor + Recharts + xterm.js + Vite 8 SPA.
  - Native unified telemetry module: `ui/src/lib/telemetry.ts`, `ui/src/lib/telemetry.test.mjs`, `ui/src/pages/monitoring.tsx` (linked from `ui/src/app/sidebar.tsx`, `ui/src/router.tsx`, `ui/src/pages/stats.tsx`, `ui/src/lib/icons.ts`).
- `compose/`: Environment files (`core.env`, `periphery.env`) and compose variants (`mongo`, `ferretdb`, `documentdb`, `periphery`). Root `docker-compose.yml` runs the unified 3-service stack (`mongo`, `core`, `periphery`).
- `config/`: Default TOML configs (`core.config.toml`, `periphery.config.toml`).

## Key Invariants — DO NOT BREAK
1. **License compliance**: MUST keep `GPL-3.0-or-later` verbatim in `LICENSE`, `Cargo.toml`, `ui/package.json`, `ui/package-lock.json`, `client/core/ts/package.json`, and all Dockerfiles (`ui/package.test.mjs` enforces this).
2. **Release date**: Do NOT remove `releaseDate` in `ui/package.json` — the Vite production build requires it via `mogh_supporter/vite`.
3. **Protocol & env var compatibility**: Keep `KOMODO_*` / `PERIPHERY_*` environment variables, crate/package names (`komodo_core`, `komodo_periphery`, `komodo_cli`, `komodo_client`), and API routes unchanged.
4. **Upstream test assertions**:
   - Keep `publicKeyHints("komodo.key")` in `ui/src/components/signing-keys/new.tsx`.
   - Keep `"Komodo does not offer token review issuers."` in Core and its matching test (`ui/src/pages/trusted-issuer.test.mjs`).
   - Keep `ui/src/lib/signing-key.ts` env var snippets matching `ui/src/lib/signing-key.test.mjs`.
5. **Rebrand surface**: Only user-facing branding (titles, logos in `ui/public/nodepilot-*`, manifest, login, topbar, tooltips, API docs title, startup log, Compose/Dockerfile metadata, docs) should carry the NodePilot identity.
6. **Line endings**: Keep `.gitattributes` (`*.sh text eol=lf`) so Linux container scripts never receive CRLF on Windows checkouts.

## Build, Test & Verify Commands
- **Rust**:
  - `cargo build --locked`
  - `cargo test --locked`
  - `cargo check --locked -p komodo_client --features blocking`
  - `cargo fmt --all -- --check`
- **TypeScript Client** (build before UI):
  - `cd client/core/ts && npm ci && npm test`
- **Web UI** (requires Node >= 26):
  - `cd ui && npm ci && npm test && npm run build`
  - Telemetry utility unit tests: `node --test ui/src/lib/telemetry.test.mjs`
- **Docker Compose validation**:
  - `docker compose -f docker-compose.yml --env-file compose/core.env --env-file compose/periphery.env config -q`
  - `docker compose -f compose/mongo.compose.yaml --env-file compose/core.env --env-file compose/periphery.env config -q`
  - `docker compose -f compose/ferretdb.compose.yaml --env-file compose/core.env --env-file compose/periphery.env config -q`
  - `docker compose -f compose/documentdb.compose.yaml --env-file compose/core.env --env-file compose/periphery.env config -q`
  - `docker compose -f compose/periphery.compose.yaml --env-file compose/periphery.env config -q`
- **Note on Core Docker builds**: `bin/core/ui-overlay.Dockerfile` is the default for 6-8 GiB Docker VMs; use `bin/core/aio.Dockerfile` for full Rust from-source builds (>= 12 GiB RAM).
