# NodePilot v2

> **Nền tảng hợp nhất quản trị hạ tầng, container, build/deploy và giám sát đa máy chủ — được xây dựng lại từ mã nguồn [moghtech/komodo](https://github.com/moghtech/komodo) theo giấy phép `GPL-3.0-or-later`.**

---

## 1. Tổng quan

**NodePilot v2** thay thế hoàn toàn kiến trúc Go/SQLite v1 (lưu trữ an toàn trên nhánh git `legacy-go`) bằng **Komodo Engine** — một hệ thống duy nhất, thống nhất đăng nhập, phân quyền RBAC và database:

- **Core** (`bin/core`): Máy chủ điều phối trung tâm (Rust + Axum + MongoDB/FerretDB/DocumentDB), phục vụ REST API, OpenAPI Docs (`/docs`), WebSocket realtime, RBAC, webhooks và giao diện Web SPA trên cổng `:9120`.
- **Periphery** (`bin/periphery`): Agent cài trên từng máy chủ đích (kết nối hai chiều an toàn với Core bằng khóa lai hậu lượng tử), quản lý Docker/Swarm, Git repos, builds, stacks, logs, terminals và thu thập telemetry.
- **CLI (`km`)** (`bin/cli`): Công cụ dòng lệnh điều khiển toàn bộ API của NodePilot Core.
- **UI** (`ui/`): React 19 + TypeScript 7 + Mantine 9 + TanStack Query/Table + Monaco Editor + Recharts + xterm.js + Vite 8.

---

## 2. Đầy đủ tính năng

- **Unified Monitoring & Telemetry Module (`/monitoring`)**: Module đo đạc bản địa chạy 100% trên API Core + Periphery + MongoDB (không container phụ, không cổng phụ, không iframe):
  - **System Charts**: Biểu đồ CPU Utilization (min / avg / peak), Load Average 1m/5m/15m (kèm vạch ngưỡng logical threads), Memory Composition stacked (Active Used / Buff & Cache / ZFS ARC / Swap), Network Traffic (Ingress RX vs Egress TX), Storage Utilization (%) và Disk Mounts Breakdown.
  - **Containers Telemetry**: Biểu đồ Top 10 Containers theo Memory (MiB) & CPU (%), bảng chi tiết `CPU`, `Memory`, `Net I/O`, `Block I/O`, `PIDs` liên kết thẳng sang trang quản lý từng container.
  - **Processes Telemetry**: Biểu đồ Top 10 Processes theo Memory & CPU kèm bảng tiến trình (tôn trọng phân quyền `Processes` trên từng server).
- **Multi-Server & Stats**: Kết nối không giới hạn máy chủ, theo dõi CPU, RAM, Disk, Network realtime và cảnh báo ngưỡng tài nguyên.
- **Containers & Docker Compose Stacks**: Triển khai, cập nhật, xem logs, inspect, quản lý networks/volumes/images và Compose Stacks (trực tiếp trên UI, từ host path hoặc Git repo kèm webhook auto-redeploy).
- **Docker Swarm**: Quản lý nodes, stacks, services, tasks, configs và secrets từ một dashboard duy nhất.
- **Builds & Repos**: Tự động build Docker image từ Git repo, push lên container registry, tích hợp AWS Spot Builders, clone/pull repo và chạy script tự động.
- **Procedures & Actions**: Chuỗi hóa nhiều bước thực thi (Procedures) và viết script tự động hóa TypeScript/Deno tích hợp `komodo_client` (Actions).
- **Declarative Resource Sync**: Khai báo hạ tầng bằng file TOML trong Git repo và đồng bộ tự động hai chiều vào Core.
- **Web Terminals**: Mở phiên terminal tương tác bền bỉ (persistent) trực tiếp trên trình duyệt cho Server và Container.
- **Alerts, Updates & Schedules**: Trung tâm cảnh báo (Slack, Discord, ntfy, webhook, email), lịch sử kiểm toán toàn bộ thao tác (Updates), và lập lịch tự động (Schedules).
- **Bảo mật & Phân quyền (RBAC)**: Quản lý Users, User Groups, phân quyền theo loại/từng resource, Local Auth, OIDC/OAuth, 2FA (TOTP), Passkeys, API Keys và Ed25519 Signing Keys.
- **OpenAPI & SDKs**: Tài liệu API đầy đủ tại `/docs`, client libraries chính thức cho Rust (`client/core/rs`) và TypeScript (`client/core/ts`).

---

## 3. Khởi chạy nhanh với Docker Compose

### Mặc định (MongoDB — 3 dịch vụ hợp nhất: `mongo`, `core`, `periphery`)
Chỉnh sửa thông tin đăng nhập database, `KOMODO_HOST`, `KOMODO_JWT_SECRET`, `KOMODO_INIT_ADMIN_PASSWORD` trong [compose/core.env](compose/core.env) và [compose/periphery.env](compose/periphery.env) trước khi triển khai production.

```bash
docker compose --env-file compose/core.env --env-file compose/periphery.env up -d --build
```

Sau khi khởi động, truy cập duy nhất tại:
- **NodePilot Web UI & API**: `http://localhost:9120` (vào mục **Monitoring** trên sidebar hoặc **Deep Telemetry** trong trang **Stats**).

> **Ghi chú build Core**: Mặc định các file Compose dùng [bin/core/ui-overlay.Dockerfile](bin/core/ui-overlay.Dockerfile) (build toàn bộ UI NodePilot từ source và overlay lên runtime `ghcr.io/moghtech/komodo-core:2`) để build nhanh (~30 giây) và an toàn trên máy Docker 6–8 GiB RAM. Trên máy build/CI có ≥ 12 GiB RAM, đổi `dockerfile` sang `bin/core/aio.Dockerfile` để biên dịch toàn bộ Rust Core từ mã nguồn.

### Các lựa chọn Database thay thế
- **FerretDB + PostgreSQL**:
  ```bash
  docker compose -f compose/ferretdb.compose.yaml --env-file compose/core.env --env-file compose/periphery.env up -d --build
  ```
- **DocumentDB**:
  ```bash
  docker compose -f compose/documentdb.compose.yaml --env-file compose/core.env --env-file compose/periphery.env up -d --build
  ```
- **Chỉ triển khai Periphery agent trên máy chủ phụ**:
  ```bash
  docker compose -f compose/periphery.compose.yaml --env-file compose/periphery.env up -d --build
  ```

---

## 4. Phát triển cục bộ (Local Development)

```bash
# Rust workspace
cargo build --locked
cargo test --locked
cargo check --locked -p komodo_client --features blocking
cargo fmt --all -- --check

# TypeScript Client (build trước UI)
cd client/core/ts && npm ci && npm test

# Web UI (yêu cầu Node >= 26)
cd ui && npm ci && npm test && npm run build
```

> Toàn bộ biến môi trường `KOMODO_*` / `PERIPHERY_*` và gói client nội bộ (`komodo_client`, `periphery_client`) được giữ nguyên để đảm bảo tương thích tuyệt đối với giao thức, schema, OpenAPI và công cụ gốc.

---

## 5. Phiên bản cũ (NodePilot v1 — Go/SQLite)

Mã nguồn NodePilot v1 (kiến trúc Go + SQLite single binary) được lưu giữ nguyên vẹn trên nhánh git `legacy-go`:

```bash
git checkout legacy-go
```

---

## 6. Giấy phép & Ghi công

Dự án **NodePilot v2** được phát hành theo giấy phép **GNU General Public License v3.0 or later (`GPL-3.0-or-later`)** — xem chi tiết tại file [LICENSE](LICENSE).

Dự án được xây dựng dựa trên mã nguồn mở **[Komodo (`moghtech/komodo`)](https://github.com/moghtech/komodo)**. Xin cảm ơn đội ngũ tác giả **moghtech** và cộng đồng đóng góp.
