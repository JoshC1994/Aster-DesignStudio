<p align="center">
  <img src="./icon.png" alt="Aster Design Studio Logo" width="112" height="112" />
</p>

# Aster Design Studio

Open-source, local-first Dockerized telemetry monitor and **960×376 secondary USB-UART LCD studio** for **Aoostar NAS** hardware (WTR MAX / GEM12+ PRO, USB-UART `VID 0x0416`, `PID 0x90A1`), created and maintained by **JoshC1994**.

*Named **Aster Design Studio** in tribute to [`zehnm/aoostar-rs`](https://github.com/zehnm/aoostar-rs)'s `asterctl` — where **Aster** (Greek for "star") echoes **AOOSTAR**. Note: This project has been **vibecoded** through rapid iterative development and verified with automated test suites.*

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-Support-FFDD00?style=flat-square&logo=buy-me-a-coffee&logoColor=000000)](https://buymeacoffee.com/M50wCmpncp)
![Platform](https://img.shields.io/badge/Docker-Unraid%20%7C%20TrueNAS%20SCALE%20%7C%20HexOS%20%7C%20Linux-2496ED?style=flat-square&logo=docker&logoColor=white)
![Hardware](https://img.shields.io/badge/Aoostar%20LCD-960x376%200416%3A90A1-F59E0B?style=flat-square)

Repository: `https://github.com/JoshC1994/Aster-DesignStudio`  
Container Image: `ghcr.io/joshc1994/aster-designstudio:latest`

![Aster Design Studio Hardware Display Showcase](./docs/nas_lcd_showcase.jpg)

---

## Why Aster Design Studio? (Security & Open Source)

Many mini-PC and NAS owners avoid proprietary OEM Windows display utilities because closed-source vendor binaries often bundle opaque background services, elevated privileges, or undocumented network calls. **Aster Design Studio** replaces OEM software with an auditable, 100% local Docker container:

- **Zero Cloud / Zero Phone-Home**: Runs entirely inside your LAN; no external analytics, telemetry, or vendor accounts.
- **Hardened Authentication & Network Guards**: Salted `scrypt` credential storage (`data/credentials.json` mode `0600`), LAN-only guard while using default credentials, login rate limiting, hashed API tokens, host-header & `Origin` CSRF validation, outbound SSRF IP/CIDR filtering, and magic-byte upload validation (user SVG uploads blocked).
- **Non-Root Container Execution**: `docker-entrypoint.sh` handles host volume & USB `/dev/ttyACM*` group permissions cleanly at boot and immediately drops privileges to UID/GID `1000:1000` (`node`) via `gosu`.
- **OS-Agnostic Native Telemetry**: Runs natively across **Unraid**, **TrueNAS SCALE**, **HexOS**, and standard **Linux Docker / Compose** hosts—automatically pulling native OS entities for each platform (Unraid `emhttp`, KVM/libvirt VMs, OpenZFS ARC & pool health, TrueNAS / HexOS WebSocket JSON-RPC 2.0 `/api/current`, `hwmon` thermals, GPU metrics, and running Docker containers/apps).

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
| **TrueNAS SCALE** | Native `/proc/spl/kstat/zfs/arcstats` (ZFS ARC hit ratio & cache GB), TrueNAS WebSocket JSON-RPC 2.0 `/api/current` (with legacy REST fallback — ZFS pools, scrubs, disks/temps, Apps, VMs, UPS, alerts), host `hwmon`, GPU telemetry, Docker socket |
| **HexOS** | Automatic HexOS branding & TrueNAS SCALE WebSocket JSON-RPC 2.0 `/api/current` backend integration (ZFS pools, storage alerts, Apps, VMs, drives, ARC stats) |
| **Linux / Docker** | `procfs` CPU/RAM/load/network, `df` filesystems & ZFS pools, Docker socket containers, `virsh` / QEMU VMs, `smbstatus` / `who` active users, `/sys/class/hwmon` & RAPL power, GPU sysfs/CLI |

---

## How to Install

> **Container Image:** `ghcr.io/joshc1994/aster-designstudio:latest`  
> **Repository:** `https://github.com/JoshC1994/Aster-DesignStudio`

### Option 1: Unraid OS (Template XML or Docker UI)

#### Method A — Using the Unraid XML Template (Recommended)
1. Download or copy [`templates/aoostar-display-studio.xml`](https://raw.githubusercontent.com/JoshC1994/Aster-DesignStudio/main/templates/aoostar-display-studio.xml) into `/boot/config/plugins/dockerMan/templates-user/my-aster-designstudio.xml` on your Unraid flash drive (or load it from Community Applications when indexed).
   ```bash
   mkdir -p /boot/config/plugins/dockerMan/templates-user
   curl -fsSL https://raw.githubusercontent.com/JoshC1994/Aster-DesignStudio/main/templates/aoostar-display-studio.xml \
     -o /boot/config/plugins/dockerMan/templates-user/my-aster-designstudio.xml
   ```
2. In the Unraid WebUI, open **Docker -> Add Container**, choose **`aoostar-display-studio`** from **Select a template**, verify paths/ports, and click **Apply**.

#### Method B — Manual Unraid Docker UI Setup
In **Docker -> Add Container**, fill in:
- **Name**: `aster-designstudio`
- **Repository**: `ghcr.io/joshc1994/aster-designstudio:latest`
- **Network Type**: `bridge`
- **Extra Parameters**: `--device=/dev/ttyACM0:/dev/ttyACM0 --group-add=20` *(add `--device=/dev/dri:/dev/dri` for Intel/AMD GPU telemetry)*
- **Port**: Host `3000` -> Container `3000` (`TCP`)
- **Paths**:
  - `/mnt/user/appdata/aster-designstudio` -> `/app/data` (`Read/Write`)
  - `/sys/class/hwmon` -> `/sys/class/hwmon` (`Read Only`)
  - `/var/local/emhttp` -> `/var/local/emhttp` (`Read Only`, Unraid array & parity stats)
  - `/var/run/docker.sock` -> `/var/run/docker.sock` (`Read Only`, optional for live containers; or use a socket proxy)
  - *Optional (for Unraid VMs & Docker update-ready badges)*:
    - `/etc/libvirt/qemu` -> `/host/etc/libvirt/qemu` (`Read Only`)
    - `/var/lib/docker/unraid-update-status.json` -> `/host/var/lib/docker/unraid-update-status.json` (`Read Only`)
- **Variables**:
  - `AOOSTAR_ENABLE_SERIAL_WRITES` = `false` *(change to `true` after testing Dry Run in Diagnostics)*
  - `AOOSTAR_UID` = `1000`, `AOOSTAR_GID` = `1000` *(optional; `docker-entrypoint.sh` automatically repairs `/app/data` permissions and USB serial group access before dropping privileges via `gosu`)*

---

### Option 2: TrueNAS SCALE & HexOS

TrueNAS SCALE (24.10+ / 25+ / 26+) and HexOS both run on TrueNAS's Docker engine and JSON-RPC 2.0 WebSocket API (`/api/current`, with automatic REST fallback for older releases).

#### Method A — TrueNAS SCALE 24.10+ ("Install via YAML" Custom App)
1. In the TrueNAS UI, go to **Apps -> Discover Apps -> Three-dot menu (`⋮`) -> Install via YAML**.
2. Set App Name (e.g. `aster-designstudio`) and paste:

```yaml
services:
  aster-designstudio:
    image: ghcr.io/joshc1994/aster-designstudio:latest
    container_name: aster-designstudio
    restart: unless-stopped
    ports:
      - "3000:3000"
    group_add:
      - "20"
    devices:
      - /dev/ttyACM0:/dev/ttyACM0
      # Optional: pass through iGPU/GPU for live GPU metrics
      # - /dev/dri:/dev/dri
    environment:
      - AOOSTAR_BIND=0.0.0.0
      - AOOSTAR_UID=1000
      - AOOSTAR_GID=1000
      - AOOSTAR_ENABLE_SERIAL_WRITES=false # Set true after Dry Run validation
    volumes:
      - /mnt/<YOUR_POOL>/apps/aster-designstudio/data:/app/data
      - /etc/os-release:/host/etc/os-release:ro
      - /sys/class/hwmon:/sys/class/hwmon:ro
      - /var/run/docker.sock:/var/run/docker.sock:ro
```
*(Replace `<YOUR_POOL>` with your ZFS pool name and create `/mnt/<YOUR_POOL>/apps/aster-designstudio/data` beforehand.)*

#### Method B — Custom App UI Form (TrueNAS SCALE / HexOS)
If configuring via **Discover Apps -> Custom App**:
- **Image Repository**: `ghcr.io/joshc1994/aster-designstudio` | **Tag**: `latest`
- **Port Forwarding**: Container `3000` -> Host `3000` (`TCP`)
- **Storage (Host Path)**:
  - Host `/mnt/<YOUR_POOL>/apps/aster-designstudio/data` -> Container `/app/data`
  - Host `/etc/os-release` -> Container `/host/etc/os-release` (`Read Only`)
  - Host `/sys/class/hwmon` -> Container `/sys/class/hwmon` (`Read Only`)
  - Host `/var/run/docker.sock` -> Container `/var/run/docker.sock` (`Read Only`, optional)
- **Devices**: Host `/dev/ttyACM0` -> Container `/dev/ttyACM0`
- **Environment Variables**: `AOOSTAR_BIND=0.0.0.0`, `AOOSTAR_UID=1000`, `AOOSTAR_GID=1000`, `AOOSTAR_ENABLE_SERIAL_WRITES=false`

#### Connecting TrueNAS SCALE / HexOS Native Telemetry
1. In TrueNAS SCALE or HexOS, open **Settings -> API Keys** and generate a new API key.
2. In **Aster Design Studio**, go to **Entities -> + Add Connection -> TrueNAS SCALE / HexOS** (or **Settings -> Entities & Connections**).
3. Enter your NAS LAN URL (use `http://` unless TLS has a trusted certificate), paste your API Key, click **Test Connection**, and save.
   - Automatically populates ZFS pools (`zfs.pool.*`), OpenZFS ARC hit ratio (`zfs.arc_hit_ratio`, `zfs.arc_size_gb`), drive temperatures, Apps/Containers (`nas.apps_running`), VMs (`nas.vms_running`), scrubs/resilvers, and NAS alerts (`nas.alerts_count`).
   - Add the built-in **TrueNAS / HexOS ZFS Pool** template under **Screens -> + Add Screen -> Templates**.

---

### Option 3: Generic Linux / Docker Compose & CLI

#### Docker Compose
Save as `docker-compose.yml` and run `docker compose up -d`:

```yaml
services:
  aster-designstudio:
    image: ghcr.io/joshc1994/aster-designstudio:latest
    container_name: aster-designstudio
    restart: unless-stopped
    ports:
      - "3000:3000"
    group_add:
      - "20"
    devices:
      - /dev/ttyACM0:/dev/ttyACM0
      # Optional: Intel/AMD GPU telemetry
      # - /dev/dri:/dev/dri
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
      # Optional: KVM/libvirt VM XML discovery
      # - /etc/libvirt/qemu:/host/etc/libvirt/qemu:ro
```

#### Docker CLI (`docker run`)
```bash
docker run -d \
  --name aster-designstudio \
  --restart unless-stopped \
  -p 3000:3000 \
  --group-add 20 \
  --device /dev/ttyACM0:/dev/ttyACM0 \
  -e AOOSTAR_BIND=0.0.0.0 \
  -e AOOSTAR_UID=1000 \
  -e AOOSTAR_GID=1000 \
  -e AOOSTAR_ENABLE_SERIAL_WRITES=false \
  -v $(pwd)/appdata:/app/data \
  -v /etc/os-release:/host/etc/os-release:ro \
  -v /sys/class/hwmon:/sys/class/hwmon:ro \
  -v /var/run/docker.sock:/var/run/docker.sock:ro \
  ghcr.io/joshc1994/aster-designstudio:latest
```

> **Note:** Check `stat -c '%g' /dev/ttyACM0` on your host if your distribution uses a group ID other than `20` (`dialout`), and pass `--group-add <GID>` (or install the udev rule below).

---

### Option 4: Build & Run From Source

```bash
git clone https://github.com/JoshC1994/Aster-DesignStudio.git
cd Aster-DesignStudio

# Build and run locally in Docker
docker build -t aster-designstudio .
docker compose up -d

# Or run natively with Node.js 22+
npm install
npm run build
npm start
```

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
- **Plotly.js (MIT)**, **`omggif`**, & **`@resvg/resvg-js`** — Powering live charting, multi-frame GIF playback, and crisp headless frame rendering.
- **Unraid, TrueNAS & Self-Hosted Community** — Real-hardware testing, serial diagnostics feedback, and multi-OS improvements.

---

## Support the Project

If Aster Design Studio helped power your NAS display or replace OEM software, consider supporting ongoing development:

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-Support%20JoshC1994-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=000000)](https://buymeacoffee.com/M50wCmpncp)

`https://buymeacoffee.com/M50wCmpncp`

---

## License

Released under the [MIT License](./LICENSE) by **JoshC1994**.
