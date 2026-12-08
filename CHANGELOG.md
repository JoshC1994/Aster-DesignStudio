# Changelog

## Unreleased (2026-12-08)

### TrueNAS SCALE / HexOS JSON-RPC 2.0 WebSocket API Migration
- Migrated TrueNAS SCALE & HexOS telemetry polling (`src/server/telemetry.ts`) and connection testing (`/api/integrations/test-truenas` in `server.ts`) to use the **JSON-RPC 2.0 WebSocket API** at `ws(s)://<host>/api/current` as primary transport (`auth.login_with_api_key`, `system.info`, `pool.query`, `disk.query`, `disk.temperatures`, `alert.list`, `app.query` / `chart.release.query`, `vm.query`, `service.query`), eliminating deprecated REST `/api/v2.0` deprecation alerts per the TrueNAS SCALE 26 API documentation (`https://www.truenas.com/docs/scale/26/api/`).
- Kept `/api/v2.0/*` strictly as an automatic transport-level fallback for older TrueNAS builds when `/api/current` WebSocket upgrade is unavailable (never falling back when API key authentication is rejected), while preserving SSRF URL/IP validation before dialing WebSockets.
- Updated `normalizeTrueNasBaseUrl` and added `toTrueNasWebSocketUrl` to normalize `ws://`, `wss://`, `/api/current`, `/websocket`, `/api/v2.0`, and `/ui` input URLs cleanly.
- Updated UI connection copy (`ConnectionsView.tsx`, `AddConnectionWizardModal.tsx`, `InfoView.tsx`), `README.md`, and integration tests (`tests/multi-os-integration.test.ts`) with an RFC 6455 mock WebSocket JSON-RPC 2.0 server verifying zero REST calls during WebSocket polling.

### Charting Engine & Licensing Migration (Plotly.js MIT)
- Removed the previous charting dependency and all references across code, presets, UI copy, server rendering, tests, and documentation following its licensing change (`https://apexcharts.com/license/`).
- Switched live charting (`src/components/PlotlyChartBox.tsx`, `src/components/LcdWidgetRenderer.tsx`, `src/presets.ts`, `src/components/ScreenStudioView.tsx`, `src/components/ExposedEntitiesView.tsx`) to MIT-licensed **Plotly.js** (`plotly.js-basic-dist-min`, `https://plotly.com/javascript/`).
- Renamed widget types to engine-agnostic `chart_area`, `chart_radial`, `chart_bar`, `chart_hbar`, and `chart_custom` (using `plotlyCode` Plotly `{data, layout}` JSON format) with automatic config normalization (`normalizeWidgetRecord` / `normalizeScreenWidgets`) so existing saved `studio-config.json` layouts upgrade seamlessly on load and save.

## 1.0.5

### Unraid Docker Permissions & Packaging
- Added `docker-entrypoint.sh` using `gosu` so containers start briefly as root to automatically repair mismatched ownership on mounted `/app/data` and `/app/data/uploads` directories (defaulting to UID/GID `1000:1000`, overridable via `AOOSTAR_UID` / `AOOSTAR_GID`) without rewriting already-compliant files, then drop privileges to non-root `1000:1000` before launching Node.
- Updated `Dockerfile` to install `gosu` and configure `/usr/local/bin/docker-entrypoint.sh` as `ENTRYPOINT` while keeping `CMD ["node", "dist-server/server.mjs"]` running non-root.
- Updated `templates/aoostar-display-studio.xml` and exported Unraid XML/Compose definitions to include `--device=/dev/ttyACM0:/dev/ttyACM0 --group-add=20` in `<ExtraParams>` (granting Unraid `dialout` group GID 20 access cleanly without duplicate `<Config Type="Device">` mappings).
- Fixed Linux/Docker sysfs USB VID/PID resolution in `readUsbAttrsForTty` (`src/server/aoostar/serial.ts`) so `fs.realpathSync` resolves `/sys/class/tty/<tty>/device` and `/sys/dev/char/<major>:<minor>` symlinks before walking parent directories, with `uevent` `PRODUCT=` and `/sys/bus/usb/devices` fallbacks instead of lexically collapsing `device/..` before kernel lookup.
- Updated `docker-entrypoint.sh` to automatically detect the actual GID of mapped `/dev/ttyACM*`, `/dev/ttyUSB*`, and `/dev/aoostar_lcd` devices (such as Unraid/Slackware `dialout` GID `16` or `uucp` GID `14` instead of Debian `20`), add the non-root runtime user to that supplementary group, and adjust container-local device node group/mode if still not R/W, preventing `stty: /dev/ttyACM0: Permission denied`.

