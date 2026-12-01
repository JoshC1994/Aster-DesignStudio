import crypto from 'node:crypto';
import express, {type Express} from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {DEFAULT_CONFIG} from './src/presets.ts';
import type {StudioConfig} from './src/types.ts';
import {detectAsterctlBinary} from './src/server/aoostar/asterctl.ts';
import {
  buildDiagnosticsSnapshot,
  clearEmergencyStop,
  dryRunScreenFrame,
  getLastFrameBuffer,
  getLastFrameMeta,
  isEmergencyStopped,
  isSerialWritesActive,
  isSerialWritesEnvLocked,
  pushHardwareFrame,
  resetFrameDiffCache,
  runSafeHardwareTest,
  scanUsbSerialDevices,
  setConfigSerialWritesEnabled,
  testAsterctlIntegration,
} from './src/server/hardware.ts';
import {
  armSessionPush,
  emergencyStopDaemon,
  forceFullRefreshNow,
  getDaemonStatus,
  gracefulShutdownHardware,
  isSessionPushArmed,
  resetDaemonBackoff,
  resetDaemonRotation,
  runHardwareDaemonTick,
  startHardwareDaemon,
  turnDisplayOffManual,
  turnDisplayOnManual,
} from './src/server/hardwareDaemon.ts';
import {renderScreenToPngBuffer, renderScreenToRgbaBuffer} from './src/server/frameRenderer.ts';
import {
  AuthRateLimiter,
  ChangeCredentialsSchema,
  clearSessionCookie,
  createCredentialStore,
  type CredentialStore,
  isDefaultPasswordPublicBlocked,
  LoginRequestSchema,
  PUBLIC_DEFAULT_PW_ERROR,
  ResetDefaultSchema,
  resolveClientIp,
  sendSessionCookie,
} from './src/server/auth.ts';
import {
  AuthSessionSchema,
  ConfigPatchSchema,
  createHostAndAuthMiddleware,
  createSecurityHeadersMiddleware,
  DEFAULT_UPSTREAM_MAX_BYTES,
  DeployRequestSchema,
  extractBearerToken,
  extractIndexHtmlInlineScriptHashes,
  getDirectorySizeBytes,
  maskConfigForClient,
  MAX_PENDING_UPLOADS,
  MAX_UPLOAD_FILE_BYTES,
  MAX_UPLOADS_TOTAL_BYTES,
  mergeIncomingConfig,
  PENDING_UPLOAD_TTL_MS,
  PushFrameRequestSchema,
  readJsonWithBackupFallback,
  resolveRasterOrVideoType,
  SafeTestRequestSchema,
  safeOutboundFetch,
  SerialWritesToggleSchema,
  signSessionCookieValue,
  TaskTriggerSchema,
  TestAgentSchema,
  TestCustomSchema,
  TestHaSchema,
  TestTrueNasSchema,
  UploadDataUrlSchema,
  UploadInitSchema,
  validateMediaMagicBytes,
  verifySessionCookieValue,
  writeFileAtomic0600,
} from './src/server/security.ts';
import {
  buildExposedEntities,
  fetchHomeAssistantEntities,
  fetchTrueNasData,
  getByJsonPath,
  getCachedOrRefreshIntegrations,
  invalidateIntegrationsCache,
  normalizeHomeAssistantBaseUrl,
  normalizeTrueNasBaseUrl,
  refreshIntegrationsCache,
  resolveTelemetry,
  startIntegrationPoller,
  stopIntegrationPoller,
  triggerTaskState,
} from './src/server/telemetry.ts';
import {generateDockerCompose, generateUnraidCommunityAppsXml} from './src/server/unraidDeploy.ts';

function readAppVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as {
      version?: string;
    };
    if (pkg.version) return pkg.version;
  } catch {
    // fallback
  }
  return '1.0.5';
}

export const APP_VERSION = readAppVersion();

function normalizeLoadedConfig(parsed: Partial<StudioConfig> | null): StudioConfig {
  if (!parsed) return structuredClone(DEFAULT_CONFIG);
  return {
    ...DEFAULT_CONFIG,
    ...parsed,
    hardware: {...DEFAULT_CONFIG.hardware, ...(parsed.hardware || {})},
    integrations: {
      ...DEFAULT_CONFIG.integrations,
      ...(parsed.integrations || {}),
      customConnections: Array.isArray(parsed.integrations?.customConnections)
        ? parsed.integrations.customConnections
        : [],
    },
    entityOverrides: parsed.entityOverrides || {},
    dockerIcons: parsed.dockerIcons || {},
    screens: Array.isArray(parsed.screens) && parsed.screens.length > 0 ? parsed.screens : DEFAULT_CONFIG.screens,
    savedScreens: Array.isArray(parsed.savedScreens) ? parsed.savedScreens : DEFAULT_CONFIG.savedScreens,
    hardwareDeploy: {
      ...DEFAULT_CONFIG.hardwareDeploy,
      ...(parsed.hardwareDeploy || {}),
      screens:
        Array.isArray(parsed.hardwareDeploy?.screens) && parsed.hardwareDeploy.screens.length > 0
          ? parsed.hardwareDeploy.screens
          : DEFAULT_CONFIG.screens,
    },
    customImages: Array.isArray(parsed.customImages) ? parsed.customImages : [],
  };
}

export interface StudioAppContext {
  app: Express;
  dataDir: string;
  bindHost: string;
  port: number;
  getCredentialStore: () => CredentialStore;
  getConfig: () => StudioConfig;
  startBackgroundDaemons: () => void;
  shutdown: () => Promise<void>;
}

