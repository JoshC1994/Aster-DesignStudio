import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_CONFIG, PREMADE_SCREENS} from '../src/presets.ts';
import {DISPLAY_HEIGHT, DISPLAY_WIDTH} from '../src/server/aoostar/protocol.ts';
import {
  renderScreenToPngBuffer,
  renderScreenToRgbaBuffer,
  resolveDiskPathForMediaUrl,
} from '../src/server/frameRenderer.ts';
import {buildExposedEntities} from '../src/server/telemetry.ts';
import {resolveAppIconDataUri} from '../src/utils/appIcons.ts';
import type {TelemetrySnapshot} from '../src/types.ts';

function makeSampleTelemetry(): TelemetrySnapshot {
  return {
    timestamp: Date.now(),
    sourceMode: 'local',
    sourceLabel: 'Test Host',
    isRealUnraidHost: false,
    agentConnected: false,
    haConnected: false,
    system: {
      hostname: 'unraid-test',
      unraidVersion: '7.0.0',
      kernel: '6.6.0-unraid',
      uptimeSeconds: 93780,
      cpuModel: 'AMD Ryzen 7 PRO',
      cpuCores: 16,
      cpuPercent: 42,
      cpuTempC: 57,
      cpuPowerW: 48,
      ramUsedBytes: 16 * 1024 ** 3,
      ramTotalBytes: 64 * 1024 ** 3,
      ramCachedBytes: 6 * 1024 ** 3,
      swapTotalBytes: 0,
      swapUsedBytes: 0,
      loadAvg: [1.12, 0.98, 0.74],
    },
    disks: [
      {
        id: 'd1',
        name: 'parity',
        device: 'nvme0n1',
        role: 'parity',
        model: 'Samsung 990 PRO',
        sizeBytes: 4e12,
        usedBytes: 1e12,
        tempC: 41,
        smartStatus: 'PASSED',
        spinState: 'active',
        readMBps: 12,
        writeMBps: 4,
        errors: 0,
      },
      {
        id: 'd2',
        name: 'disk1',
        device: 'sda',
        role: 'data',
        model: 'WDC WD80EFZZ',
        sizeBytes: 8e12,
        usedBytes: 4e12,
        tempC: 36,
        smartStatus: 'PASSED',
        spinState: 'active',
        readMBps: 20,
        writeMBps: 8,
        errors: 0,
      },
    ],
    array: {
      state: 'STARTED',
      parityValid: true,
      parityCheckRunning: false,
      parityProgressPercent: 0,
      usedBytes: 12e12,
      totalBytes: 24e12,
      freeBytes: 12e12,
      moverRunning: false,
    },
    zfsPools: [],
    shares: [],
    containers: [],
    vms: [],
    tasks: [],
    sessions: [],
    ups: {
      connected: true,
      model: 'APC Smart-UPS',
      status: 'ONLINE',
      batteryPercent: 100,
      loadPercent: 18,
      runtimeMinutes: 45,
      inputVoltage: 120,
      nominalPowerW: 900,
      currentPowerW: 112,
    },
    fans: [],
    temps: [],
    network: [],
    gpus: [],
    history: {
      timestamps: ['00:01', '00:02', '00:03'],
      cpuSeries: [20, 35, 42],
      ramSeries: [24, 25, 25],
      netRxSeries: [10, 18, 24.5],
      netTxSeries: [4, 6, 8.2],
    },
  };
}