### Authentication & Security UX
- Replaced first-run `.auth-token` login modal with username/password authentication (`admin / admin` default on first run, stored as salted `scrypt` hashes in `data/credentials.json` mode `0600`, or overridden via `AOOSTAR_ADMIN_USER` / `AOOSTAR_ADMIN_PASSWORD`).
- Added non-blocking default-password reminders: login screen hint (`Default login: admin / admin` only while active), dismissible-per-session banner, one-time post-login modal (`Change now` / `Remind me later`), and startup/login warning logs.
- Added **Settings > Security** panel for updating username/password, resetting to default (`admin / admin`), generating/rotating/revoking optional hashed script API tokens, and **Sign Out Everywhere** (`sessionSecret` rotation).
- Enforced per-IP sliding-window rate limiting + lockout on failed login and API token attempts, `HttpOnly; SameSite=Strict` session cookies, and LAN-only guard while `usingDefaultPassword` is active (`AOOSTAR_ALLOW_DEFAULT_PASSWORD_PUBLIC=true` opt-in).

## 1.0.4

### Transport Architecture & Packaging
- Made Node async diff-cached USB-UART serial transport the sole live LCD driver; removed `monitor.json`, `values.txt`, `sensor-mapping.cfg`, `startOrRestartAsterctlDaemon`, and one-shot `asterctl --image` fallback paths.
- Restricted `asterctl` to optional startup `--version` probe caching, `--simulate --save` comparison, and mutex-guarded `--on`/`--off` diagnostics with RX buffer drain and post-run diff cache invalidation.
- Removed client-side Canvas upload on **Push to Screen** so preview (`/api/hardware/preview.png`), manual deploy, and background daemon pushes use the exact same server-side `@resvg/resvg-js` rasterizer.
- Added diff-cache invalidation when effective brightness or rotation changes.
- Removed the Rust `asterctl-builder` stage from `Dockerfile` for a smaller Node-only Unraid Docker image, and added clock-seconds diff, event-loop lag (`< 50 ms`), and `asterctl`-absent daemon tests.

## 1.0.3

### Security
- Added API token authentication (`data/.auth-token` mode `0600` / `AOOSTAR_API_TOKEN`), timing-safe token validation, signed session cookie exchange (`POST /api/auth/session`), and JS-memory Bearer client (`src/utils/apiClient.ts`) with WebUI sign-in modal.
- Added Host-header DNS rebinding guard (`AOOSTAR_ALLOWED_HOSTS`) and Origin/Referer CSRF enforcement.
- Masked integration tokens in `GET /api/config` and `GET /api/telemetry`, using atomic `0600` writes with `.bak` recovery.
- Blocked SVG uploads, enforced magic-byte validation on raster/video uploads, added per-file/total/concurrency/TTL quotas, and sandboxed `/uploads/*` CSP headers.
- Enforced Zod schema validation across API routes and SSRF protection with zero upstream body reflection on integration tests.
- Hardened Docker container to multi-stage build with pinned `zehnm/aoostar-rs` SHA and non-root `USER node`.

### Hardware & Rendering
- Replaced synchronous serial writes and fake software rendering with non-blocking async diff-cached `0416:90a1` serial transport (`LinuxAsyncSerialTransport`) and unified `@resvg/resvg-js` 960×376 server-side renderer (`GET /api/hardware/preview.png`).
- Added `bootDisplayOff`, `powerOffOnEmergencyStop`, `POST /api/display/{on,off}`, `POST /api/hardware/force-refresh`, `POST /api/hardware/serial-writes`, and `90° / 270°` orientation support.
- Added autonomous daemon startup auto-resume, exponential backoff, edge-triggered sleep/array-stopped blanking, and graceful `SIGINT`/`SIGTERM` shutdown.
- Removed fake telemetry sine-wave/mock fallbacks and fixed `App.tsx` config initialization on unauthenticated responses.

### Packaging
- Removed legacy native `.plg` Unraid plugin packaging in favor of Docker-only deployment (`ghcr.io/joshc1994/aoostar_screen_control:latest`).
