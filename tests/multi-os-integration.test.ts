import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type {AddressInfo} from 'node:net';
import {PREMADE_SCREENS} from '../src/presets.ts';
import {DISPLAY_HEIGHT, DISPLAY_WIDTH} from '../src/server/aoostar/protocol.ts';
import {renderScreenToPngBuffer} from '../src/server/frameRenderer.ts';
import {
  buildExposedEntities,
  invalidateIntegrationsCache,
  normalizeTrueNasBaseUrl,
} from '../src/server/telemetry.ts';
import type {TelemetrySnapshot} from '../src/types.ts';

function httpRequest(options: {
  port: number;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
}): Promise<{status: number; headers: http.IncomingHttpHeaders; body: string}> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: options.port,
        method: options.method,
        path: options.path,
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

function makeBaseSnapshot(overrides: Partial<TelemetrySnapshot> = {}): TelemetrySnapshot {
  return {
    timestamp: Date.now(),
    sourceMode: 'local',
    sourceLabel: 'Host',
    hostPlatform: 'linux',
    storageType: 'linux_volumes',
    isRealUnraidHost: false,
    agentConnected: false,
    haConnected: false,
    truenasConnected: false,
    alertsCount: 0,
    system: {
      hostname: 'nas-node',
      unraidVersion: 'Linux 6.8',
      osName: 'Debian GNU/Linux 12',
      kernel: '6.8.0',
      uptimeSeconds: 50000,
      cpuModel: 'AMD Ryzen 7 PRO',
      cpuCores: 16,
      cpuPercent: 28,
      cpuTempC: 48,
      cpuPowerW: 36,
      ramUsedBytes: 24 * 1024 ** 3,
      ramTotalBytes: 64 * 1024 ** 3,
      ramCachedBytes: 8 * 1024 ** 3,
      swapTotalBytes: 0,
      swapUsedBytes: 0,
      loadAvg: [0.85, 0.72, 0.65],
    },
    disks: [],
    array: {
      state: 'ONLINE',
      parityValid: true,
      parityCheckRunning: false,
      parityProgressPercent: 0,
      usedBytes: 6e12,
      totalBytes: 16e12,
      freeBytes: 10e12,
      moverRunning: false,
    },
    zfsPools: [],
    shares: [],
    containers: [],
    vms: [],
    tasks: [],
    sessions: [],
    ups: {
      connected: false,
      model: 'UPS',
      status: 'ONLINE',
      batteryPercent: 100,
      loadPercent: 0,
      runtimeMinutes: 0,
      inputVoltage: 0,
      nominalPowerW: 0,
      currentPowerW: 0,
    },
    fans: [],
    temps: [],
    network: [{name: 'eth0', linkSpeedMbps: 2500, ipAddress: '10.0.0.10', rxMbps: 42.5, txMbps: 18.2, rxTotalGB: 10, txTotalGB: 5}],
    gpus: [],
    history: {
      timestamps: ['10:00:00', '10:00:05'],
      cpuSeries: [22, 28],
      ramSeries: [36, 38],
      netRxSeries: [30, 42.5],
      netTxSeries: [12, 18.2],
    },
    ...overrides,
  };
}

test('normalizeTrueNasBaseUrl strips /api/v2.0 and /ui paths cleanly', () => {
  assert.equal(normalizeTrueNasBaseUrl('http://192.168.1.50/'), 'http://192.168.1.50');
  assert.equal(normalizeTrueNasBaseUrl('https://192.168.1.50/api/v2.0/'), 'https://192.168.1.50');
  assert.equal(normalizeTrueNasBaseUrl('http://192.168.1.50/api/v2.0/system/info'), 'http://192.168.1.50');
  assert.equal(normalizeTrueNasBaseUrl('http://192.168.1.50/ui/dashboard'), 'http://192.168.1.50');
});

