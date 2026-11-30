import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type {AddressInfo} from 'node:net';
import {GifWriter} from 'omggif';
import {
  applyLuminanceBoostRgba,
  decodeGifToPngFrames,
  resolveLocalImageDataUri,
  screenHasAnimatedGif,
} from '../src/server/frameRenderer.ts';
import {applyBrightnessScaleRgba} from '../src/server/aoostar/protocol.ts';
import {ConfigPatchSchema} from '../src/server/security.ts';
import {PREMADE_SCREENS} from '../src/presets.ts';

function createTwoFrameTestGif(): Buffer {
  const buf = Buffer.alloc(1024);
  const palette = [0x000000, 0xff0000, 0x00ff00, 0xffffff];
  const writer = new GifWriter(buf, 2, 2, {palette, loop: 0});
  // Frame 0: solid red (index 1), 100ms (10 * 10ms)
  writer.addFrame(0, 0, 2, 2, [1, 1, 1, 1], {delay: 10});
  // Frame 1: solid green (index 2), 100ms (10 * 10ms)
  writer.addFrame(0, 0, 2, 2, [2, 2, 2, 2], {delay: 10});
  return buf.subarray(0, writer.end());
}

function httpRequest(options: {
  port: number;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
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
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

test('animated GIF decoding and time-based frame selection', () => {
  const gifBuf = createTwoFrameTestGif();
  const decoded = decodeGifToPngFrames(gifBuf);
  assert.ok(decoded, 'expected decoded GIF payload');
  assert.equal(decoded.frames.length, 2);
  assert.notEqual(decoded.frames[0], decoded.frames[1]);
  assert.ok(decoded.frames[0].startsWith('data:image/png;base64,'));
  assert.equal(decoded.totalDurationMs, 200);

  const dataUri = `data:image/gif;base64,${gifBuf.toString('base64')}`;
  const frameAt10ms = resolveLocalImageDataUri(dataUri, new Date(10));
  const frameAt120ms = resolveLocalImageDataUri(dataUri, new Date(120));
  assert.equal(frameAt10ms, decoded.frames[0]);
  assert.equal(frameAt120ms, decoded.frames[1]);

  const scrWithGif = {
    ...PREMADE_SCREENS[0],
    widgets: [
      {
        ...PREMADE_SCREENS[0].widgets[0],
        id: 'gif-widget',
        type: 'image_layer' as const,
        imageUrl: dataUri,
      },
    ],
  };
  assert.equal(screenHasAnimatedGif(scrWithGif), true);
  assert.equal(screenHasAnimatedGif(PREMADE_SCREENS[0]), false);
});

test('luminance boost brightens midtones while 1.0x preserves identity', () => {
  const sample = Buffer.from([
    64, 96, 128, 255,
    128, 128, 128, 255,
  ]);
  const unboosted = applyLuminanceBoostRgba(sample, 1.0);
  assert.deepEqual(unboosted, sample);

  const boosted = applyLuminanceBoostRgba(sample, 1.2);
  assert.ok(boosted[0] > sample[0], 'midtone red channel should brighten');
  assert.ok(boosted[1] > sample[1], 'midtone green channel should brighten');
  assert.ok(boosted[2] > sample[2], 'midtone blue channel should brighten');
  assert.equal(boosted[3], 255, 'alpha channel must remain untouched');

  const brightnessIdentity = applyBrightnessScaleRgba(boosted, 100, 2, 1);
  assert.deepEqual(brightnessIdentity, boosted);
});

test('ConfigPatchSchema supports sub-1s pushIntervalSec and luminanceBoost', () => {
  const valid = ConfigPatchSchema.safeParse({
    hardware: {
      pushIntervalSec: 0.25,
      luminanceBoost: 1.2,
    },
  });
  assert.equal(valid.success, true);

  const tooFast = ConfigPatchSchema.safeParse({
    hardware: {
      pushIntervalSec: 0.05,
    },
  });
  assert.equal(tooFast.success, false);
});

test('POST /api/hardware/deploy with replaceAllScreens excludes paused screens cleanly', async () => {
  process.env.AOOSTAR_NO_AUTOSTART = 'true';
  delete process.env.AOOSTAR_API_TOKEN;
  delete process.env.AOOSTAR_ADMIN_USER;
  delete process.env.AOOSTAR_ADMIN_PASSWORD;

  const {createStudioApp} = await import('../server.ts');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aoostar-playlist-'));
  const ctx = createStudioApp({dataDir: tmpDir, bindHost: '127.0.0.1', port: 0});
  const server = http.createServer(ctx.app);

  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const hostHeader = `127.0.0.1:${port}`;
    const originHeader = `http://${hostHeader}`;

    const loginRes = await httpRequest({
      port,
      method: 'POST',
      path: '/api/auth/login',
      headers: {Host: hostHeader, Origin: originHeader, 'Content-Type': 'application/json'},
      body: JSON.stringify({username: 'admin', password: 'admin'}),
    });
    assert.equal(loginRes.status, 200);
    const cookie = (loginRes.headers['set-cookie']?.[0] || '').split(';')[0];

    const screenA = {...PREMADE_SCREENS[0], id: 'scr-a', name: 'Active A', enabled: true};
    const screenB = {...PREMADE_SCREENS[1], id: 'scr-b', name: 'Paused B', enabled: false};

    // Deploy with replaceAllScreens: true where screenB is paused -> fails 403 due to serial gate, OR check saved playlist via /api/config + deploy
    const deployRes = await httpRequest({
      port,
      method: 'POST',
      path: '/api/hardware/deploy',
      headers: {
        Host: hostHeader,
        Origin: originHeader,
        Cookie: cookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        screens: [screenA, screenB],
        activeScreenId: 'scr-a',
        replaceAllScreens: true,
      }),
    });
    // Serial writes are disabled in test env -> 403 after persisting authoritative screens
    assert.equal(deployRes.status, 403);

    // Sync via /api/config and confirm hardwareDeploy.screens contains ONLY active screenA
    const cfgRes = await httpRequest({
      port,
      method: 'POST',
      path: '/api/config',
      headers: {
        Host: hostHeader,
        Origin: originHeader,
        Cookie: cookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({screens: [screenA, screenB]}),
    });
    assert.equal(cfgRes.status, 200);
    const cfgJson = JSON.parse(cfgRes.body) as {hardwareDeploy: {screens: Array<{id: string}>}};
    assert.deepEqual(
      cfgJson.hardwareDeploy.screens.map((s) => s.id),
      ['scr-a']
    );

    // Now pause ALL screens and push -> returns HTTP 400 and clears hardwareDeploy.screens
    const allPausedRes = await httpRequest({
      port,
      method: 'POST',
      path: '/api/hardware/deploy',
      headers: {
        Host: hostHeader,
        Origin: originHeader,
        Cookie: cookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        screens: [{...screenA, enabled: false}, screenB],
        replaceAllScreens: true,
      }),
    });
    assert.equal(allPausedRes.status, 400);
    const allPausedJson = JSON.parse(allPausedRes.body) as {
      hardwareDeploy: {deployed: boolean; daemonState: string; screens: unknown[]};
    };
    assert.equal(allPausedJson.hardwareDeploy.deployed, false);
    assert.equal(allPausedJson.hardwareDeploy.daemonState, 'idle');
    assert.equal(allPausedJson.hardwareDeploy.screens.length, 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});