export function createStudioApp(options?: {
  dataDir?: string;
  bindHost?: string;
  port?: number;
}): StudioAppContext {
  const port = options?.port ?? Number(process.env.PORT || 3000);
  const bindHost = options?.bindHost ?? (process.env.AOOSTAR_BIND || '127.0.0.1');
  const dataDir = options?.dataDir ? path.resolve(options.dataDir) : path.resolve(process.cwd(), 'data');
  const uploadsDir = path.join(dataDir, 'uploads');
  const configPath = path.join(dataDir, 'studio-config.json');

  fs.mkdirSync(dataDir, {recursive: true, mode: 0o700});
  fs.mkdirSync(uploadsDir, {recursive: true, mode: 0o755});

  // Remove any leftover orphan .part files from prior crashed upload sessions
  try {
    for (const file of fs.readdirSync(uploadsDir)) {
      if (file.endsWith('.part')) {
        fs.unlinkSync(path.join(uploadsDir, file));
      }
    }
  } catch {
    // ignore startup cleanup issues
  }

  const credentialStore = createCredentialStore(dataDir);
  const authRateLimiter = new AuthRateLimiter();

  const loaded = readJsonWithBackupFallback<Partial<StudioConfig>>(configPath);
  let currentConfig: StudioConfig = normalizeLoadedConfig(loaded.data);
  if (loaded.recoveredFromBackup) {
    writeFileAtomic0600(configPath, JSON.stringify(currentConfig, null, 2), false);
  }

  setConfigSerialWritesEnabled(Boolean(currentConfig.hardware.serialWritesEnabled));

  function saveConfig(config: StudioConfig) {
    writeFileAtomic0600(configPath, JSON.stringify(config, null, 2), true);
  }

  const app = express();
  app.disable('x-powered-by');
  if (process.env.AOOSTAR_TRUST_PROXY === 'true' || process.env.DISABLE_HMR === 'true') {
    app.set('trust proxy', 1);
  }

  const prodHtml = path.resolve(process.cwd(), 'dist', 'index.html');
  const devHtml = path.resolve(process.cwd(), 'index.html');
  const htmlPath = process.env.NODE_ENV === 'production' && fs.existsSync(prodHtml) ? prodHtml : devHtml;
  const inlineScriptHashes = extractIndexHtmlInlineScriptHashes(htmlPath);

  app.use(createSecurityHeadersMiddleware(inlineScriptHashes));
  app.use(
    createHostAndAuthMiddleware({
      getSessionSecret: () => credentialStore.getSessionSecret(),
      verifyApiToken: (tok) => credentialStore.verifyApiToken(tok),
      rateLimiter: authRateLimiter,
      getClientIp: resolveClientIp,
      bindHost,
    })
  );

  // Explicit 16mb JSON body limit only on frame/dataUrl routes; 2mb default elsewhere
  const largeJsonRoutes = new Set([
    '/api/uploads',
    '/api/hardware/deploy',
    '/api/hardware/push-frame',
    '/api/hardware/dry-run',
    '/api/hardware/safe-test',
  ]);
  const defaultJson = express.json({limit: '2mb'});
  const largeJson = express.json({limit: '16mb'});
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/uploads/chunk/')) {
      next();
      return;
    }
    if (largeJsonRoutes.has(req.path)) {
      largeJson(req, res, next);
      return;
    }
    defaultJson(req, res, next);
  });

  app.use(
    '/uploads',
    express.static(uploadsDir, {
      dotfiles: 'deny',
      index: false,
    })
  );

  app.get('/api/auth/status', (req, res) => {
    const bearer = extractBearerToken(req);
    const hasBearer = bearer !== null && credentialStore.verifyApiToken(bearer);
    const hasCookie = verifySessionCookieValue(credentialStore.getSessionSecret(), req.headers.cookie);
    const authenticated = hasBearer || hasCookie;
    const tokenMeta = credentialStore.getApiTokenMeta();

    res.json({
      authenticated,
      username: authenticated ? credentialStore.getEffectiveUsername() : null,
      usingDefaultPassword: credentialStore.isUsingDefaultPassword(),
      envOverrideActive: credentialStore.isEnvOverrideActive(),
      defaultPasswordPublicBlocked: isDefaultPasswordPublicBlocked(req, credentialStore),
      ...(authenticated
        ? {
            apiTokenConfigured: tokenMeta.configured,
            apiTokenPrefix: tokenMeta.prefix,
            apiTokenCreatedAt: tokenMeta.createdAt,
            envApiTokenConfigured: Boolean((process.env.AOOSTAR_API_TOKEN || '').trim()),
          }
        : {}),
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const parsed = LoginRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Username and password are required.'});
      return;
    }

    const clientIp = resolveClientIp(req);
    const rate = authRateLimiter.check(clientIp);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        error: `Too many failed login attempts. Try again in ${rate.retryAfterSec}s.`,
        retryAfterSec: rate.retryAfterSec,
      });
      return;
    }

    if (isDefaultPasswordPublicBlocked(req, credentialStore)) {
      res.status(403).json({
        error: PUBLIC_DEFAULT_PW_ERROR,
        publicBlocked: true,
      });
      return;
    }

    const valid = credentialStore.verifyLogin(parsed.data.username, parsed.data.password);
    if (!valid) {
      const fail = authRateLimiter.recordFailure(clientIp, 'login');
      await authRateLimiter.applyFailureDelay(fail.attemptsInWindow);
      if (fail.locked) {
        res.setHeader('Retry-After', String(fail.retryAfterSec));
        res.status(429).json({
          error: `Too many failed login attempts. Try again in ${fail.retryAfterSec}s.`,
          retryAfterSec: fail.retryAfterSec,
        });
        return;
      }
      res.status(401).json({error: 'Invalid username or password.'});
      return;
    }

    authRateLimiter.recordSuccess(clientIp);
    const usingDefault = credentialStore.isUsingDefaultPassword();
    if (usingDefault) {
      console.warn(
        `[aoostar-auth] WARNING: Default-credential login (admin/admin) from ${clientIp}. Change the password in Settings > Security.`
      );
    }

    const cookieVal = signSessionCookieValue(credentialStore.getSessionSecret());
    sendSessionCookie(res, req, cookieVal);
    res.json({
      ok: true,
      username: credentialStore.getEffectiveUsername(),
      usingDefaultPassword: usingDefault,
      envOverrideActive: credentialStore.isEnvOverrideActive(),
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(res, req);
    res.json({ok: true});
  });

  app.post('/api/auth/session', async (req, res) => {
    const parsed = AuthSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Token is required.'});
      return;
    }
    const clientIp = resolveClientIp(req);
    const rate = authRateLimiter.check(clientIp);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        error: `Too many failed API token attempts. Try again in ${rate.retryAfterSec}s.`,
        retryAfterSec: rate.retryAfterSec,
      });
      return;
    }
    if (!credentialStore.verifyApiToken(parsed.data.token.trim())) {
      const fail = authRateLimiter.recordFailure(clientIp, 'api-token');
      await authRateLimiter.applyFailureDelay(fail.attemptsInWindow);
      if (fail.locked) {
        res.setHeader('Retry-After', String(fail.retryAfterSec));
        res.status(429).json({
          error: `Too many failed API token attempts. Try again in ${fail.retryAfterSec}s.`,
          retryAfterSec: fail.retryAfterSec,
        });
        return;
      }
      res.status(401).json({error: 'Invalid API token.'});
      return;
    }
    authRateLimiter.recordSuccess(clientIp);
    const cookieVal = signSessionCookieValue(credentialStore.getSessionSecret());
    sendSessionCookie(res, req, cookieVal);
    res.json({ok: true});
  });

  app.post('/api/auth/change-credentials', (req, res) => {
    const parsed = ChangeCredentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid credential change payload.',
      });
      return;
    }

    try {
      const updated = credentialStore.changeCredentials({
        currentPassword: parsed.data.currentPassword,
        newUsername: parsed.data.newUsername,
        newPassword: parsed.data.newPassword,
      });
      // Re-issue cookie for the active caller while invalidating all other sessions
      sendSessionCookie(res, req, signSessionCookieValue(updated.sessionSecret));
      res.json({
        ok: true,
        username: updated.username,
        usingDefaultPassword: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = msg.includes('incorrect') ? 401 : 400;
      res.status(status).json({error: msg});
    }
  });

  app.post('/api/auth/reset-default', (req, res) => {
    const parsed = ResetDefaultSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Explicit confirmation is required to reset credentials.'});
      return;
    }
    try {
      const resetRes = credentialStore.resetToDefault();
      sendSessionCookie(res, req, signSessionCookieValue(resetRes.sessionSecret));
      res.json({
        ok: true,
        username: resetRes.username,
        usingDefaultPassword: true,
      });
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : String(err)});
    }
  });

  app.post('/api/auth/logout-all', (req, res) => {
    credentialStore.rotateSessionSecret();
    clearSessionCookie(res, req);
    res.json({ok: true});
  });

  app.post('/api/auth/api-token/rotate', (_req, res) => {
    const rotated = credentialStore.rotateApiToken();
    res.json({
      ok: true,
      token: rotated.token,
      prefix: rotated.prefix,
      createdAt: rotated.createdAt,
    });
  });

  app.delete('/api/auth/api-token', (_req, res) => {
    credentialStore.revokeApiToken();
    res.json({ok: true});
  });

  app.get('/api/info', (_req, res) => {
    res.json({name: 'Aster Design Studio', version: APP_VERSION});
  });

  app.get('/api/config', (_req, res) => {
    res.json(maskConfigForClient(currentConfig));
  });

  app.post('/api/config', (req, res) => {
    const parsed = ConfigPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid configuration payload.',
        issues: parsed.error.issues.slice(0, 6).map((i) => `${i.path.join('.')}: ${i.message}`),
      });
      return;
    }

    const body = parsed.data as Parameters<typeof mergeIncomingConfig>[1];
    const prevHw = currentConfig.hardware;
    const prevDeployedScreenId = currentConfig.hardwareDeploy.currentScreenId;
    const prevEnabledIds = currentConfig.screens.filter((s) => s.enabled).map((s) => s.id).join(',');
    currentConfig = mergeIncomingConfig(currentConfig, body);

    if (body.hardware && typeof body.hardware.serialWritesEnabled === 'boolean') {
      if (isSerialWritesEnvLocked()) {
        currentConfig.hardware.serialWritesEnabled = false;
      }
      setConfigSerialWritesEnabled(Boolean(currentConfig.hardware.serialWritesEnabled));
    }

    const hwVisualChanged = Boolean(
      body.hardware &&
        (currentConfig.hardware.brightness !== prevHw.brightness ||
          (currentConfig.hardware.luminanceBoost ?? 1.2) !== (prevHw.luminanceBoost ?? 1.2) ||
          currentConfig.hardware.rotation !== prevHw.rotation ||
          currentConfig.hardware.devicePath !== prevHw.devicePath ||
          currentConfig.hardware.sleepScheduleEnabled !== prevHw.sleepScheduleEnabled ||
          currentConfig.hardware.sleepStart !== prevHw.sleepStart ||
          currentConfig.hardware.sleepEnd !== prevHw.sleepEnd ||
          currentConfig.hardware.sleepMode !== prevHw.sleepMode ||
          currentConfig.hardware.sleepDimPercent !== prevHw.sleepDimPercent)
    );
    if (hwVisualChanged) {
      resetFrameDiffCache();
    }

    const enabledPlaylist = currentConfig.screens.filter((s) => s.enabled);
    const nextEnabledIds = enabledPlaylist.map((s) => s.id).join(',');
    const playlistChanged = Array.isArray(body.screens) && prevEnabledIds !== nextEnabledIds;

    if (Array.isArray(body.screens)) {
      const nextIndex = Math.max(
        0,
        Math.min(
          Math.max(0, enabledPlaylist.length - 1),
          currentConfig.hardwareDeploy.activeIndex ?? 0
        )
      );
      currentConfig.hardwareDeploy = {
        ...currentConfig.hardwareDeploy,
        activeIndex: nextIndex,
        currentScreenId: enabledPlaylist[nextIndex]?.id ?? null,
        currentScreenName: enabledPlaylist[nextIndex]?.name ?? null,
        screens: structuredClone(enabledPlaylist),
        ...(enabledPlaylist.length === 0 ? {deployed: false, daemonState: 'idle'} : {}),
      };
      if (enabledPlaylist.length === 0) {
        armSessionPush(false);
      }
    }

    let triggerDaemonTick = false;
    const autoPushTurnedOn =
      Boolean(body.hardware && typeof body.hardware.autoPushEnabled === 'boolean') &&
      currentConfig.hardware.autoPushEnabled &&
      !prevHw.autoPushEnabled;
    const autoPushTurnedOff =
      Boolean(body.hardware && typeof body.hardware.autoPushEnabled === 'boolean') &&
      !currentConfig.hardware.autoPushEnabled &&
      prevHw.autoPushEnabled;

    if (autoPushTurnedOn) {
      if (isSerialWritesActive() && !isEmergencyStopped() && enabledPlaylist.length > 0) {
        const targetScreens = enabledPlaylist;
        const startIdx = Math.max(
          0,
          Math.min(
            Math.max(0, targetScreens.length - 1),
            currentConfig.hardwareDeploy.activeIndex ?? 0
          )
        );
        currentConfig.hardwareDeploy = {
          ...currentConfig.hardwareDeploy,
          deployed: true,
          deployedAt: currentConfig.hardwareDeploy.deployedAt || new Date().toISOString(),
          activeIndex: startIdx,
          currentScreenId: targetScreens[startIdx]?.id ?? null,
          currentScreenName: targetScreens[startIdx]?.name ?? null,
          daemonState: 'active',
          lastError: null,
          screens: structuredClone(targetScreens),
        };
        armSessionPush(true);
        resetDaemonRotation(startIdx);
        resetDaemonBackoff();
        resetFrameDiffCache();
        triggerDaemonTick = true;
      }
    } else if (autoPushTurnedOff) {
      armSessionPush(false);
      currentConfig.hardwareDeploy = {
        ...currentConfig.hardwareDeploy,
        daemonState: 'idle',
      };
    } else if (
      enabledPlaylist.length > 0 &&
      (playlistChanged ||
        (Array.isArray(body.screens) &&
          prevDeployedScreenId &&
          !enabledPlaylist.some((s) => s.id === prevDeployedScreenId))) &&
      isSessionPushArmed() &&
      isSerialWritesActive() &&
      !isEmergencyStopped() &&
      currentConfig.hardware.autoPushEnabled
    ) {
      const nextIdx =
        prevDeployedScreenId && enabledPlaylist.some((s) => s.id === prevDeployedScreenId)
          ? enabledPlaylist.findIndex((s) => s.id === prevDeployedScreenId)
          : 0;
      resetDaemonRotation(Math.max(0, nextIdx));
      resetFrameDiffCache();
      triggerDaemonTick = true;
    } else if (
      hwVisualChanged &&
      enabledPlaylist.length > 0 &&
      isSessionPushArmed() &&
      isSerialWritesActive() &&
      !isEmergencyStopped() &&
      currentConfig.hardware.autoPushEnabled
    ) {
      triggerDaemonTick = true;
    }

    if (body.integrations) {
      invalidateIntegrationsCache();
      void refreshIntegrationsCache(currentConfig).catch(() => {});
    }

    saveConfig(currentConfig);

    if (triggerDaemonTick) {
      void runHardwareDaemonTick(
        () => currentConfig,
        (patch) => {
          currentConfig.hardwareDeploy = {...currentConfig.hardwareDeploy, ...patch};
        },
        undefined,
        {forceFullRefresh: true}
      ).catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        currentConfig.hardwareDeploy = {
          ...currentConfig.hardwareDeploy,
          daemonState: 'error',
          lastError: msg,
        };
        console.error('[aoostar-config-sync] Failed to sync screen change:', err);
      });
    }

    res.json(maskConfigForClient(currentConfig));
  });

  app.post('/api/hardware/serial-writes', (req, res) => {
    const parsed = SerialWritesToggleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid serial-writes toggle payload.'});
      return;
    }
    if (isSerialWritesEnvLocked()) {
      res.status(403).json({
        error: 'Serial writes are locked off by environment variable AOOSTAR_LOCK_SERIAL_WRITES=true.',
      });
      return;
    }
    if (parsed.data.enabled && !parsed.data.confirmed) {
      res.status(400).json({
        error: 'Explicit confirmation (confirmed: true) is required to unlock serial writes.',
      });
      return;
    }

    currentConfig.hardware.serialWritesEnabled = parsed.data.enabled;
    setConfigSerialWritesEnabled(parsed.data.enabled);
    let triggerAfterUnlock = false;
    if (!parsed.data.enabled) {
      armSessionPush(false);
      currentConfig.hardwareDeploy.daemonState = 'idle';
    } else if (
      isSerialWritesActive() &&
      !isEmergencyStopped() &&
      currentConfig.hardware.autoPushEnabled
    ) {
      const enabledPlaylist = currentConfig.screens.filter((s) => s.enabled);
      const targetScreens = enabledPlaylist.length > 0 ? enabledPlaylist : currentConfig.screens;
      const startIdx = Math.max(
        0,
        Math.min(
          Math.max(0, targetScreens.length - 1),
          currentConfig.hardwareDeploy.activeIndex ?? 0
        )
      );
      currentConfig.hardwareDeploy = {
        ...currentConfig.hardwareDeploy,
        deployed: true,
        deployedAt: currentConfig.hardwareDeploy.deployedAt || new Date().toISOString(),
        activeIndex: startIdx,
        currentScreenId: targetScreens[startIdx]?.id ?? null,
        currentScreenName: targetScreens[startIdx]?.name ?? null,
        daemonState: 'active',
        lastError: null,
        screens: structuredClone(targetScreens),
      };
      armSessionPush(true);
      resetDaemonRotation(startIdx);
      resetDaemonBackoff();
      resetFrameDiffCache();
      triggerAfterUnlock = true;
    }
    saveConfig(currentConfig);

    if (triggerAfterUnlock) {
      void runHardwareDaemonTick(
        () => currentConfig,
        (patch) => {
          currentConfig.hardwareDeploy = {...currentConfig.hardwareDeploy, ...patch};
        },
        undefined,
        {forceFullRefresh: true}
      ).catch((err) => {
        console.error('[aoostar-serial-unlock] Initial daemon push failed:', err);
      });
    }

    res.json({
      ok: true,
      serialWritesEnabled: isSerialWritesActive(),
      diagnostics: buildDiagnosticsSnapshot(
        isSessionPushArmed(),
        currentConfig.hardware.devicePath,
        getDaemonStatus().daemonState
      ),
    });
  });

  // ==========================================
  // Hardened Uploads (Raster + Video Only, Magic Byte Verified, Quota Bounded)
  // ==========================================

  const pendingUploads = new Map<
    string,
    {
      id: string;
      name: string;
      kind: 'image' | 'video';
      ext: 'png' | 'jpg' | 'gif' | 'webp' | 'avif' | 'mp4' | 'webm';
      tmpPath: string;
      bytes: number;
      createdAtMs: number;
    }
  >();

  function sweepExpiredUploads() {
    const now = Date.now();
    for (const [id, session] of pendingUploads.entries()) {
      if (now - session.createdAtMs > PENDING_UPLOAD_TTL_MS) {
        pendingUploads.delete(id);
        try {
          if (fs.existsSync(session.tmpPath)) fs.unlinkSync(session.tmpPath);
        } catch {
          // ignore
        }
      }
    }
  }

  const sweepTimer = setInterval(sweepExpiredUploads, 60_000);
  sweepTimer.unref?.();

  app.post('/api/uploads/init', (req, res) => {
    sweepExpiredUploads();
    if (pendingUploads.size >= MAX_PENDING_UPLOADS) {
      res.status(429).json({error: 'Too many concurrent upload sessions. Wait or cancel active uploads.'});
      return;
    }

    const parsed = UploadInitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid upload initialization payload.'});
      return;
    }

    const {name, mimeType} = parsed.data;
    const resolved = resolveRasterOrVideoType(mimeType || '', name || '');
    if (!resolved) {
      res.status(400).json({
        error: 'Unsupported media format. SVG is blocked; use PNG, JPG, WebP, GIF, AVIF, MP4, or WebM.',
      });
      return;
    }

    if (getDirectorySizeBytes(uploadsDir) >= MAX_UPLOADS_TOTAL_BYTES) {
      res.status(413).json({error: 'Uploads storage quota (250 MiB) exceeded. Delete unused media first.'});
      return;
    }

    const id = `media-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const tmpPath = path.join(uploadsDir, `${id}.part`);
    fs.writeFileSync(tmpPath, Buffer.alloc(0));
    pendingUploads.set(id, {
      id,
      name: (name || 'Imported Media').replace(/\.[^/.]+$/, '').slice(0, 48) || 'Imported Media',
      kind: resolved.kind,
      ext: resolved.ext,
      tmpPath,
      bytes: 0,
      createdAtMs: Date.now(),
    });
    res.json({uploadId: id});
  });

  app.post(
    '/api/uploads/chunk/:uploadId',
    express.raw({type: 'application/octet-stream', limit: '8mb'}),
    (req, res) => {
      const session = pendingUploads.get(req.params.uploadId);
      if (!session) {
        res.status(404).json({error: 'Upload session not found.'});
        return;
      }
      const chunk = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
      if (session.bytes + chunk.length > MAX_UPLOAD_FILE_BYTES) {
        pendingUploads.delete(session.id);
        try {
          if (fs.existsSync(session.tmpPath)) fs.unlinkSync(session.tmpPath);
        } catch {
          // ignore
        }
        res.status(413).json({error: 'Upload exceeds 25 MiB per-file limit.'});
        return;
      }
      if (getDirectorySizeBytes(uploadsDir) + chunk.length > MAX_UPLOADS_TOTAL_BYTES) {
        pendingUploads.delete(session.id);
        try {
          if (fs.existsSync(session.tmpPath)) fs.unlinkSync(session.tmpPath);
        } catch {
          // ignore
        }
        res.status(413).json({error: 'Uploads storage quota (250 MiB) exceeded.'});
        return;
      }

      fs.appendFileSync(session.tmpPath, chunk);
      session.bytes += chunk.length;
      res.json({ok: true, bytesReceived: session.bytes});
    }
  );

  app.post('/api/uploads/finish/:uploadId', (req, res) => {
    const session = pendingUploads.get(req.params.uploadId);
    if (!session) {
      res.status(404).json({error: 'Upload session not found.'});
      return;
    }
    pendingUploads.delete(req.params.uploadId);

    try {
      const fileBuf = fs.readFileSync(session.tmpPath);
      const magic = validateMediaMagicBytes(fileBuf, session.ext);
      if (!magic.ok) {
        try {
          fs.unlinkSync(session.tmpPath);
        } catch {
          // ignore
        }
        res.status(400).json({error: magic.error || 'Media file content failed magic-header verification.'});
        return;
      }

      const filename = `${session.id}.${session.ext}`;
      fs.renameSync(session.tmpPath, path.join(uploadsDir, filename));

      const record = {
        id: session.id,
        name: session.name,
        url: `/uploads/${filename}`,
        mediaType: session.kind,
        createdAt: new Date().toISOString(),
      };
      currentConfig.customImages = [record, ...currentConfig.customImages];
      saveConfig(currentConfig);
      res.json(record);
    } catch (err) {
      try {
        if (fs.existsSync(session.tmpPath)) fs.unlinkSync(session.tmpPath);
      } catch {
        // ignore
      }
      res.status(500).json({error: err instanceof Error ? err.message : 'Failed to finalize upload.'});
    }
  });

  app.post('/api/uploads', (req, res) => {
    const parsed = UploadDataUrlSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Expected a valid image, GIF, or video data URL.'});
      return;
    }

    const {name, dataUrl} = parsed.data;
    const match = dataUrl.match(/^data:([^;,]+)(?:;[^,]+)*;base64,([\s\S]+)$/i);
    if (!match) {
      res.status(400).json({error: 'Invalid base64 upload payload.'});
      return;
    }

    const resolved = resolveRasterOrVideoType(match[1], name || '');
    if (!resolved) {
      res.status(400).json({
        error: 'Unsupported media format. SVG is blocked; use PNG, JPG, WebP, GIF, AVIF, MP4, or WebM.',
      });
      return;
    }

    const cleanBase64 = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length > MAX_UPLOAD_FILE_BYTES) {
      res.status(413).json({error: 'Upload exceeds 25 MiB per-file limit.'});
      return;
    }
    if (getDirectorySizeBytes(uploadsDir) + buffer.length > MAX_UPLOADS_TOTAL_BYTES) {
      res.status(413).json({error: 'Uploads storage quota (250 MiB) exceeded.'});
      return;
    }

    const magic = validateMediaMagicBytes(buffer, resolved.ext);
    if (!magic.ok) {
      res.status(400).json({error: magic.error || 'Uploaded data does not match declared file header.'});
      return;
    }

    const id = `media-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const filename = `${id}.${resolved.ext}`;
    fs.writeFileSync(path.join(uploadsDir, filename), buffer);

    const record = {
      id,
      name: (name || 'Imported Media').replace(/\.[^/.]+$/, '').slice(0, 48) || 'Imported Media',
      url: `/uploads/${filename}`,
      mediaType: resolved.kind,
      createdAt: new Date().toISOString(),
    };
    currentConfig.customImages = [record, ...currentConfig.customImages];
    saveConfig(currentConfig);
    res.json(record);
  });

  app.delete('/api/uploads/:id', (req, res) => {
    const {id} = req.params;
    const existing = currentConfig.customImages.find((item) => item.id === id);
    if (existing?.url.startsWith('/uploads/')) {
      const filePath = path.join(uploadsDir, path.basename(existing.url));
      if (fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // ignore
        }
      }
    }
    currentConfig.customImages = currentConfig.customImages.filter((item) => item.id !== id);
    saveConfig(currentConfig);
    res.json({ok: true});
  });

  // ==========================================
  // Telemetry & SSRF-Protected Integration Tests
  // ==========================================

  app.get('/api/telemetry', async (req, res) => {
    const {sourceMode, agentEnabled, agentUrl, agentToken, nasPlatform = 'auto'} = currentConfig.integrations;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const integ = forceRefresh
      ? await refreshIntegrationsCache(currentConfig)
      : await getCachedOrRefreshIntegrations(currentConfig);

    const snapshot = await resolveTelemetry(
      sourceMode,
      agentEnabled,
      agentUrl,
      agentToken,
      integ.haConnected,
      {nasPlatform, truenasData: integ.truenasData}
    );

    const exposedEntities = buildExposedEntities(
      snapshot,
      integ.haEntities,
      integ.customConnections,
      currentConfig.entityOverrides
    );

    const maskedCustom = integ.customConnections.map((cc) => ({
      ...cc,
      token: '',
      tokenSet: Boolean(cc.token),
    }));

    res.json({
      snapshot,
      hostPlatform: snapshot.hostPlatform ?? 'linux',
      storageType: snapshot.storageType ?? 'linux_volumes',
      truenasConnected: integ.truenasConnected,
      truenasError: integ.truenasError,
      haConnected: integ.haConnected,
      haError: integ.haError,
      haEntities: integ.haEntities,
      exposedEntities,
      customConnections: maskedCustom,
    });
  });

  app.post('/api/tasks/trigger', (req, res) => {
    const parsed = TaskTriggerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid task trigger payload.'});
      return;
    }
    triggerTaskState(parsed.data.taskId, parsed.data.action);
    res.json({ok: true});
  });

  app.post('/api/integrations/test-agent', async (req, res) => {
    const parsed = TestAgentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ok: false, message: 'Valid Agent URL is required.'});
      return;
    }

    const tokenToUse = parsed.data.agentToken?.trim() || currentConfig.integrations.agentToken;
    const targetUrl = `${parsed.data.agentUrl.replace(/\/+$/, '')}/api/v1/health`;
    try {
      const headers: Record<string, string> = {Accept: 'application/json'};
      if (tokenToUse) headers.Authorization = `Bearer ${tokenToUse}`;
      const r = await safeOutboundFetch(targetUrl, {
        headers,
        timeoutMs: 2500,
        maxBytes: DEFAULT_UPSTREAM_MAX_BYTES,
      });
      if (!r.ok) {
        res.json({ok: false, status: r.status, message: `Upstream responded with HTTP ${r.status}`});
        return;
      }
      res.json({ok: true, status: r.status, message: 'Connected to Unraid Management Agent'});
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach Unraid Management Agent';
      const status = msg.includes('SSRF') || msg.includes('blocked') || msg.includes('scheme') ? 403 : 502;
      res.status(status).json({ok: false, message: msg});
    }
  });

  app.post('/api/integrations/test-ha', async (req, res) => {
    const parsed = TestHaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ok: false, message: 'Home Assistant URL is required.'});
      return;
    }

    const tokenToUse = (parsed.data.haToken?.trim() || currentConfig.integrations.haToken || '').trim();
    if (!tokenToUse) {
      res.status(400).json({ok: false, message: 'Home Assistant Long-Lived Token is required.'});
      return;
    }

    const baseUrl = normalizeHomeAssistantBaseUrl(parsed.data.haUrl);
    try {
      const apiCheck = await safeOutboundFetch(`${baseUrl}/api/`, {
        headers: {Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json'},
        timeoutMs: 4000,
        maxBytes: DEFAULT_UPSTREAM_MAX_BYTES,
      });
      if (!apiCheck.ok) {
        const hint =
          apiCheck.status === 401
            ? 'Home Assistant rejected the Long-Lived Access Token (HTTP 401).'
            : apiCheck.status === 403
              ? 'Home Assistant denied access (HTTP 403). Check ip_ban_enabled or reverse proxy.'
              : `Home Assistant responded with HTTP ${apiCheck.status}.`;
        res.json({ok: false, status: apiCheck.status, message: hint});
        return;
      }

      const statesResult = await fetchHomeAssistantEntities(true, baseUrl, tokenToUse);
      if (!statesResult.connected) {
        res.json({
          ok: false,
          status: 502,
          message:
            statesResult.error ||
            'Home Assistant /api/ is reachable, but /api/states could not be loaded.',
        });
        return;
      }

      const count = statesResult.entities.length;
      res.json({
        ok: true,
        status: apiCheck.status,
        entityCount: count,
        message: `Connected to Home Assistant (${count} ${count === 1 ? 'entity' : 'entities'} detected)`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach Home Assistant';
      const status = msg.includes('SSRF') || msg.includes('blocked') || msg.includes('scheme') ? 403 : 502;
      res.status(status).json({ok: false, message: msg});
    }
  });

  app.post('/api/integrations/test-truenas', async (req, res) => {
    const parsed = TestTrueNasSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ok: false, message: 'TrueNAS / HexOS URL is required.'});
      return;
    }

    const tokenToUse = (
      parsed.data.truenasApiKey?.trim() ||
      currentConfig.integrations.truenasApiKey ||
      ''
    ).trim();
    if (!tokenToUse) {
      res.status(400).json({ok: false, message: 'TrueNAS / HexOS API Key is required.'});
      return;
    }

    const baseUrl = normalizeTrueNasBaseUrl(parsed.data.truenasUrl);
    try {
      // Pre-validate URL with SSRF guard before detailed poll so invalid/blocked hosts return HTTP 403 cleanly
      await safeOutboundFetch(`${baseUrl}/api/v2.0/system/info`, {
        headers: {Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json'},
        timeoutMs: 4000,
        maxBytes: DEFAULT_UPSTREAM_MAX_BYTES,
      }).catch((err) => {
        const rawMsg = err instanceof Error ? err.message : String(err);
        if (/SSRF|blocked|scheme|Invalid URL|embedded credentials|hostname is missing/i.test(rawMsg)) {
          throw err;
        }
        return null;
      });

      const tnRes = await fetchTrueNasData(
        true,
        baseUrl,
        tokenToUse,
        parsed.data.nasPlatform ?? currentConfig.integrations.nasPlatform ?? 'auto'
      );
      if (!tnRes.connected || !tnRes.data) {
        res.json({
          ok: false,
          status: 502,
          message: tnRes.error || 'Unable to connect to TrueNAS / HexOS API v2.0.',
        });
        return;
      }

      const d = tnRes.data;
      const platLabel = d.platform === 'hexos' ? 'HexOS' : 'TrueNAS SCALE';
      res.json({
        ok: true,
        platform: d.platform,
        version: d.version,
        poolCount: d.zfsPools.length,
        diskCount: d.disks.length,
        appCount: d.containers.length,
        message: `Connected to ${platLabel} (${d.zfsPools.length} ZFS ${d.zfsPools.length === 1 ? 'pool' : 'pools'}, ${d.disks.length} drives)`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach TrueNAS / HexOS API';
      const status = msg.includes('SSRF') || msg.includes('blocked') || msg.includes('scheme') ? 403 : 502;
      res.status(status).json({ok: false, message: msg});
    }
  });

  app.post('/api/integrations/test-custom', async (req, res) => {
    const parsed = TestCustomSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ok: false, message: 'Valid HTTP/HTTPS endpoint URL is required.'});
      return;
    }

    const {url, token, jsonPath} = parsed.data;
    try {
      const headers: Record<string, string> = {Accept: 'application/json'};
      if (token?.trim()) headers.Authorization = `Bearer ${token.trim()}`;
      const r = await safeOutboundFetch(url.trim(), {
        headers,
        timeoutMs: 2500,
        maxBytes: DEFAULT_UPSTREAM_MAX_BYTES,
      });
      if (!r.ok) {
        res.json({ok: false, status: r.status, message: `Endpoint responded with HTTP ${r.status}`});
        return;
      }

      const rawText = r.bodyBuffer.toString('utf8');
      let parsedJson: unknown = null;
      let isJson = false;
      try {
        parsedJson = JSON.parse(rawText);
        isJson = true;
      } catch {
        isJson = false;
      }

      const suggestedPaths: Array<{path: string; value: string}> = [];
      if (isJson && parsedJson && typeof parsedJson === 'object') {
        const collectPaths = (node: unknown, prefix: string, depth: number) => {
          if (suggestedPaths.length >= 24 || depth > 3 || !node || typeof node !== 'object') return;
          if (Array.isArray(node)) {
            if (node.length > 0 && (typeof node[0] === 'number' || typeof node[0] === 'string')) {
              suggestedPaths.push({path: `${prefix}.0`, value: String(node[0])});
            }
            return;
          }
          for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
            if (suggestedPaths.length >= 24) break;
            const nextPath = prefix ? `${prefix}.${k}` : k;
            if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
              suggestedPaths.push({path: nextPath, value: String(v).slice(0, 48)});
            } else if (v && typeof v === 'object') {
              collectPaths(v, nextPath, depth + 1);
            }
          }
        };
        collectPaths(parsedJson, '', 0);
      }

      const extracted = isJson
        ? getByJsonPath(parsedJson, jsonPath?.trim() || undefined)
        : rawText.trim().slice(0, 64);

      const previewValue =
        extracted !== null
          ? String(extracted)
          : isJson
            ? JSON.stringify(parsedJson).slice(0, 96)
            : rawText.trim().slice(0, 96);

      res.json({
        ok: true,
        status: r.status,
        message:
          extracted !== null
            ? `Reachable · Extracted value: ${String(extracted)}`
            : jsonPath?.trim()
              ? `Reachable (HTTP ${r.status}), but path "${jsonPath.trim()}" was not found. Pick a key below.`
              : `Reachable (HTTP ${r.status})`,
        extractedValue: extracted !== null ? String(extracted) : null,
        previewValue,
        suggestedPaths,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach custom endpoint';
      const status = msg.includes('SSRF') || msg.includes('blocked') || msg.includes('scheme') ? 403 : 502;
      res.status(status).json({ok: false, message: msg});
    }
  });

  app.get('/api/ha/entities', async (_req, res) => {
    const {haEnabled, haUrl, haToken} = currentConfig.integrations;
    const result = await fetchHomeAssistantEntities(haEnabled, haUrl, haToken);
    res.json(result);
  });

  // ==========================================
  // Hardware Diagnostics, Preview & Display Controls
  // ==========================================

  app.get('/api/hardware/devices', (_req, res) => {
    const devices = scanUsbSerialDevices();
    res.json({
      devices,
      lastFrame: getLastFrameMeta(),
      daemonStatus: getDaemonStatus(),
      hardwareDeploy: currentConfig.hardwareDeploy,
      diagnostics: buildDiagnosticsSnapshot(
        isSessionPushArmed(),
        currentConfig.hardware.devicePath,
        getDaemonStatus().daemonState
      ),
    });
  });

  app.get('/api/hardware/status', (_req, res) => {
    res.json({
      devices: scanUsbSerialDevices(),
      lastFrame: getLastFrameMeta(),
      daemonStatus: getDaemonStatus(),
      hardwareDeploy: currentConfig.hardwareDeploy,
      diagnostics: buildDiagnosticsSnapshot(
        isSessionPushArmed(),
        currentConfig.hardware.devicePath,
        getDaemonStatus().daemonState
      ),
    });
  });

  app.get('/api/diagnostics', (_req, res) => {
    res.json(
      buildDiagnosticsSnapshot(
        isSessionPushArmed(),
        currentConfig.hardware.devicePath,
        getDaemonStatus().daemonState
      )
    );
  });

  app.get('/api/hardware/preview.png', async (req, res) => {
    try {
      const requestedId = typeof req.query.screenId === 'string' ? req.query.screenId : undefined;
      const scr =
        currentConfig.screens.find((s) => s.id === (requestedId || currentConfig.activeScreenId)) ||
        currentConfig.screens[0];
      if (!scr) {
        res.status(404).json({error: 'No screen configured.'});
        return;
      }

      const integ = await getCachedOrRefreshIntegrations(currentConfig);
      const {sourceMode, agentEnabled, agentUrl, agentToken, nasPlatform = 'auto'} = currentConfig.integrations;
      const snapshot = await resolveTelemetry(
        sourceMode,
        agentEnabled,
        agentUrl,
        agentToken,
        integ.haConnected,
        {nasPlatform, truenasData: integ.truenasData}
      );
      const exposedEntities = buildExposedEntities(
        snapshot,
        integ.haEntities,
        integ.customConnections,
        currentConfig.entityOverrides
      );

      const png = renderScreenToPngBuffer({
        screen: scr,
        telemetry: snapshot,
        haEntities: integ.haEntities,
        exposedEntities,
        dockerIcons: currentConfig.dockerIcons,
        rotation: currentConfig.hardware.rotation,
        brightnessPercent: currentConfig.hardware.brightness,
        luminanceBoost: currentConfig.hardware.luminanceBoost ?? 1.2,
        blank: false,
      });

      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'no-store');
      res.send(png);
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Preview render failed'});
    }
  });

  app.post('/api/hardware/dry-run', async (req, res) => {
    const {screenId, rgbaBase64} = (req.body || {}) as {screenId?: string; rgbaBase64?: string};
    try {
      const scr =
        currentConfig.screens.find((s) => s.id === (screenId || currentConfig.activeScreenId)) ||
        currentConfig.screens[0];

      let rgbaBuffer: Buffer;
      if (rgbaBase64) {
        rgbaBuffer = Buffer.from(rgbaBase64, 'base64');
      } else {
        const integ = await getCachedOrRefreshIntegrations(currentConfig);
        const {sourceMode, agentEnabled, agentUrl, agentToken, nasPlatform = 'auto'} = currentConfig.integrations;
        const snapshot = await resolveTelemetry(
          sourceMode,
          agentEnabled,
          agentUrl,
          agentToken,
          integ.haConnected,
          {nasPlatform, truenasData: integ.truenasData}
        );
        const exposedEntities = buildExposedEntities(
          snapshot,
          integ.haEntities,
          integ.customConnections,
          currentConfig.entityOverrides
        );
        rgbaBuffer = renderScreenToRgbaBuffer({
          screen: scr,
          telemetry: snapshot,
          haEntities: integ.haEntities,
          exposedEntities,
          dockerIcons: currentConfig.dockerIcons,
          rotation: currentConfig.hardware.rotation,
          brightnessPercent: currentConfig.hardware.brightness,
          luminanceBoost: currentConfig.hardware.luminanceBoost ?? 1.2,
          blank: false,
        });
      }

      const result = dryRunScreenFrame({
        rgbaBuffer,
        screenId: scr?.id || 'dry-run',
        screenName: scr?.name || 'Dry Run Screen',
      });

      res.json({
        ...result,
        diagnostics: buildDiagnosticsSnapshot(
          isSessionPushArmed(),
          currentConfig.hardware.devicePath,
          getDaemonStatus().daemonState
        ),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({
        error: msg,
        diagnostics: buildDiagnosticsSnapshot(
          isSessionPushArmed(),
          currentConfig.hardware.devicePath,
          getDaemonStatus().daemonState
        ),
      });
    }
  });

  app.post('/api/hardware/test-asterctl', async (req, res) => {
    const {testRealDevice, action, confirmed} = (req.body || {}) as {
      testRealDevice?: boolean;
      action?: 'simulate' | 'on' | 'off';
      confirmed?: boolean;
    };
    try {
      const result = await testAsterctlIntegration({
        requestedDevicePath: currentConfig.hardware.devicePath,
        testRealDevice: Boolean(testRealDevice),
        action,
        confirmed: Boolean(confirmed),
      });
      res.json({
        ...result,
        diagnostics: buildDiagnosticsSnapshot(
          isSessionPushArmed(),
          currentConfig.hardware.devicePath,
          getDaemonStatus().daemonState
        ),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({
        ok: false,
        error: msg,
        diagnostics: buildDiagnosticsSnapshot(
          isSessionPushArmed(),
          currentConfig.hardware.devicePath,
          getDaemonStatus().daemonState
        ),
      });
    }
  });

  app.post('/api/hardware/safe-test', async (req, res) => {
    const parsed = SafeTestRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Explicit confirmation (confirmed: true) is required before writing to the physical LCD.',
      });
      return;
    }

    try {
      const result = await runSafeHardwareTest({
        confirmed: true,
        mode: parsed.data.mode,
        devicePath: currentConfig.hardware.devicePath,
        rgbaBuffer: parsed.data.rgbaBase64 ? Buffer.from(parsed.data.rgbaBase64, 'base64') : undefined,
      });
      res.json({
        ...result,
        diagnostics: buildDiagnosticsSnapshot(
          isSessionPushArmed(),
          currentConfig.hardware.devicePath,
          getDaemonStatus().daemonState
        ),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = msg.includes('Serial writes') || msg.includes('Emergency stop') ? 403 : 500;
      res.status(status).json({
        ok: false,
        error: msg,
        lastFrame: getLastFrameMeta(),
        diagnostics: buildDiagnosticsSnapshot(
          isSessionPushArmed(),
          currentConfig.hardware.devicePath,
          getDaemonStatus().daemonState
        ),
      });
    }
  });

  app.post('/api/display/on', async (_req, res) => {
    try {
      const meta = await turnDisplayOnManual(
        () => currentConfig,
        (patch) => {
          currentConfig.hardwareDeploy = {...currentConfig.hardwareDeploy, ...patch};
        }
      );
      res.json({
        ok: true,
        meta,
        daemonStatus: getDaemonStatus(),
        diagnostics: buildDiagnosticsSnapshot(
          isSessionPushArmed(),
          currentConfig.hardware.devicePath,
          getDaemonStatus().daemonState
        ),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = msg.includes('Serial writes') || msg.includes('Emergency stop') ? 403 : 500;
      res.status(status).json({
        ok: false,
        error: msg,
        diagnostics: buildDiagnosticsSnapshot(
          isSessionPushArmed(),
          currentConfig.hardware.devicePath,
          getDaemonStatus().daemonState
        ),
      });
    }
  });

  app.post('/api/display/off', async (_req, res) => {
    try {
      const meta = await turnDisplayOffManual(
        () => currentConfig,
        (patch) => {
          currentConfig.hardwareDeploy = {...currentConfig.hardwareDeploy, ...patch};
        }
      );
      res.json({
        ok: true,
        meta,
        daemonStatus: getDaemonStatus(),
        diagnostics: buildDiagnosticsSnapshot(
          isSessionPushArmed(),
          currentConfig.hardware.devicePath,
          getDaemonStatus().daemonState
        ),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = msg.includes('Serial writes') || msg.includes('Emergency stop') ? 403 : 500;
      res.status(status).json({
        ok: false,
        error: msg,
        diagnostics: buildDiagnosticsSnapshot(
          isSessionPushArmed(),
          currentConfig.hardware.devicePath,
          getDaemonStatus().daemonState
        ),
      });
    }
  });

  app.post('/api/hardware/force-refresh', async (_req, res) => {
    try {
      const meta = await forceFullRefreshNow(
        () => currentConfig,
        (patch) => {
          currentConfig.hardwareDeploy = {...currentConfig.hardwareDeploy, ...patch};
        }
      );
      res.json({
        ok: true,
        meta: meta ?? getLastFrameMeta(),
        daemonStatus: getDaemonStatus(),
        diagnostics: buildDiagnosticsSnapshot(
          isSessionPushArmed(),
          currentConfig.hardware.devicePath,
          getDaemonStatus().daemonState
        ),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = msg.includes('Serial writes') || msg.includes('Emergency stop') ? 403 : 500;
      res.status(status).json({
        ok: false,
        error: msg,
        diagnostics: buildDiagnosticsSnapshot(
          isSessionPushArmed(),
          currentConfig.hardware.devicePath,
          getDaemonStatus().daemonState
        ),
      });
    }
  });

  app.post('/api/hardware/stop-serial', async (_req, res) => {
    await emergencyStopDaemon(
      Boolean(currentConfig.hardware.powerOffOnEmergencyStop),
      currentConfig.hardware.devicePath
    );
    currentConfig.hardware.autoPushEnabled = false;
    currentConfig.hardwareDeploy.deployed = false;
    currentConfig.hardwareDeploy.daemonState = 'stopped';
    saveConfig(currentConfig);
    res.json({
      ok: true,
      message: 'Emergency stop activated: closed serial port, stopped asterctl, and disabled auto-push.',
      diagnostics: buildDiagnosticsSnapshot(
        isSessionPushArmed(),
        currentConfig.hardware.devicePath,
        getDaemonStatus().daemonState
      ),
    });
  });

  app.post('/api/hardware/clear-emergency-stop', (_req, res) => {
    clearEmergencyStop();
    resetDaemonBackoff();
    res.json({
      ok: true,
      diagnostics: buildDiagnosticsSnapshot(
        isSessionPushArmed(),
        currentConfig.hardware.devicePath,
        getDaemonStatus().daemonState
      ),
    });
  });

  app.post('/api/hardware/deploy', async (req, res) => {
    const parsed = DeployRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid deploy payload.'});
      return;
    }

    const {screens, activeScreenId, replaceAllScreens} = parsed.data;
    if (Array.isArray(screens) && screens.length > 0) {
      if (replaceAllScreens) {
        currentConfig.screens = structuredClone(screens as StudioConfig['screens']);
      } else {
        const incomingById = new Map((screens as StudioConfig['screens']).map((s) => [s.id, s]));
        const mergedScreens = currentConfig.screens.map((s) => incomingById.get(s.id) ?? s);
        for (const s of screens as StudioConfig['screens']) {
          if (!mergedScreens.some((existing) => existing.id === s.id)) {
            mergedScreens.push(s);
          }
        }
        currentConfig.screens = mergedScreens;
      }
    }

    const enabledPlaylist = currentConfig.screens.filter((s) => s.enabled);
    if (enabledPlaylist.length === 0) {
      armSessionPush(false);
      currentConfig.hardware.autoPushEnabled = false;
      currentConfig.hardwareDeploy = {
        ...currentConfig.hardwareDeploy,
        deployed: false,
        activeIndex: 0,
        currentScreenId: null,
        currentScreenName: null,
        daemonState: 'idle',
        screens: [],
      };
      saveConfig(currentConfig);
      res.status(400).json({
        error: 'All screens are paused — activate at least one screen before pushing.',
        hardwareDeploy: currentConfig.hardwareDeploy,
      });
      return;
    }

    const targetScreens = enabledPlaylist;

    const startIndex = activeScreenId
      ? Math.max(0, targetScreens.findIndex((s) => s.id === activeScreenId))
      : 0;

    if (!isSerialWritesActive()) {
      saveConfig(currentConfig);
      res.status(403).json({
        error:
          'Serial writes are disabled. Validate packets via Diagnostics -> Dry run first, then set AOOSTAR_ENABLE_SERIAL_WRITES=true or unlock serial writes in Settings.',
        meta: getLastFrameMeta(),
        diagnostics: buildDiagnosticsSnapshot(
          isSessionPushArmed(),
          currentConfig.hardware.devicePath,
          getDaemonStatus().daemonState
        ),
      });
      return;
    }

    currentConfig.hardware.autoPushEnabled = true;
    currentConfig.hardwareDeploy = {
      ...currentConfig.hardwareDeploy,
      deployed: true,
      deployedAt: new Date().toISOString(),
      activeIndex: startIndex,
      currentScreenId: targetScreens[startIndex]?.id ?? null,
      currentScreenName: targetScreens[startIndex]?.name ?? null,
      daemonState: 'active',
      lastError: null,
      screens: structuredClone(targetScreens),
    };
    saveConfig(currentConfig);

    armSessionPush(true);
    resetDaemonRotation(startIndex);
    resetDaemonBackoff();
    resetFrameDiffCache();

    try {
      // Unified server-side @resvg/resvg-js render: pixel-identical across preview, manual deploy, and auto-push
      const meta = await runHardwareDaemonTick(
        () => currentConfig,
        (patch) => {
          currentConfig.hardwareDeploy = {...currentConfig.hardwareDeploy, ...patch};
        },
        undefined,
        {forceFullRefresh: true}
      );

      res.json({
        meta: meta ?? getLastFrameMeta(),
        daemonStatus: getDaemonStatus(),
        hardware: currentConfig.hardware,
        hardwareDeploy: currentConfig.hardwareDeploy,
      });
    } catch (err) {
      armSessionPush(false);
      currentConfig.hardwareDeploy.deployed = false;
      currentConfig.hardwareDeploy.daemonState = 'error';
      const msg = err instanceof Error ? err.message : String(err);
      currentConfig.hardwareDeploy.lastError = msg;
      saveConfig(currentConfig);
      const status = msg.includes('Emergency stop') || msg.includes('Serial writes') ? 403 : 500;
      res.status(status).json({
        error: msg,
        meta: getLastFrameMeta(),
        daemonStatus: getDaemonStatus(),
        hardwareDeploy: currentConfig.hardwareDeploy,
      });
    }
  });

  app.post('/api/hardware/push-frame', async (req, res) => {
    const parsed = PushFrameRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid push-frame payload.'});
      return;
    }

    const {screenId, screenName} = parsed.data;
    try {
      const scr =
        currentConfig.screens.find((s) => s.id === (screenId || currentConfig.activeScreenId)) ||
        currentConfig.screens[0];
      const integ = await getCachedOrRefreshIntegrations(currentConfig);
      const {sourceMode, agentEnabled, agentUrl, agentToken, nasPlatform = 'auto'} = currentConfig.integrations;
      const snapshot = await resolveTelemetry(
        sourceMode,
        agentEnabled,
        agentUrl,
        agentToken,
        integ.haConnected,
        {nasPlatform, truenasData: integ.truenasData}
      );
      const exposedEntities = buildExposedEntities(
        snapshot,
        integ.haEntities,
        integ.customConnections,
        currentConfig.entityOverrides
      );
      const brightness = currentConfig.hardware.brightness;
      const luminanceBoost = currentConfig.hardware.luminanceBoost ?? 1.2;
      const rgbaBuffer = renderScreenToRgbaBuffer({
        screen: scr,
        telemetry: snapshot,
        haEntities: integ.haEntities,
        exposedEntities,
        dockerIcons: currentConfig.dockerIcons,
        rotation: currentConfig.hardware.rotation,
        brightnessPercent: brightness,
        luminanceBoost,
        blank: false,
      });
      const meta = await pushHardwareFrame({
        rgbaBuffer,
        screenId: scr?.id || currentConfig.activeScreenId,
        screenName: screenName || scr?.name || 'Active Screen',
        devicePath: currentConfig.hardware.devicePath,
        brightnessPercent: 100, // already applied in unified server-side renderer
        brightnessKey: brightness * 100 + Math.round(luminanceBoost * 10),
      });
      res.json(meta);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = msg.includes('Emergency stop') || msg.includes('Serial writes') ? 403 : 500;
      res.status(status).json({
        error: msg,
        meta: getLastFrameMeta(),
      });
    }
  });

  app.get('/api/hardware/last-frame.rgb565', (_req, res) => {
    const buf = getLastFrameBuffer();
    if (!buf) {
      res.status(404).json({error: 'No frame pushed or dry-run built yet.'});
      return;
    }
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="aoostar-960x376.rgb565"');
    res.send(buf);
  });

  app.get('/api/export/unraid-xml', (_req, res) => {
    res.setHeader('Content-Type', 'application/xml');
    res.send(generateUnraidCommunityAppsXml(port));
  });

  app.get('/api/export/docker-compose', (_req, res) => {
    res.setHeader('Content-Type', 'text/yaml');
    res.send(generateDockerCompose());
  });

  return {
    app,
    dataDir,
    bindHost,
    port,
    getCredentialStore: () => credentialStore,
    getConfig: () => currentConfig,
    startBackgroundDaemons: () => {
      startIntegrationPoller(() => currentConfig, Math.max(2500, currentConfig.hardware.pollIntervalMs || 5000));
      startHardwareDaemon(
        () => currentConfig,
        (patch) => {
          currentConfig.hardwareDeploy = {...currentConfig.hardwareDeploy, ...patch};
        }
      );
    },
    shutdown: async () => {
      clearInterval(sweepTimer);
      stopIntegrationPoller();
      await gracefulShutdownHardware(() => currentConfig);
    },
  };
}

async function bootstrap() {
  const ctx = createStudioApp();
  const {app, bindHost, port} = ctx;

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(port, bindHost, () => {
    console.log(`Aster Design Studio v${APP_VERSION} listening on http://${bindHost}:${port}`);
    const detected = scanUsbSerialDevices();
    const bin = detectAsterctlBinary();
    const aoostar = detected.find((d) => d.isAoostarMatch);
    console.log(
      `[aoostar-startup] bind=${bindHost} | serialWritesActive=${isSerialWritesActive()} | ` +
        `asterctl=${bin.available ? `${bin.binaryPath} (${bin.version})` : `unavailable (${bin.error})`} | ` +
        `usb=${aoostar ? `${aoostar.path} (${aoostar.vendorId}:${aoostar.productId}, rw=${aoostar.writable})` : 'not detected (0416:90a1)'}`
    );
    ctx.startBackgroundDaemons();
  });

  let shutdownInProgress = false;
  const handleSignal = (sig: string) => {
    if (shutdownInProgress) return;
    shutdownInProgress = true;
    console.log(`[aoostar-shutdown] Received ${sig}, stopping daemon & closing serial transport...`);
    void ctx
      .shutdown()
      .catch(() => {})
      .finally(() => {
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 2500).unref?.();
      });
  };

  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('SIGTERM', () => handleSignal('SIGTERM'));
}

if (process.env.AOOSTAR_NO_AUTOSTART !== 'true') {
  void bootstrap();
}