test('TrueNAS SCALE & HexOS REST API v2.0 integration, secret masking, SSRF guard, and native entities', async () => {
  const prevNoAutostart = process.env.AOOSTAR_NO_AUTOSTART;
  const prevApiToken = process.env.AOOSTAR_API_TOKEN;
  const prevAllowlist = process.env.AOOSTAR_SSRF_ALLOWLIST;
  const prevDisableHmr = process.env.DISABLE_HMR;

  process.env.AOOSTAR_NO_AUTOSTART = 'true';
  process.env.AOOSTAR_API_TOKEN = 'test-multi-os-token';
  process.env.AOOSTAR_SSRF_ALLOWLIST = '127.0.0.1';
  process.env.DISABLE_HMR = 'true';

  invalidateIntegrationsCache();
  const {createStudioApp} = await import('../server.ts');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aoostar-multios-'));
  const ctx = createStudioApp({dataDir: tmpDir, bindHost: '127.0.0.1', port: 0});
  const server = http.createServer(ctx.app);

  let mode: 'truenas' | 'hexos' = 'truenas';

  const mockNasServer = http.createServer((req, res) => {
    const auth = req.headers.authorization;
    if (auth !== 'Bearer valid-nas-key') {
      res.writeHead(401, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({message: 'Unauthorized'}));
      return;
    }

    const urlPath = (req.url || '').split('?')[0];
    if (urlPath === '/api/v2.0/system/info') {
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(
        JSON.stringify(
          mode === 'hexos'
            ? {
                hostname: 'hex-box',
                version: 'HexOS 1.0 (TrueNAS-SCALE-24.04.2)',
                system_product: 'HexOS NAS',
              }
            : {
                hostname: 'truenas-tank',
                version: 'TrueNAS-SCALE-24.10.1',
                system_product: 'Aoostar WTR MAX',
              }
        )
      );
      return;
    }

    if (urlPath === '/api/v2.0/pool') {
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(
        JSON.stringify([
          {
            id: 1,
            name: 'tank',
            status: 'ONLINE',
            size: 16 * 1024 ** 4,
            allocated: 6 * 1024 ** 4,
            free: 10 * 1024 ** 4,
            scan:
              mode === 'truenas'
                ? {function: 'SCRUB', state: 'SCANNING', percentage: 44.6}
                : {function: 'SCRUB', state: 'FINISHED', percentage: 100},
          },
          {
            id: 2,
            name: 'fast-nvme',
            status: mode === 'hexos' ? 'DEGRADED' : 'ONLINE',
            size: 2 * 1024 ** 4,
            allocated: 1 * 1024 ** 4,
            free: 1 * 1024 ** 4,
          },
        ])
      );
      return;
    }

    if (urlPath === '/api/v2.0/disk') {
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(
        JSON.stringify([
          {name: 'sda', pool: 'tank', model: 'Seagate Exos X18', size: 8 * 1024 ** 4, type: 'HDD'},
          {name: 'nvme0n1', pool: 'fast-nvme', model: 'WD Black SN850X', size: 2 * 1024 ** 4, type: 'SSD'},
        ])
      );
      return;
    }

    if (urlPath === '/api/v2.0/disk/temperatures' && req.method === 'POST') {
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({sda: 37, nvme0n1: 44}));
      return;
    }

    if (urlPath === '/api/v2.0/alert/list') {
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(
        JSON.stringify([
          {id: 'a1', dismissed: false, level: 'WARNING'},
          {id: 'a2', dismissed: true, level: 'INFO'},
        ])
      );
      return;
    }

    if (urlPath === '/api/v2.0/app') {
      if (mode === 'hexos') {
        // Test pre-24.10 /chart/release fallback
        res.writeHead(404, {'Content-Type': 'application/json'});
        res.end(JSON.stringify({message: 'Not found'}));
        return;
      }
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(
        JSON.stringify([
          {id: 'plex', name: 'plex', state: 'RUNNING', human_version: '1.41.0', upgrade_available: false},
          {id: 'immich', name: 'immich', state: 'STOPPED', human_version: '1.118.0', upgrade_available: true},
        ])
      );
      return;
    }

    if (urlPath === '/api/v2.0/chart/release') {
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(
        JSON.stringify([
          {id: 'plex-chart', name: 'plex', status: 'ACTIVE', human_version: '1.40.0', update_available: false},
        ])
      );
      return;
    }

    if (urlPath === '/api/v2.0/vm') {
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(
        JSON.stringify([
          {id: 1, name: 'home-assistant-vm', vcpus: 2, memory: 4096, status: {state: 'RUNNING'}},
        ])
      );
      return;
    }

    if (urlPath === '/api/v2.0/service') {
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify([{service: 'ups', state: 'RUNNING'}]));
      return;
    }

    res.writeHead(404, {'Content-Type': 'application/json'});
    res.end(JSON.stringify({message: 'Not found'}));
  });

  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    await new Promise<void>((resolve) => mockNasServer.listen(0, '127.0.0.1', resolve));

    const port = (server.address() as AddressInfo).port;
    const nasPort = (mockNasServer.address() as AddressInfo).port;
    const headers = {
      Host: `127.0.0.1:${port}`,
      Authorization: 'Bearer test-multi-os-token',
      'Content-Type': 'application/json',
    };

    // 1. Test TrueNAS connection endpoint
    const testOkRes = await httpRequest({
      port,
      method: 'POST',
      path: '/api/integrations/test-truenas',
      headers,
      body: JSON.stringify({
        truenasUrl: `http://127.0.0.1:${nasPort}/api/v2.0/`,
        truenasApiKey: 'valid-nas-key',
        nasPlatform: 'auto',
      }),
    });
    assert.equal(testOkRes.status, 200);
    const testOkBody = JSON.parse(testOkRes.body) as {
      ok: boolean;
      platform: string;
      poolCount: number;
      diskCount: number;
      appCount: number;
      message: string;
    };
    assert.equal(testOkBody.ok, true);
    assert.equal(testOkBody.platform, 'truenas');
    assert.equal(testOkBody.poolCount, 2);
    assert.equal(testOkBody.diskCount, 2);
    assert.equal(testOkBody.appCount, 2);
    assert.match(testOkBody.message, /TrueNAS SCALE/);

    // 2. SSRF protection rejects metadata endpoint on /api/integrations/test-truenas
    const ssrfRes = await httpRequest({
      port,
      method: 'POST',
      path: '/api/integrations/test-truenas',
      headers,
      body: JSON.stringify({
        truenasUrl: 'http://169.254.169.254/latest/meta-data',
        truenasApiKey: 'valid-nas-key',
      }),
    });
    assert.equal(ssrfRes.status, 403);

    // 3. Save TrueNAS config & confirm secret masking on GET /api/config
    const saveRes = await httpRequest({
      port,
      method: 'POST',
      path: '/api/config',
      headers,
      body: JSON.stringify({
        integrations: {
          nasPlatform: 'auto',
          truenasEnabled: true,
          truenasUrl: `http://127.0.0.1:${nasPort}/ui/dashboard`,
          truenasApiKey: 'valid-nas-key',
        },
      }),
    });
    assert.equal(saveRes.status, 200);
    const savedCfg = JSON.parse(saveRes.body) as {
      integrations: {truenasApiKey: string; truenasApiKeySet?: boolean; truenasEnabled: boolean};
    };
    assert.equal(savedCfg.integrations.truenasEnabled, true);
    assert.equal(savedCfg.integrations.truenasApiKey, '');
    assert.equal(savedCfg.integrations.truenasApiKeySet, true);
    assert.equal(ctx.getConfig().integrations.truenasApiKey, 'valid-nas-key');

    // 4. Poll /api/telemetry?refresh=1 and check TrueNAS native ZFS/NAS entities
    const tnTelemRes = await httpRequest({
      port,
      method: 'GET',
      path: '/api/telemetry?refresh=1',
      headers: {
        Host: `127.0.0.1:${port}`,
        Authorization: 'Bearer test-multi-os-token',
      },
    });
    assert.equal(tnTelemRes.status, 200);
    const tnBody = JSON.parse(tnTelemRes.body) as {
      hostPlatform: string;
      storageType: string;
      truenasConnected: boolean;
      truenasError: string | null;
      snapshot: TelemetrySnapshot;
      exposedEntities: Array<{
        id: string;
        originLabel?: string;
        rawValue: string | number;
        unit: string;
      }>;
    };
    assert.equal(tnBody.truenasConnected, true);
    assert.equal(tnBody.truenasError, null);
    assert.equal(tnBody.hostPlatform, 'truenas');
    assert.equal(tnBody.storageType, 'zfs_pools');
    assert.equal(tnBody.snapshot.array.state, 'SCRUBBING');
    assert.equal(tnBody.snapshot.zfsPools.length, 2);
    assert.equal(tnBody.snapshot.alertsCount, 1);

    const byId = new Map(tnBody.exposedEntities.map((e) => [e.id, e]));
    assert.equal(byId.get('zfs.pool_count')?.rawValue, 2);
    assert.equal(byId.get('zfs.healthy_pools')?.rawValue, 2);
    assert.equal(byId.get('zfs.pool.tank.used_pct')?.rawValue, 38);
    assert.equal(byId.get('zfs.pool.tank.health')?.rawValue, 'ONLINE');
    assert.equal(byId.get('zfs.pool.fast_nvme.used_pct')?.rawValue, 50);
    assert.equal(byId.get('nas.alerts_count')?.rawValue, 1);
    assert.equal(byId.get('nas.apps_running')?.rawValue, 1);
    assert.equal(byId.get('nas.vms_running')?.rawValue, 1);
    assert.equal(byId.get('disk.sda.temp_c')?.rawValue, 37);
    assert.equal(byId.get('disk.nvme0n1.temp_c')?.rawValue, 44);
    assert.equal(byId.get('unraid.array_state'), undefined);

    // 5. Switch mock NAS to HexOS mode + /chart/release fallback + DEGRADED pool
    mode = 'hexos';
    const hexTelemRes = await httpRequest({
      port,
      method: 'GET',
      path: '/api/telemetry?refresh=1',
      headers: {
        Host: `127.0.0.1:${port}`,
        Authorization: 'Bearer test-multi-os-token',
      },
    });
    assert.equal(hexTelemRes.status, 200);
    const hexBody = JSON.parse(hexTelemRes.body) as {
      hostPlatform: string;
      storageType: string;
      truenasConnected: boolean;
      snapshot: TelemetrySnapshot;
      exposedEntities: Array<{id: string; originLabel?: string; rawValue: string | number}>;
    };
    assert.equal(hexBody.truenasConnected, true);
    assert.equal(hexBody.hostPlatform, 'hexos');
    assert.equal(hexBody.storageType, 'zfs_pools');
    assert.equal(hexBody.snapshot.array.state, 'DEGRADED');
    const hexMap = new Map(hexBody.exposedEntities.map((e) => [e.id, e]));
    assert.equal(hexMap.get('zfs.pool.fast_nvme.health')?.rawValue, 'DEGRADED');
    assert.equal(hexMap.get('zfs.pool.fast_nvme.health')?.originLabel, 'HexOS / ZFS');
    assert.equal(hexMap.get('nas.apps_running')?.rawValue, 1);

    // 6. Invalid TrueNAS API key surfaces clear HTTP 401 error
    const badKeySave = await httpRequest({
      port,
      method: 'POST',
      path: '/api/config',
      headers,
      body: JSON.stringify({
        integrations: {
          truenasEnabled: true,
          truenasUrl: `http://127.0.0.1:${nasPort}`,
          truenasApiKey: 'bad-key',
        },
      }),
    });
    assert.equal(badKeySave.status, 200);

    const badKeyTelem = await httpRequest({
      port,
      method: 'GET',
      path: '/api/telemetry?refresh=1',
      headers: {
        Host: `127.0.0.1:${port}`,
        Authorization: 'Bearer test-multi-os-token',
      },
    });
    assert.equal(badKeyTelem.status, 200);
    const badKeyBody = JSON.parse(badKeyTelem.body) as {truenasConnected: boolean; truenasError: string | null};
    assert.equal(badKeyBody.truenasConnected, false);
    assert.match(String(badKeyBody.truenasError), /401/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => mockNasServer.close(() => resolve()));
    await ctx.shutdown();
    fs.rmSync(tmpDir, {recursive: true, force: true});

    if (prevNoAutostart === undefined) delete process.env.AOOSTAR_NO_AUTOSTART;
    else process.env.AOOSTAR_NO_AUTOSTART = prevNoAutostart;
    if (prevApiToken === undefined) delete process.env.AOOSTAR_API_TOKEN;
    else process.env.AOOSTAR_API_TOKEN = prevApiToken;
    if (prevAllowlist === undefined) delete process.env.AOOSTAR_SSRF_ALLOWLIST;
    else process.env.AOOSTAR_SSRF_ALLOWLIST = prevAllowlist;
    if (prevDisableHmr === undefined) delete process.env.DISABLE_HMR;
    else process.env.DISABLE_HMR = prevDisableHmr;
  }
});