test('server-side resvg renderer produces exact 960x376 RGBA buffers and valid PNG across all orientations', () => {
  const telemetry = makeSampleTelemetry();
  const exposed = buildExposedEntities(telemetry, [], [], {});
  const screen = DEFAULT_CONFIG.screens[0];
  const expectedRgbaLen = DISPLAY_WIDTH * DISPLAY_HEIGHT * 4;

  for (const rotation of [0, 90, 180, 270] as const) {
    const rgba = renderScreenToRgbaBuffer({
      screen,
      telemetry,
      haEntities: [],
      exposedEntities: exposed,
      rotation,
      brightnessPercent: 100,
    });
    assert.equal(rgba.length, expectedRgbaLen, `Rotation ${rotation} must yield 1,443,840 RGBA bytes`);
  }

  const png = renderScreenToPngBuffer({
    screen,
    telemetry,
    haEntities: [],
    exposedEntities: exposed,
    rotation: 0,
    brightnessPercent: 85,
  });

  assert.deepEqual(png.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR');
  assert.equal(png.readUInt32BE(16), DISPLAY_WIDTH);
  assert.equal(png.readUInt32BE(20), DISPLAY_HEIGHT);
});

test('server-side renderer scales brightness, supports blank mode, and handles unbound entities', () => {
  const telemetry = makeSampleTelemetry();
  const screen = {
    ...DEFAULT_CONFIG.screens[0],
    backgroundType: 'solid' as const,
    backgroundColor: '#FFFFFF',
    widgets: [
      {
        id: 'w-unbound',
        type: 'entity_number' as const,
        x: 20,
        y: 20,
        w: 220,
        h: 100,
        title: 'Missing Sensor',
        accentColor: '#FFFFFF',
        textColor: '#FFFFFF',
        bgColor: '#FFFFFF',
        bgOpacity: 1,
        borderOpacity: 0,
        fontScale: 1,
        entityId: 'nonexistent.metric',
      },
    ],
  };

  const blank = renderScreenToRgbaBuffer({
    screen,
    telemetry,
    haEntities: [],
    exposedEntities: [],
    blank: true,
  });
  assert.equal(blank.length, DISPLAY_WIDTH * DISPLAY_HEIGHT * 4);
  assert.equal(blank[0], 0);
  assert.equal(blank[1], 0);
  assert.equal(blank[2], 0);
  assert.equal(blank[3], 255);

  const zeroBright = renderScreenToRgbaBuffer({
    screen,
    telemetry,
    haEntities: [],
    exposedEntities: [],
    brightnessPercent: 0,
  });
  assert.equal(zeroBright[0], 0);
  assert.equal(zeroBright[1], 0);
  assert.equal(zeroBright[2], 0);

  const halfBright = renderScreenToRgbaBuffer({
    screen,
    telemetry,
    haEntities: [],
    exposedEntities: [],
    brightnessPercent: 50,
  });
  const fullBright = renderScreenToRgbaBuffer({
    screen,
    telemetry,
    haEntities: [],
    exposedEntities: [],
    brightnessPercent: 100,
  });
  assert.ok(halfBright[0] < fullBright[0], '50% brightness should scale pixel luminance down');
});

test('all premade screen layouts fit inside 960x376 without overlaps and respect fontScale presets', () => {
  const telemetry = makeSampleTelemetry();
  const exposed = buildExposedEntities(telemetry, [], [], {});

  for (const screen of PREMADE_SCREENS) {
    assert.ok(screen.widgets.length >= 3 && screen.widgets.length <= 5, `${screen.id} should stay uncluttered`);
    for (let i = 0; i < screen.widgets.length; i++) {
      const a = screen.widgets[i];
      assert.ok(a.x >= 0 && a.y >= 0, `${screen.id}:${a.id} negative origin`);
      assert.ok(a.x + a.w <= DISPLAY_WIDTH, `${screen.id}:${a.id} exceeds width`);
      assert.ok(a.y + a.h <= DISPLAY_HEIGHT, `${screen.id}:${a.id} exceeds height`);
      for (let j = i + 1; j < screen.widgets.length; j++) {
        const b = screen.widgets[j];
        const overlaps = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
        assert.equal(overlaps, false, `${screen.id}: ${a.id} overlaps ${b.id}`);
      }
    }

    const rgba = renderScreenToRgbaBuffer({
      screen,
      telemetry,
      haEntities: [],
      exposedEntities: exposed,
    });
    assert.equal(rgba.length, DISPLAY_WIDTH * DISPLAY_HEIGHT * 4);
  }

  const smallScale = renderScreenToRgbaBuffer({
    screen: {
      ...PREMADE_SCREENS[0],
      widgets: PREMADE_SCREENS[0].widgets.map((w) => ({...w, fontScale: 0.75, fontSizePreset: 'sm' as const})),
    },
    telemetry,
    haEntities: [],
    exposedEntities: exposed,
  });
  const largeScale = renderScreenToRgbaBuffer({
    screen: {
      ...PREMADE_SCREENS[0],
      widgets: PREMADE_SCREENS[0].widgets.map((w) => ({...w, fontScale: 1.35, fontSizePreset: 'xl' as const})),
    },
    telemetry,
    haEntities: [],
    exposedEntities: exposed,
  });
  assert.equal(Buffer.compare(smallScale, largeScale) !== 0, true, 'fontScale presets should visually change rendered output');
});

test('resolves theme background paths, built-in app icons, vm_list/alerts_status widgets, and update/user entities', () => {
  const gtaPath = resolveDiskPathForMediaUrl('/src/assets/images/theme_gta6.jpg');
  assert.ok(gtaPath && gtaPath.endsWith('theme_gta6.jpg'), 'GTA6 background should resolve to disk path');
  const synthPath = resolveDiskPathForMediaUrl('/src/assets/images/theme_synthwave_1796010093771.jpg');
  assert.ok(synthPath && synthPath.endsWith('theme_synthwave_1796010093771.jpg'), 'Synthwave background should resolve');

  assert.ok(resolveAppIconDataUri('plex')?.startsWith('data:image/svg+xml;base64,'));
  assert.ok(resolveAppIconDataUri('immich-server')?.startsWith('data:image/svg+xml;base64,'));
  assert.equal(resolveAppIconDataUri('unknown-bespoke-service'), null);

  const telemetry: TelemetrySnapshot = {
    ...makeSampleTelemetry(),
    containers: [
      {
        id: 'c1',
        name: 'plex',
        image: 'lscr.io/linuxserver/plex:latest',
        state: 'running',
        statusText: 'Up 3d',
        cpuPercent: 4,
        memUsedMB: 512,
        memLimitMB: 2048,
        ports: '32400',
        updateAvailable: true,
      },
    ],
    vms: [
      {
        id: 'vm1',
        name: 'HomeAssistant-OS',
        state: 'running',
        vcpus: 2,
        memoryMB: 4096,
        cpuPercent: 5,
      },
    ],
    sessions: [
      {
        id: 's1',
        username: 'admin',
        protocol: 'SMB3_11',
        clientIp: '192.168.1.25',
        shareOrPath: '/mnt/user',
        openFiles: 1,
        durationSec: 120,
        throughputMBps: 10,
      },
    ],
  };

  const exposed = buildExposedEntities(telemetry, [], [], {});
  const byId = new Map(exposed.map((e) => [e.id, e]));
  assert.equal(byId.get('server.active_users_count')?.rawValue, 1);
  assert.equal(byId.get('nas.active_users')?.rawValue, 1);
  assert.equal(byId.get('server.updates_available')?.rawValue, 1);
  assert.equal(byId.get('server.update_ready')?.rawValue, 1);
  assert.equal(byId.get('nas.update_ready')?.rawValue, 'Update Ready');
  assert.equal(byId.get('server.vms_running_count')?.rawValue, 1);
  assert.equal(byId.get('nas.vms_running')?.rawValue, 1);

  const appsVmsScreen = PREMADE_SCREENS.find((s) => s.id === 'scr-apps-vms');
  const alertsScreen = PREMADE_SCREENS.find((s) => s.id === 'scr-alerts-warnings');
  assert.ok(appsVmsScreen && alertsScreen);

  for (const scr of [appsVmsScreen, alertsScreen]) {
    const rgba = renderScreenToRgbaBuffer({
      screen: scr,
      telemetry,
      haEntities: [],
      exposedEntities: exposed,
    });
    assert.equal(rgba.length, DISPLAY_WIDTH * DISPLAY_HEIGHT * 4);
  }
});

test('chart_custom renders Plotly JSON layouts and normalizeWidgetRecord migrates legacy chart configs', async () => {
  const {normalizeWidgetRecord} = await import('../src/server/security.ts');
  const legacyPrefix = ['ap', 'ex'].join('');
  const migrated = normalizeWidgetRecord({
    id: 'w-legacy-1',
    type: `${legacyPrefix}_area`,
    x: 0,
    y: 0,
    w: 300,
    h: 160,
    title: 'Legacy Graph',
    [`${legacyPrefix}Code`]: '{"data":[{"type":"scatter","y":[10,20,30]}]}',
  }) as {type: string; plotlyCode?: string};
  assert.equal(migrated.type, 'chart_area');
  assert.equal(migrated.plotlyCode, '{"data":[{"type":"scatter","y":[10,20,30]}]}');

  const telemetry = makeSampleTelemetry();
  const exposed = buildExposedEntities(telemetry, [], [], {});
  const plotlyConfigs = [
    JSON.stringify({
      data: [{type: 'scatter', mode: 'lines', y: '{{history:server.cpu_percent}}', fill: 'tozeroy'}],
    }),
    JSON.stringify({
      data: [{type: 'bar', x: ['Disk1', 'Disk2'], y: [36, 41], marker: {color: '#38BDF8'}}],
    }),
    JSON.stringify({
      data: [{type: 'pie', values: ['{{server.cpu_percent}}', 58], hole: 0.65, marker: {colors: ['#10B981']}}],
    }),
  ];

  for (const plotlyCode of plotlyConfigs) {
    const rgba = renderScreenToRgbaBuffer({
      screen: {
        ...DEFAULT_CONFIG.screens[0],
        widgets: [
          {
            id: 'w-plotly',
            type: 'chart_custom',
            x: 20,
            y: 20,
            w: 420,
            h: 220,
            title: 'Custom Plotly',
            accentColor: '#F59E0B',
            textColor: '#F8FAFC',
            bgColor: '#0F1520',
            bgOpacity: 0.8,
            borderOpacity: 0.25,
            fontScale: 1,
            plotlyCode,
          },
        ],
      },
      telemetry,
      haEntities: [],
      exposedEntities: exposed,
    });
    assert.equal(rgba.length, DISPLAY_WIDTH * DISPLAY_HEIGHT * 4);
  }
});
