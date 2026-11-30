import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type {AddressInfo} from 'node:net';
import {
  normalizeHomeAssistantBaseUrl,
  invalidateIntegrationsCache,
} from '../src/server/telemetry.ts';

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

test('normalizeHomeAssistantBaseUrl strips /api, /api/states, and /lovelace paths cleanly', () => {
  assert.equal(normalizeHomeAssistantBaseUrl('http://192.168.1.10:8123/'), 'http://192.168.1.10:8123');
  assert.equal(normalizeHomeAssistantBaseUrl('http://192.168.1.10:8123/api'), 'http://192.168.1.10:8123');
  assert.equal(normalizeHomeAssistantBaseUrl('http://192.168.1.10:8123/api/'), 'http://192.168.1.10:8123');
  assert.equal(
    normalizeHomeAssistantBaseUrl('http://192.168.1.10:8123/api/states'),
    'http://192.168.1.10:8123'
  );
  assert.equal(
    normalizeHomeAssistantBaseUrl('http://192.168.1.10:8123/lovelace/0'),
    'http://192.168.1.10:8123'
  );
  assert.equal(
    normalizeHomeAssistantBaseUrl('https://ha.example.com/subpath/api/'),
    'https://ha.example.com/subpath'
  );
});

test('Home Assistant integration supports >2.5 MiB /api/states payloads, immediate refresh, and surfaced errors', async () => {
  const prevNoAutostart = process.env.AOOSTAR_NO_AUTOSTART;
  const prevApiToken = process.env.AOOSTAR_API_TOKEN;
  const prevAllowlist = process.env.AOOSTAR_SSRF_ALLOWLIST;
  const prevDisableHmr = process.env.DISABLE_HMR;

  process.env.AOOSTAR_NO_AUTOSTART = 'true';
  process.env.AOOSTAR_API_TOKEN = 'test-ha-studio-token';
  process.env.AOOSTAR_SSRF_ALLOWLIST = '127.0.0.1';
  process.env.DISABLE_HMR = 'true';

  invalidateIntegrationsCache();
  const {createStudioApp} = await import('../server.ts');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aoostar-ha-'));
  const ctx = createStudioApp({dataDir: tmpDir, bindHost: '127.0.0.1', port: 0});
  const server = http.createServer(ctx.app);

  // Build >2.7 MiB HA /api/states payload (previously exceeded old 2 MiB hard cap!)
  const heavyBlob = 'x'.repeat(2400);
  const mockStates = Array.from({length: 1100}, (_, idx) => ({
    entity_id: idx === 0 ? 'sensor.living_room_temp' : `sensor.ha_metric_${idx}`,
    state: idx === 0 ? '22.4' : String(idx),
    attributes: {
      friendly_name: idx === 0 ? 'Living Room Temp' : `Metric ${idx}`,
      unit_of_measurement: idx === 0 ? '°C' : 'W',
      device_class: 'temperature',
      huge_nested_blob: heavyBlob,
    },
    last_changed: '2026-11-29T00:00:00Z',
  }));
  const mockStatesJson = JSON.stringify(mockStates);
  assert.ok(Buffer.byteLength(mockStatesJson, 'utf8') > 2.5 * 1024 * 1024);

  const mockHaServer = http.createServer((req, res) => {
    const auth = req.headers.authorization;
    if (auth !== 'Bearer valid-ha-llat') {
      res.writeHead(401, {'Content-Type': 'text/plain'});
      res.end('401: Unauthorized');
      return;
    }
    if (req.url === '/api/') {
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({message: 'API running.'}));
      return;
    }
    if (req.url === '/api/states') {
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(mockStatesJson);
      return;
    }
    res.writeHead(404, {'Content-Type': 'text/plain'});
    res.end('404: Not Found');
  });

  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    await new Promise<void>((resolve) => mockHaServer.listen(0, '127.0.0.1', resolve));

    const port = (server.address() as AddressInfo).port;
    const haPort = (mockHaServer.address() as AddressInfo).port;
    const headers = {
      Host: `127.0.0.1:${port}`,
      Authorization: 'Bearer test-ha-studio-token',
      'Content-Type': 'application/json',
    };

    // 1. Test Connection with trailing /api/ normalized & entity count reported
    const testOkRes = await httpRequest({
      port,
      method: 'POST',
      path: '/api/integrations/test-ha',
      headers,
      body: JSON.stringify({
        haUrl: `http://127.0.0.1:${haPort}/api/`,
        haToken: 'valid-ha-llat',
      }),
    });
    assert.equal(testOkRes.status, 200);
    const testOkBody = JSON.parse(testOkRes.body) as {
      ok: boolean;
      entityCount?: number;
      message?: string;
    };
    assert.equal(testOkBody.ok, true);
    assert.equal(testOkBody.entityCount, 1100);
    assert.match(String(testOkBody.message), /1100 entities detected/);

    // 2. Save HA config & immediately fetch /api/telemetry?refresh=1
    const saveRes = await httpRequest({
      port,
      method: 'POST',
      path: '/api/config',
      headers,
      body: JSON.stringify({
        integrations: {
          haEnabled: true,
          haUrl: `http://127.0.0.1:${haPort}/lovelace/0`,
          haToken: 'valid-ha-llat',
        },
      }),
    });
    assert.equal(saveRes.status, 200);

    const telemRes = await httpRequest({
      port,
      method: 'GET',
      path: '/api/telemetry?refresh=1',
      headers: {
        Host: `127.0.0.1:${port}`,
        Authorization: 'Bearer test-ha-studio-token',
      },
    });
    assert.equal(telemRes.status, 200);
    const telemBody = JSON.parse(telemRes.body) as {
      haConnected: boolean;
      haError: string | null;
      haEntities: Array<{entity_id: string; attributes: Record<string, unknown>}>;
      exposedEntities: Array<{id: string; source: string; tag: string; rawValue: string | number; unit: string}>;
    };
    assert.equal(telemBody.haConnected, true);
    assert.equal(telemBody.haError, null);
    assert.equal(telemBody.haEntities.length, 1100);
    // Heavy attribute blob trimmed cleanly
    assert.equal('huge_nested_blob' in telemBody.haEntities[0].attributes, false);

    const livingRoom = telemBody.exposedEntities.find((e) => e.id === 'ha.sensor.living_room_temp');
    assert.ok(livingRoom);
    assert.equal(livingRoom.source, 'home_assistant');
    assert.equal(livingRoom.tag, 'Living Room Temp');
    assert.equal(livingRoom.rawValue, '22.4');
    assert.equal(livingRoom.unit, '°C');

    // 3. Invalid token surfaces clear 401 haError without false connected state
    const badSaveRes = await httpRequest({
      port,
      method: 'POST',
      path: '/api/config',
      headers,
      body: JSON.stringify({
        integrations: {
          haEnabled: true,
          haUrl: `http://127.0.0.1:${haPort}`,
          haToken: 'wrong-token',
        },
      }),
    });
    assert.equal(badSaveRes.status, 200);

    const badTelemRes = await httpRequest({
      port,
      method: 'GET',
      path: '/api/telemetry?refresh=1',
      headers: {
        Host: `127.0.0.1:${port}`,
        Authorization: 'Bearer test-ha-studio-token',
      },
    });
    assert.equal(badTelemRes.status, 200);
    const badTelemBody = JSON.parse(badTelemRes.body) as {
      haConnected: boolean;
      haError: string | null;
      haEntities: unknown[];
    };
    assert.equal(badTelemBody.haConnected, false);
    assert.equal(badTelemBody.haEntities.length, 0);
    assert.match(String(badTelemBody.haError), /401/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => mockHaServer.close(() => resolve()));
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