test('buildExposedEntities generates native per-OS entities and OS-adaptive LCD screens render cleanly', () => {
  // 1. Unraid snapshot emits unraid.* native entities
  const unraidSnapshot = makeBaseSnapshot({
    hostPlatform: 'unraid',
    storageType: 'unraid_array',
    isRealUnraidHost: true,
    system: {
      hostname: 'unraid-main',
      unraidVersion: '7.0.1',
      osName: 'Unraid 7.0.1',
      kernel: '6.6.68-Unraid',
      uptimeSeconds: 120000,
      cpuModel: 'AMD Ryzen 9 7950X',
      cpuCores: 32,
      cpuPercent: 34,
      cpuTempC: 54,
      cpuPowerW: 65,
      ramUsedBytes: 32 * 1024 ** 3,
      ramTotalBytes: 64 * 1024 ** 3,
      ramCachedBytes: 12 * 1024 ** 3,
      swapTotalBytes: 0,
      swapUsedBytes: 0,
      loadAvg: [1.4, 1.1, 0.9],
    },
    array: {
      state: 'STARTED',
      parityValid: true,
      parityCheckRunning: true,
      parityProgressPercent: 62.5,
      usedBytes: 14e12,
      totalBytes: 24e12,
      freeBytes: 10e12,
      moverRunning: true,
    },
  });
  const unraidEntities = buildExposedEntities(unraidSnapshot, [], [], {});
  const unraidMap = new Map(unraidEntities.map((e) => [e.id, e]));
  assert.equal(unraidMap.get('unraid.array_state')?.rawValue, 'STARTED');
  assert.equal(unraidMap.get('unraid.array_state')?.originLabel, 'Unraid Native');
  assert.equal(unraidMap.get('unraid.parity_valid')?.rawValue, 1);
  assert.equal(unraidMap.get('unraid.parity_progress_pct')?.rawValue, 62.5);
  assert.equal(unraidMap.get('unraid.mover_running')?.rawValue, 1);
  assert.equal(unraidMap.get('server.os_name')?.originLabel, 'Unraid Host');

  // 2. Generic Linux host emits server.* and nas.* without Unraid-specific entities
  const linuxSnapshot = makeBaseSnapshot({
    hostPlatform: 'linux',
    storageType: 'linux_volumes',
    disks: [
      {
        id: 'nvme0n1p2',
        name: '/data',
        device: '/dev/nvme0n1p2',
        role: 'data',
        model: 'ext4',
        sizeBytes: 4 * 1024 ** 4,
        usedBytes: 1 * 1024 ** 4,
        tempC: 0,
        smartStatus: 'PASSED',
        spinState: 'active',
        readMBps: 0,
        writeMBps: 0,
        errors: 0,
      },
    ],
  });
  const linuxEntities = buildExposedEntities(linuxSnapshot, [], [], {});
  const linuxMap = new Map(linuxEntities.map((e) => [e.id, e]));
  assert.equal(linuxMap.get('unraid.array_state'), undefined);
  assert.equal(linuxMap.get('nas.os_name')?.rawValue, 'Debian GNU/Linux 12');
  assert.equal(linuxMap.get('disk.nvme0n1p2.size_tb')?.rawValue, 4);

  // 3. TrueNAS / HexOS ZFS preset screen renders to valid 960x376 PNG
  const zfsSnapshot = makeBaseSnapshot({
    hostPlatform: 'truenas',
    storageType: 'zfs_pools',
    truenasConnected: true,
    zfsPools: [
      {
        name: 'tank',
        health: 'ONLINE',
        sizeBytes: 16 * 1024 ** 4,
        usedBytes: 6 * 1024 ** 4,
        arcHitRatio: 96.4,
        dedupRatio: 1.0,
      },
    ],
  });
  const zfsEntities = buildExposedEntities(zfsSnapshot, [], [], {});
  const zfsScreen = PREMADE_SCREENS.find((s) => s.id === 'scr-truenas-zfs');
  assert.ok(zfsScreen, 'scr-truenas-zfs preset should exist');
  const png = renderScreenToPngBuffer({
    screen: zfsScreen,
    telemetry: zfsSnapshot,
    haEntities: [],
    exposedEntities: zfsEntities,
    rotation: 0,
    brightnessPercent: 100,
  });
  assert.deepEqual(png.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  assert.equal(png.readUInt32BE(16), DISPLAY_WIDTH);
  assert.equal(png.readUInt32BE(20), DISPLAY_HEIGHT);
});
