<p align="center">
  <img src="./icon.png" alt="Aster Design Studio Logo" width="112" height="112" />
</p>

# Aster Design Studio

Open-source, local-first Dockerized telemetry monitor and **960×376 secondary USB-UART LCD studio** for **Aoostar NAS** hardware (WTR MAX / GEM12+ PRO, USB-UART `VID 0x0416`, `PID 0x90A1`), created and maintained by **JoshC1994**.

*Named **Aster Design Studio** in tribute to [`zehnm/aoostar-rs`](https://github.com/zehnm/aoostar-rs)'s `asterctl` — where **Aster** (Greek for "star") echoes **AOOSTAR**. Note: This project has been **vibecoded** through rapid iterative development and verified with automated test suites.*

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-Support-FFDD00?style=flat-square&logo=buy-me-a-coffee&logoColor=000000)](https://buymeacoffee.com/M50wCmpncp)
![Platform](https://img.shields.io/badge/Docker-Unraid%20%7C%20TrueNAS%20SCALE%20%7C%20HexOS%20%7C%20Linux-2496ED?style=flat-square&logo=docker&logoColor=white)
![Hardware](https://img.shields.io/badge/Aoostar%20LCD-960x376%200416%3A90A1-F59E0B?style=flat-square)

Repository: `https://github.com/JoshC1994/AOOSTAR_SCREEN_CONTROL`  
Container Image: `ghcr.io/joshc1994/aoostar_screen_control:latest`

![Aster Design Studio Hardware Display Showcase](./docs/nas_lcd_showcase.jpg)

---

## Why Aster Design Studio? (Security & Open Source)

Many mini-PC and NAS owners avoid proprietary OEM Windows display utilities because closed-source vendor binaries often bundle opaque background services, elevated privileges, or undocumented network calls. **Aster Design Studio** replaces OEM software with an auditable, 100% local Docker container:

- **Zero Cloud / Zero Phone-Home**: Runs entirely inside your LAN; no external analytics, telemetry, or vendor accounts.
- **Hardened Authentication & Network Guards**: Salted `scrypt` credential storage (`data/credentials.json` mode `0600`), LAN-only guard while using default credentials, login rate limiting, hashed API tokens, host-header & `Origin` CSRF validation, outbound SSRF IP/CIDR filtering, and magic-byte upload validation (user SVG uploads blocked).
- **Non-Root Container Execution**: `docker-entrypoint.sh` handles host volume & USB `/dev/ttyACM*` group permissions cleanly at boot and immediately drops privileges to UID/GID `1000:1000` (`node`) via `gosu`.
- **OS-Agnostic Native Telemetry**: Runs natively across **Unraid**, **TrueNAS SCALE**, **HexOS**, and standard **Linux Docker / Compose** hosts—automatically pulling native OS entities for each platform (Unraid `emhttp`, KVM/libvirt VMs, OpenZFS ARC & pool health, TrueNAS / HexOS REST API v2.0, `hwmon` thermals, GPU metrics, and running Docker containers/apps).

---

## Screenshots

### 1. Screens Studio (Live Display Preview)
Clean distraction-free live **960×376** canvas preview with quick screen switching, **Test Rotate** browser cycling, and **Push to Screen** control.

![Aster Design Studio Live Preview](./docs/studio_preview.png)

### 2. Visual Drag-and-Drop Editor, Themes & Media Library
Click **Edit** to reveal **Blocks**, **20 Curated Themes**, **Media Library** (PNG/JPG/WebP/GIF/MP4/WebM), snap grid, and the live **Inspector**.

![Aster Design Studio Edit Mode](./docs/gui_screens_editor.png)

### 3. Unified Entities & Guided Connection Wizard
Browse all native multi-OS metrics (`server.*`, `unraid.*`, `zfs.*`, `nas.*`, `disk.*`), rename tags/units inline, build multi-entity charts in one click, or connect **TrueNAS SCALE / HexOS**, **Home Assistant**, and **Custom JSON APIs**.

![Aster Design Studio Entities & Connections](./docs/gui_entities_wizard.png)

### 4. Organized Settings & Serial Diagnostics
Cleanly separated sections for **Screens & Rotation**, **Entities & Connections**, **Display & Hardware**, **Security**, and live USB-UART **Diagnostics**.

![Aster Design Studio Settings & Diagnostics](./docs/gui_settings_diagnostics.png)

---

## Key Features

- **Screens Studio & Rich Premade Templates**: Start from scratch, reuse saved screens, or deploy one-click templates including **System & Storage Overview**, **GPU Telemetry**, **Disk & Drive Health**, **Network & Active Users**, **Home Assistant Hub**, **Dockers & VMs**, **Errors & Warnings**, **TrueNAS / HexOS ZFS Pool**, **OEM Bright Light**, and **Minimal Night Clock**.
- **20 Themes & Full Color Customization**: Pick from **OEM Bright Light**, **Dark Obsidian**, **Minimal Light**, **GTA6 Vice**, **Rainforest**, **Tropical Beach**, **Cyberpunk**, **Steampunk**, **Techno Grid**, **Mario Retro**, **Synthwave Outrun**, **Deep Space**, **Alpine Glacier**, **Motorsport Carbon**, **Sakura Zen**, **Midnight Gold**, **Cobalt Blueprint**, and more—or customize any screen background color, dim level, and per-block palette.
- **Docker Containers + Default App Icons + VMs**: Live **Docker Containers** (`docker_list`) automatically match **45+ built-in app icons** (Plex, Jellyfin, Emby, Immich, Home Assistant, Frigate, Pi-hole, AdGuard, Radarr, Sonarr, Traefik, Nextcloud, Vaultwarden, Grafana, etc.) with optional custom icon upload overrides, paired alongside **Virtual Machines** (`vm_list`) from Unraid libvirt/QEMU, `virsh`, or TrueNAS/HexOS.
- **Errors & Warnings Status Block**: Dedicated `alerts_status` block aggregating Unraid parity checks/issues, degraded/faulted ZFS pools, SMART drive failures or high bay temperatures, UPS battery alerts, CPU thermal thresholds, and NAS alerts.
- **Active Users & Update Ready Flags**: Exposes `server.active_users_count` / `nas.active_users` (SMB & SSH/TTY sessions) and `server.updates_available` / `server.update_ready` / `nas.update_ready` (container & app update detection) for cards, badges, and status bars.
- **Sub-1-Second Dynamic Updates & Smooth Animated GIFs**: Configurable push cadence down to **0.2s** (default `0.5s`) with non-blocking async USB-UART writes, header-only ACK flushes, time-gated full syncs, and oversized-GIF pre-downscaling (`omggif`) for fluid multi-frame animation.
- **OEM-Bright Panel Calibration**: Built-in **Panel Luminance Boost** (`1.0x`, `1.2x` OEM Vivid, `1.38x` Daylight Max) lifts shadow/midtone contrast to match OEM Windows brightness alongside bright daylight light-mode themes.
- **Light, Dark & System WebUI Themes**: Switch the WebUI between Dark, Light, and System themes anytime without affecting your LCD canvas colors.
- **Native Node.js Diff-Cached USB-UART Driver**: Implements the `zehnm/aoostar-rs` protocol (`1,500,000` baud, `47B` chunks, `15,360` total chunks, `'A'` ACK, zero wire CRC) asynchronously inside Node.js without spawning external binaries per frame.

---

## Supported Operating Systems & Native Telemetry

| Platform | Native Entities & Sources Collected Automatically |
|---|---|
| **Unraid OS** | `/var/local/emhttp` array/parity state & disk SMART/temps, Mover status, Unraid Management Agent (optional), Docker socket + `/var/lib/docker/unraid-update-status.json`, KVM/QEMU libvirt VMs (`/etc/libvirt/qemu` + `/proc`), `smbstatus`, `hwmon` / `lm-sensors`, GPU (`nvidia-smi` / `intel_gpu_top` / `radeontop` / DRM) |
| **TrueNAS SCALE** | Native `/proc/spl/kstat/zfs/arcstats` (ZFS ARC hit ratio & cache GB), TrueNAS REST API v2.0 (ZFS pools, scrubs, disks/temps, Apps, VMs, UPS, alerts), host `hwmon`, GPU telemetry, Docker socket |
| **HexOS** | Automatic HexOS branding & TrueNAS SCALE API v2.0 backend integration (ZFS pools, storage alerts, Apps, VMs, drives, ARC stats) |
| **Linux / Docker** | `procfs` CPU/RAM/load/network, `df` filesystems & ZFS pools, Docker socket containers, `virsh` / QEMU VMs, `smbstatus` / `who` active users, `/sys/class/hwmon` & RAPL power, GPU sysfs/CLI |

---

## How to Install

### Option 1: Unraid (Community Applications / Docker Template)

1. In Unraid **Docker** -> **Add Container** (or Community Applications via `templates/aoostar-display-studio.xml`):
   - **Repository**: `ghcr.io/joshc1994/aoostar_screen_control:latest`
   - **WebUI Port**: `3000` -> `3000`
   - **Appdata**: `/mnt/user/appdata/aoostar-display-studio` -> `/app/data`
   - **Extra Parameters (included automatically by template)**: `--device=/dev/ttyACM0:/dev/ttyACM0 --group-add=20`
   - **Read-Only Host Mounts**:
     - `/sys/class/hwmon` -> `/sys/class/hwmon` (`ro`)
     - `/var/local/emhttp` -> `/var/local/emhttp` (`ro`, Unraid array stats)
     - `/var/run/docker.sock` -> `/var/run/docker.sock` (`ro`, optional; or use Docker Socket Proxy)
     - Optional for native Unraid VM list & container update flags: `/etc/libvirt/qemu` -> `/host/etc/libvirt/qemu` (`ro`) and `/var/lib/docker/unraid-update-status.json` -> `/host/var/lib/docker/unraid-update-status.json` (`ro`)
2. Start the container—no manual host `chown` or `--user` overrides needed (`docker-entrypoint.sh` repairs `/app/data` ownership and serial group access automatically before dropping to non-root via `gosu`).
3. Optional overrides: set `AOOSTAR_UID` / `AOOSTAR_GID` (defaults `1000` / `1000`, `0` is rejected) if you want custom file ownership.

### Option 2: TrueNAS SCALE & HexOS (Custom App / Docker Compose)

1. Deploy `ghcr.io/joshc1994/aoostar_screen_control:latest` as a **Custom App** (or TrueNAS Docker Compose stack) on port `3000`:
   - **Device Passthrough**: `/dev/ttyACM0` -> `/dev/ttyACM0` (plus supplementary group `20` / `dialout` if needed)
   - **Storage**: Host path (e.g., `/mnt/<pool>/apps/aoostar-display-studio/data`) -> `/app/data` (`rw`)
   - **Read-Only Host Mounts**:
     - `/sys/class/hwmon` -> `/sys/class/hwmon` (`ro`)
     - `/etc/os-release` -> `/host/etc/os-release` (`ro`, enables automatic TrueNAS / HexOS OS labeling)
     - `/var/run/docker.sock` -> `/var/run/docker.sock` (`ro`, optional for running container metrics)
2. In TrueNAS SCALE or HexOS, create an API Key under **Settings -> API Keys**.
3. In **Aster Design Studio**, open **Entities -> + Add Connection -> TrueNAS SCALE / HexOS** (or **Settings -> Entities & Connections**), enter your NAS URL and API Key, click **Test Connection**, and save.
   - Pulls native ZFS pools (`zfs.pool.*`), OpenZFS ARC hit ratio (`zfs.arc_hit_ratio`, `zfs.arc_size_gb`), drive temperatures, Apps/Containers (`nas.apps_running`), VMs (`nas.vms_running`), active scrubs/resilvers, and NAS alerts (`nas.alerts_count`).
   - Add the built-in **TrueNAS / HexOS ZFS Pool** template from **Screens -> + Add Screen -> Templates**.

### Option 3: Generic Linux / Docker Compose

```yaml
services:
  aoostar-display-studio:
    image: ghcr.io/joshc1994/aoostar_screen_control:latest
    container_name: aoostar-display-studio
    restart: unless-stopped
    ports:
      - "3000:3000"
    group_add:
      - "20"
    devices:
      - /dev/ttyACM0:/dev/ttyACM0
    environment:
      - AOOSTAR_BIND=0.0.0.0
      - AOOSTAR_UID=1000
      - AOOSTAR_GID=1000
      - AOOSTAR_ENABLE_SERIAL_WRITES=false # Set true after Dry Run validation
    volumes:
      - ./appdata:/app/data
      - /etc/os-release:/host/etc/os-release:ro
      - /sys/class/hwmon:/sys/class/hwmon:ro
      - /var/run/docker.sock:/var/run/docker.sock:ro
```

> **Note:** Mount `/var/local/emhttp:/var/local/emhttp:ro` only on Unraid hosts, and map `--device=/dev/dri` if using Intel/AMD GPU telemetry.

---

## How to Use

1. **Sign In & Secure Your Account**:
   - Open `http://<SERVER-IP>:3000` and sign in with default credentials **`admin` / `admin`**.
   - Change your password in **Settings -> Security** (or set `AOOSTAR_ADMIN_USER` / `AOOSTAR_ADMIN_PASSWORD` in container environment variables).
   - *Account Recovery*: Delete `credentials.json` inside your appdata folder and restart the container to reset credentials without losing screens, connections, or media.
2. **Validate Hardware Safely (First-Time Check)**:
   - Open **Settings -> Diagnostics** and run **Dry run** to inspect the `960×376` RGB565 packet stream safely without touching `/dev/ttyACM0`.
   - Once your USB device (`0416:90a1`) shows `Read/Write OK`, set `AOOSTAR_ENABLE_SERIAL_WRITES=true` (or unlock serial writes in **Settings -> Display & Hardware**).
3. **Preview & Customize Screens**:
   - On the **Screens** tab, switch between screens, click **Test Rotate** to preview cycling in your browser, or click **+ Add Screen** (**Blank**, **Saved**, or **Templates**).
   - Click **Edit** to reveal **Blocks**, **Themes**, **Media Library**, and the **Inspector**; click **Done Editing** when finished.
4. **Connect Sources & Build Graphs**:
   - Open **Entities**, click **+ Add Connection** to link **TrueNAS SCALE / HexOS**, **Home Assistant**, or any **Custom HTTP / JSON** endpoint using the guided wizard.
   - Rename tags/units inline, select your target screen, and click **Number**, **Graph**, or **Gauge**—or check multiple rows and click **Build Area Graph** / **Build Bar Chart**.
5. **Deploy & Configure Rotation**:
   - Click **Push to Screen** in the top header to start autonomous live updates on the physical LCD.
   - Open **Settings -> Screens & Rotation** to toggle real hardware **Auto-Rotate** on/off and set per-screen dwell times.

---

## Transport Architecture & Compatibility Trade-Offs

- **Single Serial Owner (`Node.js`)**: All live rendering, rotation, sleep blanking (`DISPLAY_OFF`/`DISPLAY_ON`), brightness scaling, and frame diff-caching run directly inside the Node.js async USB-UART driver. `asterctl` is **not** required or bundled by default.
- **No `monitor.json` / `sensor-mapping.cfg` Compatibility**: External `zehnm/aoostar-rs` `monitor.json` panel definitions and `sensor-mapping.cfg` files are **not** consumed by Aster Design Studio, because the app renders live widget layouts server-side via `@resvg/resvg-js` with per-screen `durationSec` dwell timers.
- **Optional `asterctl` Diagnostics**: Mounting an external `asterctl` binary (`/usr/local/bin/asterctl` or `AOOSTAR_ASTERCTL_BIN`) unlocks `--simulate --save` reference comparison and manual `--on` / `--off` checks inside **Settings -> Diagnostics** under the shared serial mutex.

---

## Reverse Proxy, Udev & Docker Socket Proxy

### Reverse Proxy
Aster Design Studio validates `Host` and `Origin` headers to prevent DNS rebinding and CSRF:
1. Proxy traffic to `http://<SERVER-IP>:3000` and forward `Host`, `X-Forwarded-Host`, and `X-Forwarded-Proto`.
2. Set container environment variables:
   - `AOOSTAR_ALLOWED_HOSTS=lcd.yourdomain.com`
   - `AOOSTAR_TRUST_PROXY=true`

### Host Udev Rule (Prevents `ModemManager` Interference)
Create `/etc/udev/rules.d/99-aoostar-lcd.rules` (on Unraid store in `/boot/config/rules.d/` and copy on boot):

```udev
SUBSYSTEM=="tty", ATTRS{idVendor}=="0416", ATTRS{idProduct}=="90a1", SYMLINK+="aoostar_lcd", MODE="0660", GROUP="dialout", ENV{ID_MM_DEVICE_IGNORE}="1"
```

Reload with:

```bash
udevadm control --reload-rules && udevadm trigger --subsystem-match=tty
```

### Optional Docker Socket Proxy
To avoid mounting `/var/run/docker.sock` directly, run `tecnativa/docker-socket-proxy` (`CONTAINERS=1`) and set:

```env
DOCKER_HOST=tcp://dockerproxy:2375
```

---

## Local Development & Verification

```bash
npm install
npm run lint
npm test
npm run build
```

Production server run:

```bash
npm start
```

---

## Acknowledgements & Thanks

- **[zehnm / aoostar-rs (`asterctl`)](https://github.com/zehnm/aoostar-rs)** — Huge shoutout to **zehnm** for reverse-engineering and documenting the Aoostar WTR MAX / GEM12+ PRO USB-UART display protocol (`VID 0x0416`, `PID 0x90A1`, `960×376` RGB565 LE framing). **Aster Design Studio** takes its name from **`asterctl`** (*Aster*: Greek for *star*, echoing *AOOSTAR*).
- **ApexCharts**, **`omggif`**, & **`@resvg/resvg-js`** — Powering live charting, multi-frame GIF playback, and crisp headless frame rendering.
- **Unraid, TrueNAS & Self-Hosted Community** — Real-hardware testing, serial diagnostics feedback, and multi-OS improvements.

---

## Support the Project

If Aster Design Studio helped power your NAS display or replace OEM software, consider supporting ongoing development:

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-Support%20JoshC1994-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=000000)](https://buymeacoffee.com/M50wCmpncp)

`https://buymeacoffee.com/M50wCmpncp`

---

## License

Released under the [MIT License](./LICENSE) by **JoshC1994**.
