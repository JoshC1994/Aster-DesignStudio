import fs from 'node:fs';
import path from 'node:path';
import {Resvg} from '@resvg/resvg-js';
import {GifReader} from 'omggif';
import type {
  ExposedEntity,
  FontFamilyOption,
  FontSizePreset,
  HomeAssistantEntity,
  LcdScreen,
  ScreenWidget,
  TelemetrySnapshot,
} from '../types.ts';
import {
  applyBrightnessScaleRgba,
  DISPLAY_HEIGHT,
  DISPLAY_WIDTH,
  encodePngRgba,
} from './aoostar/protocol.ts';
import {resolveAppIconDataUri} from '../utils/appIcons.ts';
import {collectSystemAlerts} from '../utils/systemAlerts.ts';

const LCD_W = DISPLAY_WIDTH; // 960
const LCD_H = DISPLAY_HEIGHT; // 376

const MULTI_SERIES_PALETTE = ['#F59E0B', '#38BDF8', '#10B981', '#A78BFA', '#F43F5E', '#FB923C'];

const FONT_SIZE_MULTIPLIER: Record<FontSizePreset, number> = {
  sm: 0.85,
  md: 1,
  lg: 1.2,
  xl: 1.45,
  '2xl': 1.75,
};

let cachedFontFiles: string[] | null = null;

function discoverFontFiles(): string[] {
  if (cachedFontFiles) return cachedFontFiles;
  const candidates = [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf',
    '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Regular.ttf',
    '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Medium.ttf',
    '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-SemiBold.ttf',
    '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Bold.ttf',
    '/app/asterctl-fonts/DejaVuSans.ttf',
    '/app/asterctl-fonts/JetBrainsMono-Regular.ttf',
  ];
  const found: string[] = [];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) found.push(p);
    } catch {
      // ignore
    }
  }
  cachedFontFiles = found;
  return found;
}

interface CachedImageMedia {
  mtimeMs: number;
  frames: string[];
  delaysMs: number[];
  totalDurationMs: number;
}

const MAX_ANIMATED_GIF_FRAMES = 120;
const imageMediaCache = new Map<string, CachedImageMedia>();

function downscaleRgbaNearest(
  src: Uint8Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8Array {
  const dst = new Uint8Array(dstW * dstH * 4);
  for (let dy = 0; dy < dstH; dy++) {
    const sy = Math.min(srcH - 1, Math.floor((dy * srcH) / dstH));
    const dstRow = dy * dstW * 4;
    const srcRow = sy * srcW * 4;
    for (let dx = 0; dx < dstW; dx++) {
      const sx = Math.min(srcW - 1, Math.floor((dx * srcW) / dstW));
      const si = srcRow + sx * 4;
      const di = dstRow + dx * 4;
      dst[di] = src[si];
      dst[di + 1] = src[si + 1];
      dst[di + 2] = src[si + 2];
      dst[di + 3] = src[si + 3];
    }
  }
  return dst;
}

export function decodeGifToPngFrames(
  gifBuffer: Uint8Array,
  maxFrames = MAX_ANIMATED_GIF_FRAMES
): {frames: string[]; delaysMs: number[]; totalDurationMs: number} | null {
  try {
    const reader = new GifReader(gifBuffer);
    const frameCount = Math.min(maxFrames, reader.numFrames());
    if (frameCount <= 0) return null;

    const w = reader.width;
    const h = reader.height;
    if (w <= 0 || h <= 0 || w * h > 4_000_000) return null;

    // Pre-downscale oversized animated GIFs once at load time so resvg stays fast at 10-15 FPS
    const scaleDown =
      w > LCD_W || h > LCD_H ? Math.min(LCD_W / w, LCD_H / h) : 1;
    const outW = scaleDown < 1 ? Math.max(1, Math.round(w * scaleDown)) : w;
    const outH = scaleDown < 1 ? Math.max(1, Math.round(h * scaleDown)) : h;

    const pixelBytes = w * h * 4;
    let composite = new Uint8Array(pixelBytes);
    let prevSnapshot = new Uint8Array(pixelBytes);
    const frames: string[] = [];
    const delaysMs: number[] = [];
    let totalDurationMs = 0;

    for (let i = 0; i < frameCount; i++) {
      const info = reader.frameInfo(i);
      if (info.disposal === 3) {
        prevSnapshot = new Uint8Array(composite);
      }

      const frameRgba = new Uint8Array(composite);
      reader.decodeAndBlitFrameRGBA(i, frameRgba);

      const encodedPixels =
        outW !== w || outH !== h
          ? downscaleRgbaNearest(frameRgba, w, h, outW, outH)
          : frameRgba;
      const pngBuf = encodePngRgba(encodedPixels, outW, outH);
      frames.push(`data:image/png;base64,${pngBuf.toString('base64')}`);

      const rawDelayMs = (info.delay || 0) * 10;
      const delayMs = Math.max(30, rawDelayMs < 20 ? 100 : rawDelayMs);
      delaysMs.push(delayMs);
      totalDurationMs += delayMs;

      if (info.disposal === 2) {
        const nextComposite = new Uint8Array(frameRgba);
        const startY = Math.max(0, info.y);
        const endY = Math.min(h, info.y + info.height);
        const startX = Math.max(0, info.x);
        const endX = Math.min(w, info.x + info.width);
        for (let py = startY; py < endY; py++) {
          const rowBase = py * w * 4;
          for (let px = startX; px < endX; px++) {
            const p = rowBase + px * 4;
            nextComposite[p] = 0;
            nextComposite[p + 1] = 0;
            nextComposite[p + 2] = 0;
            nextComposite[p + 3] = 0;
          }
        }
        composite = nextComposite;
      } else if (info.disposal === 3) {
        composite = prevSnapshot;
      } else {
        composite = frameRgba;
      }
    }

    return {
      frames,
      delaysMs,
      totalDurationMs: Math.max(100, totalDurationMs),
    };
  } catch {
    return null;
  }
}

function pickAnimatedFrame(cached: CachedImageMedia, now: Date): string {
  if (cached.frames.length <= 1) return cached.frames[0] || '';
  const elapsed = now.getTime() % Math.max(1, cached.totalDurationMs);
  let acc = 0;
  for (let i = 0; i < cached.frames.length; i++) {
    acc += cached.delaysMs[i] ?? 100;
    if (elapsed < acc) return cached.frames[i];
  }
  return cached.frames[cached.frames.length - 1];
}

export function resolveDiskPathForMediaUrl(rawUrl?: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const url = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;

  const cwd = process.cwd();
  if (url.startsWith('/uploads/')) {
    const uploadsRoot = path.resolve(cwd, 'data', 'uploads');
    const candidate = path.resolve(uploadsRoot, path.basename(url.split('?')[0]));
    if (candidate.startsWith(uploadsRoot + path.sep)) return candidate;
  } else if (url.startsWith('/src/assets/images/')) {
    const baseName = path.basename(url.split('?')[0]);
    // 1. Source assets (dev / local repo)
    const assetsRoot = path.resolve(cwd, 'src', 'assets', 'images');
    const srcCandidate = path.resolve(assetsRoot, baseName);
    if (srcCandidate.startsWith(assetsRoot + path.sep) && fs.existsSync(srcCandidate)) {
      return srcCandidate;
    }
    // 2. Built Vite copy under dist/src/assets/images (production & Docker runtime)
    const distSrcAssetsRoot = path.resolve(cwd, 'dist', 'src', 'assets', 'images');
    const distSrcCandidate = path.resolve(distSrcAssetsRoot, baseName);
    if (distSrcCandidate.startsWith(distSrcAssetsRoot + path.sep) && fs.existsSync(distSrcCandidate)) {
      return distSrcCandidate;
    }
    // 3. Vite hashed assets fallback under dist/assets
    const distAssetsRoot = path.resolve(cwd, 'dist', 'assets');
    if (fs.existsSync(distAssetsRoot)) {
      const parsed = path.parse(baseName);
      try {
        const matched = fs
          .readdirSync(distAssetsRoot)
          .find(
            (f) => f === baseName || (f.startsWith(`${parsed.name}-`) && f.endsWith(parsed.ext))
          );
        if (matched) {
          const distCandidate = path.resolve(distAssetsRoot, matched);
          if (distCandidate.startsWith(distAssetsRoot + path.sep)) return distCandidate;
        }
      } catch {
        // ignore
      }
    }
  } else if (url.startsWith('/assets/')) {
    const baseName = path.basename(url.split('?')[0]);
    const distAssetsRoot = path.resolve(cwd, 'dist', 'assets');
    const candidate = path.resolve(distAssetsRoot, baseName);
    if (candidate.startsWith(distAssetsRoot + path.sep) && fs.existsSync(candidate)) {
      return candidate;
    }
    const distSrcCandidate = path.resolve(cwd, 'dist', 'src', 'assets', 'images', baseName);
    if (fs.existsSync(distSrcCandidate)) return distSrcCandidate;
  }
  return null;
}

function loadMediaEntry(diskPath: string): CachedImageMedia | null {
  try {
    const st = fs.statSync(diskPath);
    if (!st.isFile() || st.size <= 0 || st.size > 16 * 1024 * 1024) return null;

    const cached = imageMediaCache.get(diskPath);
    if (cached && cached.mtimeMs === st.mtimeMs) return cached;

    const ext = path.extname(diskPath).toLowerCase();
    const mime =
      ext === '.png'
        ? 'image/png'
        : ext === '.jpg' || ext === '.jpeg'
          ? 'image/jpeg'
          : ext === '.webp'
            ? 'image/webp'
            : ext === '.gif'
              ? 'image/gif'
              : ext === '.avif'
                ? 'image/avif'
                : null;
    if (!mime) return null;

    const fileBuf = fs.readFileSync(diskPath);
    let entry: CachedImageMedia;
    if (ext === '.gif') {
      const decoded = decodeGifToPngFrames(fileBuf);
      if (decoded && decoded.frames.length > 0) {
        entry = {mtimeMs: st.mtimeMs, ...decoded};
      } else {
        entry = {
          mtimeMs: st.mtimeMs,
          frames: [`data:image/gif;base64,${fileBuf.toString('base64')}`],
          delaysMs: [100],
          totalDurationMs: 100,
        };
      }
    } else {
      entry = {
        mtimeMs: st.mtimeMs,
        frames: [`data:${mime};base64,${fileBuf.toString('base64')}`],
        delaysMs: [100],
        totalDurationMs: 100,
      };
    }

    if (imageMediaCache.size > 48) imageMediaCache.clear();
    imageMediaCache.set(diskPath, entry);
    return entry;
  } catch {
    return null;
  }
}

export function resolveLocalImageDataUri(rawUrl?: string, now = new Date()): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const url = rawUrl.trim();
  if (!url) return null;

  if (/^data:image\/gif;base64,[a-z0-9+/=\s]+$/i.test(url)) {
    const cached = imageMediaCache.get(url);
    if (cached) return pickAnimatedFrame(cached, now);
    try {
      const b64 = url.split(',')[1]?.replace(/\s+/g, '') || '';
      const decoded = decodeGifToPngFrames(Buffer.from(b64, 'base64'));
      if (decoded && decoded.frames.length > 0) {
        const entry: CachedImageMedia = {mtimeMs: 0, ...decoded};
        if (imageMediaCache.size > 48) imageMediaCache.clear();
        imageMediaCache.set(url, entry);
        return pickAnimatedFrame(entry, now);
      }
    } catch {
      // fall through to raw gif data URI
    }
    return url;
  }

  // Allow safe raster data URIs directly (explicitly block SVG data URIs)
  if (/^data:image\/(png|jpeg|jpg|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(url)) {
    return url;
  }

  const diskPath = resolveDiskPathForMediaUrl(url);
  if (!diskPath) return null;
  const entry = loadMediaEntry(diskPath);
  if (!entry) return null;
  return pickAnimatedFrame(entry, now);
}

export function getScreenMinGifDelayMs(
  screen?: LcdScreen | null,
  dockerIcons?: Record<string, string>
): number | null {
  if (!screen) return null;
  const urls: string[] = [];
  if (screen.backgroundType === 'image' && screen.backgroundImage) {
    urls.push(screen.backgroundImage);
  }
  for (const w of screen.widgets) {
    if (w.imageUrl) urls.push(w.imageUrl);
    if (w.bgImageUrl) urls.push(w.bgImageUrl);
  }
  if (dockerIcons) {
    for (const val of Object.values(dockerIcons)) {
      if (val) urls.push(val);
    }
  }
  let minDelay: number | null = null;
  for (const u of urls) {
    const clean = u.trim();
    if (!clean) continue;
    if (/\.gif(\?|$)/i.test(clean) || /^data:image\/gif;base64,/i.test(clean)) {
      if (/^data:image\/gif;base64,/i.test(clean)) {
        const cached = imageMediaCache.get(clean);
        if (cached) {
          if (cached.frames.length > 1) {
            const d = Math.min(...cached.delaysMs);
            minDelay = minDelay === null ? d : Math.min(minDelay, d);
          }
        } else {
          minDelay = minDelay === null ? 100 : Math.min(minDelay, 100);
        }
        continue;
      }
      const diskPath = resolveDiskPathForMediaUrl(clean);
      if (diskPath) {
        const entry = loadMediaEntry(diskPath);
        if (entry && entry.frames.length > 1) {
          const d = Math.min(...entry.delaysMs);
          minDelay = minDelay === null ? d : Math.min(minDelay, d);
        }
      } else {
        minDelay = minDelay === null ? 100 : Math.min(minDelay, 100);
      }
    }
  }
  return minDelay;
}

export function screenHasAnimatedGif(
  screen?: LcdScreen | null,
  dockerIcons?: Record<string, string>
): boolean {
  return getScreenMinGifDelayMs(screen, dockerIcons) !== null;
}

function escapeXml(raw: string | number | null | undefined): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeColor(raw: string | undefined, fallback = '#0F1520'): string {
  const val = (raw || '').trim();
  if (/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3}|[0-9a-fA-F]{5})?$/.test(val)) return val;
  if (/^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(\s*,\s*[\d.]+)?\s*\)$/i.test(val)) return val;
  return fallback;
}

function formatBytesCompact(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  return `${(bytes / Math.pow(k, i)).toFixed(decimals)} ${sizes[i]}`;
}

function formatUptimeShort(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d}d ${h}h ${m}m` : `${h}h ${m}m`;
}

function fontForOption(option?: FontFamilyOption): string {
  if (option === 'display' || option === 'sans') {
    return 'DejaVu Sans, sans-serif';
  }
  return 'JetBrains Mono, DejaVu Sans Mono, monospace';
}

function resolveTemplateText(template: string, exposedEntities: ExposedEntity[]): string {
  return template.replace(/\{\{([^}]+)\}\}/g, (_match, rawKey: string) => {
    const cleanKey = rawKey.trim();
    if (cleanKey.startsWith('tag:')) {
      const id = cleanKey.slice(4).trim();
      const found = exposedEntities.find((e) => e.id === id);
      return found ? found.tag : id;
    }
    const found = exposedEntities.find((e) => e.id === cleanKey);
    if (!found) return cleanKey;
    return `${found.rawValue}${found.unit ? found.unit : ''}`;
  });
}

function isVideoMedia(url?: string, mediaType?: 'image' | 'video'): boolean {
  if (mediaType === 'video') return true;
  if (!url) return false;
  return /\.(mp4|webm)(\?|$)/i.test(url) || url.startsWith('data:video/');
}

function truncateChars(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= 1) return text.slice(0, maxChars);
  return `${text.slice(0, maxChars - 1)}…`;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number): {x: number; y: number} {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const clampedEnd = Math.min(startDeg + 359.6, endDeg);
  const start = polarToCartesian(cx, cy, r, clampedEnd);
  const end = polarToCartesian(cx, cy, r, startDeg);
  const largeArcFlag = clampedEnd - startDeg <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function renderLineAreaSeriesSvg(params: {
  x: number;
  y: number;
  w: number;
  h: number;
  seriesList: Array<{name: string; color: string; data: number[]}>;
  isArea: boolean;
  isSmooth: boolean;
  unit: string;
  textColor: string;
  uid: string;
  fontScale?: number;
  yMinOverride?: number;
  yMaxOverride?: number;
}): string {
  const {x, y, w, h, seriesList, isArea, isSmooth, unit, textColor, uid} = params;
  if (w < 24 || h < 24) return '';

  const fScale = Math.max(0.75, Math.min(1.35, params.fontScale ?? 1));
  const labelSize = Number((11.5 * fScale).toFixed(1));
  const legendSize = Number((11.5 * fScale).toFixed(1));

  const nonEmpty = seriesList.filter((s) => s.data.length > 0);
  if (nonEmpty.length === 0) {
    return `<text x="${x + w / 2}" y="${y + h / 2 + 5}" text-anchor="middle" font-size="${Math.round(13 * fScale)}" fill="#94A3B8">Collecting telemetry…</text>`;
  }

  const allVals = nonEmpty.flatMap((s) => s.data);
  let minV = params.yMinOverride !== undefined ? params.yMinOverride : Math.min(...allVals);
  let maxV = params.yMaxOverride !== undefined ? params.yMaxOverride : Math.max(...allVals);
  if (minV === maxV) {
    minV = Math.max(0, minV - 5);
    maxV = maxV + 5;
  }
  const span = Math.max(0.001, maxV - minV);

  const legendH = nonEmpty.length > 1 ? Math.round(18 * fScale) : 0;
  const padLeft = Math.round(36 * fScale);
  const padRight = 8;
  const padTop = 8 + legendH;
  const padBottom = 10;
  const plotX = x + padLeft;
  const plotY = y + padTop;
  const plotW = Math.max(16, w - padLeft - padRight);
  const plotH = Math.max(16, h - padTop - padBottom);

  const parts: string[] = [];

  // Legend
  if (nonEmpty.length > 1) {
    let lx = x + w - 4;
    for (let i = nonEmpty.length - 1; i >= 0; i--) {
      const s = nonEmpty[i];
      const lbl = truncateChars(s.name, 14);
      const estW = lbl.length * (legendSize * 0.62) + 18;
      lx -= estW;
      if (lx < x + 4) break;
      parts.push(`<circle cx="${lx + 5}" cy="${y + 9}" r="4" fill="${safeColor(s.color)}" />`);
      parts.push(
        `<text x="${lx + 13}" y="${y + 13}" font-size="${legendSize}" fill="${textColor}" fill-opacity="0.86">${escapeXml(lbl)}</text>`
      );
    }
  }

  // Horizontal dashed gridlines & Y labels
  for (let g = 0; g <= 2; g++) {
    const frac = g / 2;
    const gy = plotY + frac * plotH;
    const valAtLine = Math.round(maxV - frac * span);
    parts.push(
      `<line x1="${plotX}" y1="${gy.toFixed(1)}" x2="${plotX + plotW}" y2="${gy.toFixed(1)}" stroke="#94A3B8" stroke-opacity="0.22" stroke-dasharray="3 3" stroke-width="1.2" />`
    );
    parts.push(
      `<text x="${plotX - 5}" y="${(gy + 4).toFixed(1)}" text-anchor="end" font-size="${labelSize}" fill="#94A3B8">${escapeXml(
        `${valAtLine}${unit}`
      )}</text>`
    );
  }

  nonEmpty.forEach((s, idx) => {
    const ptsRaw = s.data.length === 1 ? [s.data[0], s.data[0]] : s.data;
    const pts = ptsRaw.map((v, i) => {
      const px = plotX + (i / Math.max(1, ptsRaw.length - 1)) * plotW;
      const py = plotY + plotH - ((v - minV) / span) * plotH;
      return {x: px, y: Math.max(plotY, Math.min(plotY + plotH, py))};
    });

    let lineD = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    if (isSmooth && pts.length > 2) {
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const midX = ((p0.x + p1.x) / 2).toFixed(1);
        lineD += ` C ${midX} ${p0.y.toFixed(1)}, ${midX} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
      }
    } else {
      for (let i = 1; i < pts.length; i++) {
        lineD += ` L ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)}`;
      }
    }

    const col = safeColor(s.color, '#F59E0B');
    if (isArea) {
      const gradId = `grad-${uid}-${idx}`;
      parts.push(
        `<defs><linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${col}" stop-opacity="0.4" /><stop offset="100%" stop-color="${col}" stop-opacity="0.04" /></linearGradient></defs>`
      );
      const areaD = `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${(plotY + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(plotY + plotH).toFixed(1)} Z`;
      parts.push(`<path d="${areaD}" fill="url(#${gradId})" />`);
    }
    parts.push(`<path d="${lineD}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />`);
  });

  return parts.join('');
}

function renderWidgetSvg(params: {
  w: ScreenWidget;
  telemetry: TelemetrySnapshot;
  haEntities: HomeAssistantEntity[];
  exposedEntities: ExposedEntity[];
  dockerIcons: Record<string, string>;
  index: number;
  now: Date;
}): string {
  const {w, telemetry, haEntities, exposedEntities, dockerIcons, index, now} = params;
  const uid = `w${index}`;
  const accent = safeColor(w.accentColor, '#F59E0B');
  const textCol = safeColor(w.textColor, '#F8FAFC');
  const bgCol = safeColor(w.bgColor, '#0D131D');
  const bgOpacity = Math.max(0, Math.min(1, w.bgOpacity ?? 0.78));
  const borderOpacity = Math.max(0, Math.min(1, w.borderOpacity ?? 0.25));
  const fontFamily = fontForOption(w.fontFamily);
  const fontPresetScale = FONT_SIZE_MULTIPLIER[w.fontSizePreset ?? 'md'] ?? 1;
  const scale = Math.max(0.5, Math.min(2.5, (w.fontScale || 1) * fontPresetScale));

  if (w.type === 'divider') {
    const cy = w.y + w.h / 2;
    return `<line x1="${w.x + 4}" y1="${cy}" x2="${w.x + w.w - 4}" y2="${cy}" stroke="${accent}" stroke-opacity="0.65" stroke-width="1.2" />`;
  }

  const clipId = `clip-${uid}`;
  const parts: string[] = [
    `<defs><clipPath id="${clipId}"><rect x="${w.x}" y="${w.y}" width="${w.w}" height="${w.h}" rx="4" ry="4" /></clipPath></defs>`,
    `<g font-family="${fontFamily}" clip-path="url(#${clipId})">`,
  ];

  const bgImageData = resolveLocalImageDataUri(w.bgImageUrl, now);
  if (bgImageData) {
    const par = w.bgImageFit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice';
    const bgImgOp = Math.max(0, Math.min(1, w.bgImageOpacity ?? 1));
    parts.push(
      `<image href="${bgImageData}" x="${w.x}" y="${w.y}" width="${w.w}" height="${w.h}" preserveAspectRatio="${par}" opacity="${bgImgOp}" />`
    );
  }

  if (w.type === 'image_layer') {
    parts.push(
      `<rect x="${w.x}" y="${w.y}" width="${w.w}" height="${w.h}" rx="4" ry="4" fill="${bgCol}" fill-opacity="${bgOpacity}" />`
    );
    if (isVideoMedia(w.imageUrl, w.mediaType)) {
      parts.push(
        `<text x="${w.x + w.w / 2}" y="${w.y + w.h / 2 - 4}" text-anchor="middle" font-size="11" font-weight="600" fill="${accent}">VIDEO LAYER</text>`
      );
      parts.push(
        `<text x="${w.x + w.w / 2}" y="${w.y + w.h / 2 + 13}" text-anchor="middle" font-size="10" fill="#94A3B8">${escapeXml(
          truncateChars(w.title || 'Looping Media', 24)
        )}</text>`
      );
    } else {
      const layerData = resolveLocalImageDataUri(w.imageUrl, now);
      if (layerData) {
        const par = w.imageFit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice';
        parts.push(
          `<image href="${layerData}" x="${w.x}" y="${w.y}" width="${w.w}" height="${w.h}" preserveAspectRatio="${par}" />`
        );
      } else {
        parts.push(
          `<text x="${w.x + w.w / 2}" y="${w.y + w.h / 2 + 4}" text-anchor="middle" font-size="11" fill="#94A3B8">No image selected</text>`
        );
      }
    }
    parts.push(
      `<rect x="${w.x + 0.5}" y="${w.y + 0.5}" width="${Math.max(0, w.w - 1)}" height="${Math.max(
        0,
        w.h - 1
      )}" rx="4" ry="4" fill="none" stroke="#94A3B8" stroke-opacity="${borderOpacity}" stroke-width="1" />`
    );
    parts.push('</g>');
    return parts.join('');
  }

  // Card background & border
  parts.push(
    `<rect x="${w.x}" y="${w.y}" width="${w.w}" height="${w.h}" rx="4" ry="4" fill="${bgCol}" fill-opacity="${bgOpacity}" stroke="#94A3B8" stroke-opacity="${borderOpacity}" stroke-width="1" />`
  );

  if (w.type === 'custom_text') {
    const renderedText = resolveTemplateText(w.customText || w.title, exposedEntities);
    const fsPx = Math.round(18 * scale);
    parts.push(
      `<text x="${w.x + 14}" y="${w.y + w.h / 2 + fsPx * 0.36}" font-size="${fsPx}" font-weight="600" fill="${textCol}">${escapeXml(
        truncateChars(renderedText, Math.max(6, Math.floor((w.w - 28) / (fsPx * 0.62))))
      )}</text>`
    );
    parts.push('</g>');
    return parts.join('');
  }

  if (w.type === 'custom_html') {
    const resolved = resolveTemplateText(w.htmlCode || w.title, exposedEntities)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(div|p|li|tr|h\d)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[ \t]+/g, ' ');
    const lines = resolved
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 5);
    const bodyLines = lines.length > 0 ? lines : [w.title];
    const htmlScale = Math.min(1.4, scale);
    bodyLines.forEach((line, idx) => {
      const ly = w.y + 26 + idx * Math.round(24 * htmlScale);
      if (ly > w.y + w.h - 8) return;
      const isHighlight = idx === 1;
      const fs = Math.round((isHighlight ? 22 : 14) * htmlScale);
      parts.push(
        `<text x="${w.x + 14}" y="${ly}" font-size="${fs}" font-weight="${
          isHighlight ? 700 : 500
        }" fill="${isHighlight ? accent : textCol}">${escapeXml(truncateChars(line, Math.max(10, Math.floor((w.w - 28) / (fs * 0.62)))))}</text>`
      );
    });
    parts.push('</g>');
    return parts.join('');
  }

  const boundEntity = exposedEntities.find((e) => e.id === w.entityId);
  const boundIds =
    w.entityIds && w.entityIds.length > 0 ? w.entityIds : w.entityId ? [w.entityId] : [];
  const boundEntities = boundIds
    .map((id) => exposedEntities.find((e) => e.id === id))
    .filter((e): e is ExposedEntity => Boolean(e));

  const displayTitle =
    boundEntity && w.type === 'entity_number' ? w.title || boundEntity.tag : w.title;

  const uiScale = Math.min(1.35, scale);
  const titleSize = Number((13.5 * Math.min(1.3, scale)).toFixed(1));
  const titleY = Math.round(w.y + 11 + titleSize * 0.85);
  const dotY = Math.round(w.y + 11 + titleSize * 0.45);

  // Header row + accent indicator dot
  parts.push(
    `<text x="${w.x + 12}" y="${titleY}" font-size="${titleSize}" font-weight="600" fill="${textCol}" fill-opacity="0.8">${escapeXml(
      truncateChars(displayTitle, Math.max(6, Math.floor((w.w - 38) / (titleSize * 0.62))))
    )}</text>`
  );
  parts.push(`<circle cx="${w.x + w.w - 14}" cy="${dotY}" r="4" fill="${accent}" />`);

  const headerBottom = titleY + 10;
  const bodyX = w.x + 12;
  const bodyY = headerBottom;
  const bodyW = Math.max(24, w.w - 24);
  const bodyH = Math.max(20, w.y + w.h - headerBottom - 10);

  if (w.type === 'entity_number') {
    const valStr = boundEntity ? String(boundEntity.rawValue) : '—';
    const unitStr = boundEntity?.unit ?? '';
    const tagStr = boundEntity?.tag ?? w.entityId ?? 'Unbound';
    const subSize = Math.round(13 * uiScale);
    const availH = Math.max(24, bodyH - subSize - 6);
    const baseNum = Math.max(28, Math.min(54, availH * 0.72));
    const charUnits = Math.max(1.5, valStr.length + (unitStr ? unitStr.length * 0.62 + 0.5 : 0));
    const maxFitW = bodyW / (charUnits * 0.64);
    const numSize = Math.round(Math.max(22, Math.min(baseNum * uiScale, maxFitW)));
    const centerY = bodyY + availH * 0.54 + numSize * 0.34;
    parts.push(
      `<text x="${bodyX}" y="${centerY.toFixed(1)}" font-size="${numSize}" font-weight="700" fill="${accent}">${escapeXml(
        valStr
      )}${
        unitStr
          ? `<tspan font-size="${Math.round(numSize * 0.55)}" font-weight="600" fill="${accent}" fill-opacity="0.88"> ${escapeXml(
              unitStr
            )}</tspan>`
          : ''
      }</text>`
    );
    parts.push(
      `<text x="${bodyX}" y="${w.y + w.h - 11}" font-size="${subSize}" fill="${textCol}" fill-opacity="0.68">${escapeXml(
        truncateChars(tagStr, Math.max(8, Math.floor(bodyW / (subSize * 0.62))))
      )}</text>`
    );
  } else if (w.type === 'entity_list') {
    const itemSize = Math.round(Math.max(12.5, Math.min(16, bodyH * 0.145)) * Math.min(1.25, scale));
    const rowStep = Math.round(itemSize * 1.58);
    const maxRows = Math.min(w.maxItems ?? 5, Math.max(1, Math.floor((bodyH + 2) / rowStep)));
    if (boundEntities.length === 0) {
      parts.push(
        `<text x="${bodyX}" y="${bodyY + itemSize + 4}" font-size="${itemSize}" fill="${textCol}" fill-opacity="0.6">No bound entities</text>`
      );
    } else {
      const rows = boundEntities.slice(0, maxRows);
      const startY = bodyY + itemSize + Math.max(0, Math.floor((bodyH - rows.length * rowStep) / 2));
      rows.forEach((ent, idx) => {
        const ry = startY + idx * rowStep;
        const valText = `${ent.rawValue}${ent.unit ? ent.unit : ''}`;
        const valWReserve = valText.length * (itemSize * 0.66) + 12;
        parts.push(
          `<text x="${bodyX}" y="${ry}" font-size="${itemSize}" fill="${textCol}" fill-opacity="0.88">${escapeXml(
            truncateChars(ent.tag, Math.max(6, Math.floor((bodyW - valWReserve) / (itemSize * 0.62))))
          )}</text>`
        );
        parts.push(
          `<text x="${w.x + w.w - 12}" y="${ry}" text-anchor="end" font-size="${itemSize}" font-weight="700" fill="${accent}">${escapeXml(
            valText
          )}</text>`
        );
      });
    }
  } else if (w.type === 'clock') {
    const timeStr = now.toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const dateStr = now.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
    const footerSize = Math.round(13 * uiScale);
    const availH = Math.max(28, bodyH - footerSize - 8);
    const maxByWidth = bodyW / 4.95;
    const maxByHeight = availH * 0.78;
    const clockSize = Math.round(Math.max(26, Math.min(maxByWidth, Math.min(80, maxByHeight * uiScale))));
    const clockY = bodyY + availH * 0.52 + clockSize * 0.34;
    parts.push(
      `<text x="${bodyX}" y="${clockY.toFixed(1)}" font-size="${clockSize}" font-weight="700" fill="${textCol}">${escapeXml(
        timeStr
      )}</text>`
    );
    parts.push(
      `<text x="${bodyX}" y="${w.y + w.h - 11}" font-size="${footerSize}" fill="${textCol}" fill-opacity="0.74">${escapeXml(
        dateStr
      )}</text>`
    );
    parts.push(
      `<text x="${w.x + w.w - 12}" y="${w.y + w.h - 11}" text-anchor="end" font-size="${footerSize}" fill="${textCol}" fill-opacity="0.74">UP ${escapeXml(
        formatUptimeShort(telemetry.system.uptimeSeconds)
      )}</text>`
    );
  } else if (w.type === 'cpu_load') {
    const cpuPct = Math.max(0, Math.min(100, telemetry.system.cpuPercent));
    const heroSize = Math.round(Math.max(26, Math.min(44, bodyH * 0.42)) * uiScale);
    const metaSize = Math.round(14 * uiScale);
    const footerSize = Math.round(13 * uiScale);
    const topY = bodyY + heroSize * 0.9;
    parts.push(
      `<text x="${bodyX}" y="${topY.toFixed(1)}" font-size="${heroSize}" font-weight="700" fill="${accent}">${cpuPct}%</text>`
    );
    parts.push(
      `<text x="${w.x + w.w - 12}" y="${(topY - 2).toFixed(1)}" text-anchor="end" font-size="${metaSize}" fill="${textCol}" fill-opacity="0.86">${telemetry.system.cpuTempC}°C · ${telemetry.system.cpuPowerW}W</text>`
    );
    const barY = Math.round(topY + Math.max(10, (w.y + w.h - footerSize - 22 - topY) * 0.45));
    parts.push(`<rect x="${bodyX}" y="${barY}" width="${bodyW}" height="10" rx="3" fill="#1E293B" />`);
    parts.push(
      `<rect x="${bodyX}" y="${barY}" width="${Math.round((cpuPct / 100) * bodyW)}" height="10" rx="3" fill="${accent}" />`
    );
    parts.push(
      `<text x="${bodyX}" y="${w.y + w.h - 11}" font-size="${footerSize}" fill="${textCol}" fill-opacity="0.72">LOAD</text>`
    );
    parts.push(
      `<text x="${w.x + w.w - 12}" y="${w.y + w.h - 11}" text-anchor="end" font-size="${footerSize}" fill="${textCol}" fill-opacity="0.72">${escapeXml(
        telemetry.system.loadAvg.join(' / ')
      )}</text>`
    );
  } else if (w.type === 'memory_bar') {
    const total = Math.max(1, telemetry.system.ramTotalBytes);
    const used = telemetry.system.ramUsedBytes;
    const pct = Math.min(100, Math.max(0, Math.round((used / total) * 100)));
    const heroSize = Math.round(Math.max(24, Math.min(40, bodyH * 0.4)) * uiScale);
    const metaSize = Math.round(13.5 * uiScale);
    const footerSize = Math.round(13 * uiScale);
    const topY = bodyY + heroSize * 0.9;
    parts.push(
      `<text x="${bodyX}" y="${topY.toFixed(1)}" font-size="${heroSize}" font-weight="700" fill="${textCol}">${pct}%</text>`
    );
    parts.push(
      `<text x="${w.x + w.w - 12}" y="${(topY - 2).toFixed(1)}" text-anchor="end" font-size="${metaSize}" fill="${textCol}" fill-opacity="0.86">${escapeXml(
        `${formatBytesCompact(used, 1)} / ${formatBytesCompact(total, 0)}`
      )}</text>`
    );
    const barY = Math.round(topY + Math.max(10, (w.y + w.h - footerSize - 22 - topY) * 0.45));
    parts.push(`<rect x="${bodyX}" y="${barY}" width="${bodyW}" height="10" rx="3" fill="#1E293B" />`);
    parts.push(
      `<rect x="${bodyX}" y="${barY}" width="${Math.round((pct / 100) * bodyW)}" height="10" rx="3" fill="${accent}" />`
    );
    parts.push(
      `<text x="${bodyX}" y="${w.y + w.h - 11}" font-size="${footerSize}" fill="${textCol}" fill-opacity="0.72">ARC / Cache</text>`
    );
    parts.push(
      `<text x="${w.x + w.w - 12}" y="${w.y + w.h - 11}" text-anchor="end" font-size="${footerSize}" fill="${textCol}" fill-opacity="0.72">${escapeXml(
        formatBytesCompact(telemetry.system.ramCachedBytes, 1)
      )}</text>`
    );
  } else if (w.type === 'array_status') {
    const total = Math.max(1, telemetry.array.totalBytes);
    const used = telemetry.array.usedBytes;
    const pct = Math.min(100, Math.max(0, Math.round((used / total) * 100)));
    const stateColor = telemetry.array.parityValid ? '#10B981' : '#EF4444';
    const stateSize = Math.round(19 * uiScale);
    const capSize = Math.round(16 * uiScale);
    const footerSize = Math.round(13 * uiScale);
    const topY = bodyY + stateSize + 2;
    parts.push(
      `<text x="${bodyX}" y="${topY}" font-size="${stateSize}" font-weight="700" fill="${stateColor}">${escapeXml(
        telemetry.array.state
      )}</text>`
    );
    parts.push(
      `<text x="${w.x + w.w - 12}" y="${topY}" text-anchor="end" font-size="${capSize}" font-weight="600" fill="${textCol}" fill-opacity="0.9">${escapeXml(
        `${formatBytesCompact(used, 1)} / ${formatBytesCompact(total, 1)}`
      )}</text>`
    );
    const barY = Math.round(topY + Math.max(10, (w.y + w.h - footerSize - 22 - topY) * 0.45));
    parts.push(`<rect x="${bodyX}" y="${barY}" width="${bodyW}" height="11" rx="3" fill="#1E293B" />`);
    parts.push(
      `<rect x="${bodyX}" y="${barY}" width="${Math.round((pct / 100) * bodyW)}" height="11" rx="3" fill="${accent}" />`
    );
    const storageType = telemetry.storageType ?? 'unraid_array';
    const poolCount = telemetry.zfsPools?.length ?? 0;
    const statusSummary =
      storageType === 'zfs_pools'
        ? `ZFS: ${poolCount} ${poolCount === 1 ? 'pool' : 'pools'} · ${telemetry.array.parityValid ? 'Healthy' : 'Degraded'}`
        : storageType === 'linux_volumes'
          ? `Volumes: ${telemetry.array.parityValid ? 'Healthy' : 'Attention'}`
          : `Parity: ${telemetry.array.parityValid ? 'Valid' : 'Degraded'}`;
    parts.push(
      `<text x="${bodyX}" y="${w.y + w.h - 11}" font-size="${footerSize}" fill="${textCol}" fill-opacity="0.74">${escapeXml(
        statusSummary
      )}</text>`
    );
    parts.push(
      `<text x="${w.x + w.w - 12}" y="${w.y + w.h - 11}" text-anchor="end" font-size="${footerSize}" fill="${textCol}" fill-opacity="0.74">Free: ${escapeXml(
        formatBytesCompact(telemetry.array.freeBytes, 1)
      )}</text>`
    );
  } else if (w.type === 'docker_list') {
    const running = telemetry.containers.filter((c) => c.state === 'running');
    const itemSize = Math.round(14 * Math.min(1.25, scale));
    const statSize = Math.round(13 * Math.min(1.25, scale));
    const rowStep = Math.round(itemSize * 1.85);
    const iconSize = Math.round(itemSize * 1.28);
    const maxRows = Math.min(w.maxItems ?? 5, Math.max(1, Math.floor((bodyH + 2) / rowStep)));
    if (running.length === 0) {
      parts.push(
        `<text x="${bodyX}" y="${bodyY + 20}" font-size="${itemSize}" fill="${textCol}" fill-opacity="0.6">No running containers</text>`
      );
    } else {
      running.slice(0, maxRows).forEach((c, idx) => {
        const ry = bodyY + itemSize + 4 + idx * rowStep;
        const iconData =
          resolveLocalImageDataUri(dockerIcons[c.name], now) ??
          resolveAppIconDataUri(c.name, c.image);
        const iconY = ry - iconSize + 3;
        if (iconData) {
          parts.push(
            `<image href="${iconData}" x="${bodyX}" y="${iconY}" width="${iconSize}" height="${iconSize}" preserveAspectRatio="xMidYMid slice" />`
          );
        } else {
          parts.push(
            `<rect x="${bodyX}" y="${iconY}" width="${iconSize}" height="${iconSize}" rx="3" fill="#94A3B8" fill-opacity="0.2" />`
          );
          parts.push(
            `<text x="${bodyX + iconSize / 2}" y="${ry - 1}" text-anchor="middle" font-size="${Math.round(iconSize * 0.5)}" font-weight="700" fill="${accent}">${escapeXml(
              c.name.slice(0, 2).toUpperCase()
            )}</text>`
          );
        }
        const statStr = `${c.cpuPercent.toFixed(1)}% · ${c.memUsedMB}M`;
        const statReserve = statStr.length * (statSize * 0.64) + iconSize + 18;
        parts.push(
          `<text x="${bodyX + iconSize + 8}" y="${ry}" font-size="${itemSize}" fill="${textCol}" fill-opacity="0.95">${escapeXml(
            truncateChars(c.name, Math.max(6, Math.floor((bodyW - statReserve) / (itemSize * 0.62))))
          )}</text>`
        );
        parts.push(
          `<text x="${w.x + w.w - 12}" y="${ry}" text-anchor="end" font-size="${statSize}" fill="${textCol}" fill-opacity="0.74">${statStr}</text>`
        );
      });
    }
  } else if (w.type === 'vm_list') {
    const vms = telemetry.vms ?? [];
    const itemSize = Math.round(14 * Math.min(1.25, scale));
    const statSize = Math.round(12.5 * Math.min(1.25, scale));
    const rowStep = Math.round(itemSize * 1.85);
    const maxRows = Math.min(w.maxItems ?? 5, Math.max(1, Math.floor((bodyH + 2) / rowStep)));
    if (vms.length === 0) {
      parts.push(
        `<text x="${bodyX}" y="${bodyY + 20}" font-size="${itemSize}" fill="${textCol}" fill-opacity="0.6">No virtual machines found</text>`
      );
    } else {
      vms.slice(0, maxRows).forEach((vm, idx) => {
        const ry = bodyY + itemSize + 4 + idx * rowStep;
        const badgeW = Math.round(itemSize * 2.9);
        const badgeH = Math.round(itemSize * 1.15);
        const badgeY = ry - badgeH + 3;
        const badgeCol =
          vm.state === 'running' ? '#10B981' : vm.state === 'paused' ? '#F59E0B' : '#64748B';
        const stateText =
          vm.state === 'running' ? 'RUN' : vm.state === 'paused' ? 'PAUSE' : 'OFF';
        parts.push(
          `<rect x="${bodyX}" y="${badgeY}" width="${badgeW}" height="${badgeH}" rx="3" fill="${badgeCol}" fill-opacity="0.22" />`
        );
        parts.push(
          `<text x="${bodyX + badgeW / 2}" y="${ry - 1}" text-anchor="middle" font-size="${Math.round(
            itemSize * 0.68
          )}" font-weight="700" fill="${badgeCol}">${stateText}</text>`
        );
        const ramText =
          vm.memoryMB >= 1024
            ? `${(vm.memoryMB / 1024).toFixed(vm.memoryMB % 1024 === 0 ? 0 : 1)}G`
            : `${vm.memoryMB}M`;
        const rightStr =
          vm.state === 'running'
            ? `${vm.vcpus}c · ${ramText} · ${vm.cpuPercent.toFixed(0)}%`
            : `${vm.vcpus}c · ${ramText}`;
        const reserve = rightStr.length * (statSize * 0.62) + badgeW + 18;
        parts.push(
          `<text x="${bodyX + badgeW + 8}" y="${ry}" font-size="${itemSize}" fill="${textCol}" fill-opacity="0.95">${escapeXml(
            truncateChars(vm.name, Math.max(6, Math.floor((bodyW - reserve) / (itemSize * 0.62))))
          )}</text>`
        );
        parts.push(
          `<text x="${w.x + w.w - 12}" y="${ry}" text-anchor="end" font-size="${statSize}" fill="${textCol}" fill-opacity="0.74">${escapeXml(
            rightStr
          )}</text>`
        );
      });
    }
  } else if (w.type === 'alerts_status') {
    const summary = collectSystemAlerts(telemetry);
    const statusCol =
      summary.errorCount > 0 ? '#EF4444' : summary.totalCount > 0 ? '#F59E0B' : '#10B981';
    const heroSize = Math.round(Math.max(18, Math.min(26, bodyH * 0.22)) * uiScale);
    const itemSize = Math.round(13 * Math.min(1.2, scale));
    const topY = bodyY + heroSize + 2;
    parts.push(
      `<text x="${bodyX}" y="${topY}" font-size="${heroSize}" font-weight="700" fill="${statusCol}">${summary.statusLabel}</text>`
    );
    parts.push(
      `<text x="${w.x + w.w - 12}" y="${topY}" text-anchor="end" font-size="${itemSize}" font-weight="600" fill="${textCol}" fill-opacity="0.82">${summary.errorCount} ERR · ${summary.warningCount} WARN</text>`
    );
    const listTop = topY + 12;
    const rowStep = Math.round(itemSize * 1.65);
    const maxRows = Math.min(w.maxItems ?? 4, Math.max(1, Math.floor((w.y + w.h - 10 - listTop) / rowStep)));
    if (summary.items.length === 0) {
      parts.push(
        `<text x="${bodyX}" y="${listTop + itemSize}" font-size="${itemSize}" fill="#10B981" fill-opacity="0.9">No SMART, pool, thermal, or UPS warnings</text>`
      );
    } else {
      summary.items.slice(0, maxRows).forEach((al, idx) => {
        const ry = listTop + itemSize + idx * rowStep;
        const col = al.severity === 'error' ? '#EF4444' : '#F59E0B';
        parts.push(
          `<circle cx="${bodyX + 4}" cy="${ry - Math.round(itemSize * 0.34)}" r="3.5" fill="${col}" />`
        );
        const rightChars = Math.min(18, al.detail.length);
        const reserve = rightChars * (itemSize * 0.56) + 22;
        parts.push(
          `<text x="${bodyX + 14}" y="${ry}" font-size="${itemSize}" fill="${textCol}" fill-opacity="0.94">${escapeXml(
            truncateChars(al.title, Math.max(8, Math.floor((bodyW - reserve) / (itemSize * 0.62))))
          )}</text>`
        );
        parts.push(
          `<text x="${w.x + w.w - 12}" y="${ry}" text-anchor="end" font-size="${Math.round(
            itemSize * 0.9
          )}" fill="${col}">${escapeXml(truncateChars(al.detail, 20))}</text>`
        );
      });
    }
  } else if (w.type === 'active_tasks') {
    const itemSize = Math.round(13.5 * Math.min(1.25, scale));
    const rowStep = Math.round(itemSize * 2.15);
    const maxRows = Math.min(w.maxItems ?? 3, Math.max(1, Math.floor((bodyH + 2) / rowStep)));
    const tasks = telemetry.tasks.slice(0, maxRows);
    if (tasks.length === 0) {
      parts.push(
        `<text x="${bodyX}" y="${bodyY + 20}" font-size="${itemSize}" fill="${textCol}" fill-opacity="0.6">No active tasks</text>`
      );
    } else {
      tasks.forEach((tk, idx) => {
        const ry = bodyY + itemSize + 2 + idx * rowStep;
        const pct = tk.status === 'running' ? tk.progressPercent : tk.status === 'idle' ? 100 : 0;
        const statusStr = tk.status === 'running' ? `${tk.progressPercent}%` : tk.status;
        parts.push(
          `<text x="${bodyX}" y="${ry}" font-size="${itemSize}" fill="${textCol}" fill-opacity="0.92">${escapeXml(
            truncateChars(tk.name, Math.max(8, Math.floor((bodyW - 76) / (itemSize * 0.62))))
          )}</text>`
        );
        parts.push(
          `<text x="${w.x + w.w - 12}" y="${ry}" text-anchor="end" font-size="${itemSize}" font-weight="600" fill="${
            tk.status === 'running' ? accent : '#94A3B8'
          }">${escapeXml(statusStr)}</text>`
        );
        parts.push(`<rect x="${bodyX}" y="${ry + 6}" width="${bodyW}" height="6" rx="3" fill="#1E293B" />`);
        parts.push(
          `<rect x="${bodyX}" y="${ry + 6}" width="${Math.round((Math.min(100, Math.max(0, pct)) / 100) * bodyW)}" height="6" rx="3" fill="${
            tk.status === 'running' ? accent : '#334155'
          }" />`
        );
      });
    }
  } else if (w.type === 'active_users') {
    const itemSize = Math.round(13.5 * Math.min(1.25, scale));
    const rowStep = Math.round(itemSize * 1.7);
    const maxRows = Math.min(w.maxItems ?? 3, Math.max(1, Math.floor((bodyH + 2) / rowStep)));
    const sessions = telemetry.sessions.slice(0, maxRows);
    if (sessions.length === 0) {
      parts.push(
        `<text x="${bodyX}" y="${bodyY + 20}" font-size="${itemSize}" fill="${textCol}" fill-opacity="0.6">No active SMB/SSH sessions</text>`
      );
    } else {
      sessions.forEach((s, idx) => {
        const ry = bodyY + itemSize + 3 + idx * rowStep;
        const rightStr = `${s.protocol} · ${s.throughputMBps.toFixed(1)} MB/s`;
        const reserve = rightStr.length * (itemSize * 0.62) + 12;
        parts.push(
          `<text x="${bodyX}" y="${ry}" font-size="${itemSize}" fill="${textCol}" fill-opacity="0.92">${escapeXml(
            truncateChars(`${s.username}@${s.clientIp}`, Math.max(8, Math.floor((bodyW - reserve) / (itemSize * 0.62))))
          )}</text>`
        );
        parts.push(
          `<text x="${w.x + w.w - 12}" y="${ry}" text-anchor="end" font-size="${Math.round(itemSize * 0.92)}" fill="${textCol}" fill-opacity="0.74">${escapeXml(
            rightStr
          )}</text>`
        );
      });
    }
  } else if (w.type === 'disk_thermals') {
    const itemSize = Math.round(13.5 * Math.min(1.25, scale));
    const rowStep = Math.round(itemSize * 1.7);
    const maxCols = 2;
    const maxRows = Math.max(1, Math.floor((bodyH + 2) / rowStep));
    const disks = telemetry.disks.slice(0, Math.min(w.maxItems ?? 6, maxCols * maxRows));
    const colW = (bodyW - 14) / 2;
    disks.forEach((d, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const dx = bodyX + col * (colW + 14);
      const dy = bodyY + itemSize + 3 + row * rowStep;
      if (dy > w.y + w.h - 6) return;
      const tempCol = d.tempC >= 48 ? '#EF4444' : d.spinState === 'standby' ? '#64748B' : '#10B981';
      parts.push(
        `<text x="${dx}" y="${dy}" font-size="${itemSize}" fill="${textCol}" fill-opacity="0.88">${escapeXml(
          truncateChars(d.name, Math.max(6, Math.floor((colW - 44) / (itemSize * 0.62))))
        )}</text>`
      );
      parts.push(
        `<text x="${dx + colW}" y="${dy}" text-anchor="end" font-size="${itemSize}" font-weight="700" fill="${tempCol}">${
          d.spinState === 'standby' ? 'STBY' : `${d.tempC}°C`
        }</text>`
      );
    });
  } else if (w.type === 'ha_entity') {
    const ha = haEntities.find((e) => e.entity_id === w.haEntityId);
    const unit = ha?.attributes.unit_of_measurement ?? '';
    const friendly =
      ha?.attributes.friendly_name ??
      (w.haEntityId || (haEntities.length === 0 ? 'Connect Home Assistant' : 'Select HA Entity'));
    const valStr = ha ? `${ha.state}${unit ? ` ${unit}` : ''}` : 'HA Offline';
    const subSize = Math.round(13 * uiScale);
    const availH = Math.max(24, bodyH - subSize - 6);
    const baseNum = Math.max(24, Math.min(46, availH * 0.68));
    const maxFitW = bodyW / (Math.max(2, valStr.length) * 0.64);
    const valSize = Math.round(Math.max(18, Math.min(baseNum * uiScale, maxFitW)));
    parts.push(
      `<text x="${bodyX}" y="${(bodyY + availH * 0.54 + valSize * 0.34).toFixed(1)}" font-size="${valSize}" font-weight="700" fill="${accent}">${escapeXml(
        truncateChars(valStr, Math.max(8, Math.floor(bodyW / (valSize * 0.62))))
      )}</text>`
    );
    parts.push(
      `<text x="${bodyX}" y="${w.y + w.h - 11}" font-size="${subSize}" fill="${textCol}" fill-opacity="0.72">${escapeXml(
        truncateChars(friendly, Math.max(8, Math.floor(bodyW / (subSize * 0.62))))
      )}</text>`
    );
  } else if (w.type === 'chart_area') {
    const palette = [
      accent,
      ...MULTI_SERIES_PALETTE.filter((c) => c.toLowerCase() !== accent.toLowerCase()),
    ];
    let seriesList: Array<{name: string; color: string; data: number[]}> = [];
    let unit = '';
    let yMin: number | undefined;
    let yMax: number | undefined;

    const numericEntities = boundEntities.filter((e) => e.history.length > 0 || e.numericValue !== null);
    if (numericEntities.length > 0) {
      const allPct = numericEntities.every((e) => e.unit === '%');
      unit = numericEntities.length === 1 ? numericEntities[0].unit : '';
      if (allPct) {
        yMin = 0;
        yMax = 100;
      }
      seriesList = numericEntities.map((ent, idx) => ({
        name: ent.tag,
        color: palette[idx % palette.length],
        data: ent.history.length > 0 ? ent.history : [ent.numericValue ?? 0, ent.numericValue ?? 0],
      }));
    } else {
      const binding = w.binding ?? 'cpu_percent';
      if (binding === 'net_rx_tx') {
        seriesList = [
          {name: 'RX Mbps', color: accent, data: telemetry.history.netRxSeries},
          {name: 'TX Mbps', color: '#38BDF8', data: telemetry.history.netTxSeries},
        ];
        yMin = 0;
      } else if (binding === 'ram_percent') {
        seriesList = [{name: 'Memory %', color: accent, data: telemetry.history.ramSeries}];
        unit = '%';
        yMin = 0;
        yMax = 100;
      } else {
        seriesList = [{name: 'CPU %', color: accent, data: telemetry.history.cpuSeries}];
        unit = '%';
        yMin = 0;
        yMax = 100;
      }
    }

    parts.push(
      renderLineAreaSeriesSvg({
        x: bodyX,
        y: bodyY,
        w: bodyW,
        h: bodyH,
        seriesList,
        isArea: w.chartVariant !== 'line',
        isSmooth: w.chartSmooth !== false,
        unit,
        textColor: textCol,
        uid,
        fontScale: uiScale,
        yMinOverride: yMin,
        yMaxOverride: yMax,
      })
    );
  } else if (w.type === 'chart_radial') {
    let value: number | null = null;
    let unit = '%';
    let label = 'Value';
    if (boundEntity && boundEntity.numericValue !== null) {
      value = boundEntity.numericValue;
      unit = boundEntity.unit || '%';
      label = boundEntity.tag.slice(0, 14);
    } else if (w.binding === 'cpu_percent') {
      value = telemetry.system.cpuPercent;
      label = 'CPU';
    } else if (w.binding === 'ram_percent') {
      value = Math.round((telemetry.system.ramUsedBytes / Math.max(1, telemetry.system.ramTotalBytes)) * 100);
      label = 'RAM';
    } else if (w.binding === 'ups_load') {
      value = telemetry.ups.loadPercent;
      label = `${telemetry.ups.currentPowerW}W`;
    } else if (w.binding === 'array_percent') {
      value = Math.round((telemetry.array.usedBytes / Math.max(1, telemetry.array.totalBytes)) * 100);
      label = 'ARRAY';
    } else if (!w.entityId) {
      value = Math.round((telemetry.array.usedBytes / Math.max(1, telemetry.array.totalBytes)) * 100);
      label = 'ARRAY';
    }

    const cx = bodyX + bodyW / 2;
    const cy = bodyY + bodyH / 2 + 2;
    const r = Math.max(20, Math.min(bodyW, bodyH) * 0.43);
    const strokeW = Math.max(9, Math.round(r * 0.24));
    parts.push(
      `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="none" stroke="#94A3B8" stroke-opacity="0.18" stroke-width="${strokeW}" />`
    );
    if (value !== null) {
      const clamped = Math.min(100, Math.max(0, value));
      if (clamped > 0.5) {
        parts.push(
          `<path d="${describeArc(cx, cy, r, 0, (clamped / 100) * 360)}" fill="none" stroke="${accent}" stroke-width="${strokeW}" stroke-linecap="round" />`
        );
      }
    }
    const centerVal = value === null ? '—' : `${Math.round(value)}${unit}`;
    const valSize = Math.round(Math.max(22, Math.min(34, r * 0.52)) * Math.min(1.25, scale));
    const lblSize = Math.round(Math.max(11.5, Math.min(15, r * 0.22)) * Math.min(1.25, scale));
    parts.push(
      `<text x="${cx.toFixed(1)}" y="${(cy + valSize * 0.14).toFixed(1)}" text-anchor="middle" font-size="${valSize}" font-weight="700" fill="${textCol}">${escapeXml(
        centerVal
      )}</text>`
    );
    parts.push(
      `<text x="${cx.toFixed(1)}" y="${(cy + valSize * 0.14 + lblSize + 5).toFixed(1)}" text-anchor="middle" font-size="${lblSize}" fill="#94A3B8">${escapeXml(
        label
      )}</text>`
    );
  } else if (w.type === 'chart_bar' || w.type === 'chart_hbar') {
    const items =
      boundEntities.length > 0
        ? boundEntities.slice(0, 6).map((e) => ({
            label: truncateChars(e.tag, 10),
            val: e.numericValue ?? 0,
            unit: e.unit || '',
          }))
        : telemetry.disks.slice(0, 6).map((d) => ({
            label: truncateChars(d.name, 10),
            val: d.tempC,
            unit: '°',
          }));

    if (items.length === 0) {
      parts.push(
        `<text x="${bodyX}" y="${bodyY + 20}" font-size="${Math.round(13 * uiScale)}" fill="#94A3B8">No bar data available</text>`
      );
    } else {
      const maxVal = Math.max(10, ...items.map((i) => i.val));
      if (w.type === 'chart_hbar') {
        const hSize = Math.round(12.5 * Math.min(1.25, scale));
        const rowH = Math.min(32, Math.max(20, Math.floor(bodyH / items.length)));
        items.forEach((it, idx) => {
          const ry = bodyY + 4 + idx * rowH;
          const labelW = Math.min(104, Math.round(bodyW * 0.36));
          const trackX = bodyX + labelW;
          const trackW = Math.max(20, bodyW - labelW - 52);
          const barW = Math.max(3, Math.round((Math.max(0, it.val) / maxVal) * trackW));
          parts.push(
            `<text x="${bodyX}" y="${ry + hSize + 2}" font-size="${hSize}" fill="${textCol}" fill-opacity="0.88">${escapeXml(
              it.label
            )}</text>`
          );
          parts.push(
            `<rect x="${trackX}" y="${ry + 3}" width="${trackW}" height="13" rx="3" fill="#1E293B" />`
          );
          parts.push(
            `<rect x="${trackX}" y="${ry + 3}" width="${barW}" height="13" rx="3" fill="${accent}" />`
          );
          parts.push(
            `<text x="${w.x + w.w - 12}" y="${ry + hSize + 2}" text-anchor="end" font-size="${hSize}" font-weight="700" fill="${textCol}">${escapeXml(
              `${Math.round(it.val)}${it.unit}`
            )}</text>`
          );
        });
      } else {
        const valSize = Math.round(12.5 * Math.min(1.25, scale));
        const lblSize = Math.round(11.5 * Math.min(1.2, scale));
        const colStep = bodyW / items.length;
        const barW = Math.max(14, Math.min(54, colStep * 0.58));
        const chartBaseY = bodyY + bodyH - (lblSize + 8);
        const maxBarH = Math.max(16, bodyH - (lblSize + valSize + 18));
        items.forEach((it, idx) => {
          const cx = bodyX + idx * colStep + colStep / 2;
          const bh = Math.max(3, Math.round((Math.max(0, it.val) / maxVal) * maxBarH));
          const bx = cx - barW / 2;
          const by = chartBaseY - bh;
          parts.push(`<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh}" rx="3" fill="${accent}" />`);
          parts.push(
            `<text x="${cx.toFixed(1)}" y="${(by - 5).toFixed(1)}" text-anchor="middle" font-size="${valSize}" font-weight="700" fill="${textCol}">${escapeXml(
              `${Math.round(it.val)}${it.unit}`
            )}</text>`
          );
          parts.push(
            `<text x="${cx.toFixed(1)}" y="${bodyY + bodyH - 2}" text-anchor="middle" font-size="${lblSize}" fill="#94A3B8">${escapeXml(
              truncateChars(it.label, 8)
            )}</text>`
          );
        });
      }
    }
  } else if (w.type === 'chart_custom') {
    try {
      let hydrated = (w.plotlyCode || '{}').replace(/"\{\{history:([^}]+)\}\}"/g, (_m, id: string) => {
        const ent = exposedEntities.find((e) => e.id === id.trim());
        return JSON.stringify(ent?.history ?? []);
      });
      hydrated = hydrated.replace(/"\{\{([^}]+)\}\}"/g, (_m, id: string) => {
        const ent = exposedEntities.find((e) => e.id === id.trim());
        return JSON.stringify(ent?.numericValue ?? ent?.rawValue ?? 0);
      });
      const parsed = JSON.parse(hydrated) as {
        data?: Array<{
          type?: string;
          name?: string;
          x?: unknown[];
          y?: unknown[];
          values?: unknown[];
          labels?: unknown[];
          fill?: string;
          line?: {color?: string; shape?: string};
          marker?: {color?: string; colors?: string[]};
        }>;
      };
      const traces = Array.isArray(parsed.data) ? parsed.data : [];
      const firstTrace = traces[0];
      if (firstTrace?.type === 'pie') {
        const firstVal = Number(firstTrace.values?.[0] ?? 0) || 0;
        const pieColor = safeColor(firstTrace.marker?.colors?.[0], accent);
        const cx = bodyX + bodyW / 2;
        const cy = bodyY + bodyH / 2 + 2;
        const r = Math.max(20, Math.min(bodyW, bodyH) * 0.43);
        const strokeW = Math.max(9, Math.round(r * 0.24));
        parts.push(
          `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#94A3B8" stroke-opacity="0.18" stroke-width="${strokeW}" />`
        );
        if (firstVal > 0) {
          parts.push(
            `<path d="${describeArc(cx, cy, r, 0, (Math.min(100, firstVal) / 100) * 360)}" fill="none" stroke="${pieColor}" stroke-width="${strokeW}" stroke-linecap="round" />`
          );
        }
        parts.push(
          `<text x="${cx}" y="${cy + 7}" text-anchor="middle" font-size="${Math.round(24 * uiScale)}" font-weight="700" fill="${textCol}">${Math.round(
            firstVal
          )}%</text>`
        );
      } else if (firstTrace?.type === 'bar') {
        const yVals = Array.isArray(firstTrace.y) ? firstTrace.y.map(Number) : [];
        const xLbls = Array.isArray(firstTrace.x) ? firstTrace.x.map(String) : [];
        const items = yVals
          .map((val, idx) => ({label: xLbls[idx] || `#${idx + 1}`, val: Number.isFinite(val) ? val : 0}))
          .slice(0, 6);
        const maxVal = Math.max(10, ...items.map((i) => i.val));
        const barCol = safeColor(firstTrace.marker?.color, accent);
        const valSize = Math.round(12 * Math.min(1.25, scale));
        const lblSize = Math.round(11 * Math.min(1.2, scale));
        const colStep = bodyW / Math.max(1, items.length);
        const barW = Math.max(14, Math.min(54, colStep * 0.58));
        const chartBaseY = bodyY + bodyH - (lblSize + 8);
        const maxBarH = Math.max(16, bodyH - (lblSize + valSize + 18));
        items.forEach((it, idx) => {
          const cx = bodyX + idx * colStep + colStep / 2;
          const bh = Math.max(3, Math.round((Math.max(0, it.val) / maxVal) * maxBarH));
          const bx = cx - barW / 2;
          const by = chartBaseY - bh;
          parts.push(`<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh}" rx="3" fill="${barCol}" />`);
          parts.push(
            `<text x="${cx.toFixed(1)}" y="${(by - 5).toFixed(1)}" text-anchor="middle" font-size="${valSize}" font-weight="700" fill="${textCol}">${escapeXml(
              `${Math.round(it.val)}`
            )}</text>`
          );
          parts.push(
            `<text x="${cx.toFixed(1)}" y="${bodyY + bodyH - 2}" text-anchor="middle" font-size="${lblSize}" fill="#94A3B8">${escapeXml(
              truncateChars(it.label, 8)
            )}</text>`
          );
        });
      } else {
        const seriesList = traces.map((t, idx) => ({
          name: t.name || `Series ${idx + 1}`,
          color: safeColor(t.line?.color || t.marker?.color, MULTI_SERIES_PALETTE[idx % MULTI_SERIES_PALETTE.length] || accent),
          data: Array.isArray(t.y) ? t.y.map(Number).filter((n) => Number.isFinite(n)) : [],
        }));
        parts.push(
          renderLineAreaSeriesSvg({
            x: bodyX,
            y: bodyY,
            w: bodyW,
            h: bodyH,
            seriesList,
            isArea: firstTrace?.fill === 'tozeroy' || firstTrace?.fill === 'tonexty',
            isSmooth: firstTrace?.line?.shape !== 'linear',
            unit: '',
            textColor: textCol,
            uid,
            fontScale: uiScale,
          })
        );
      }
    } catch {
      parts.push(
        `<text x="${bodyX}" y="${bodyY + 20}" font-size="13" fill="#F87171">Invalid Plotly JSON</text>`
      );
    }
  }

  parts.push('</g>');
  return parts.join('');
}

function buildPortraitReflowWidgets(widgets: ScreenWidget[]): ScreenWidget[] {
  const portW = LCD_H; // 376
  const portH = LCD_W; // 960
  const pad = 10;
  const colW = portW - pad * 2; // 356

  const sorted = [...widgets]
    .filter((w) => w.type !== 'divider')
    .sort((a, b) => Math.round(a.y / 36) - Math.round(b.y / 36) || a.x - b.x);

  if (sorted.length === 0) return [];
  const gap = 8;
  const availableH = portH - pad * 2 - gap * Math.max(0, sorted.length - 1);
  const rawTotalH = sorted.reduce((acc, w) => acc + Math.max(48, w.h), 0);
  const scaleH = rawTotalH > availableH ? availableH / rawTotalH : 1;

  let curY = pad;
  return sorted.map((w) => {
    const h = Math.max(46, Math.round(Math.max(48, w.h) * scaleH));
    const cloned: ScreenWidget = {
      ...w,
      x: pad,
      y: curY,
      w: colW,
      h,
    };
    curY += h + gap;
    return cloned;
  });
}

function buildScreenSvgDocument(params: {
  screen: LcdScreen;
  telemetry: TelemetrySnapshot;
  haEntities: HomeAssistantEntity[];
  exposedEntities: ExposedEntity[];
  dockerIcons: Record<string, string>;
  rotation: 0 | 90 | 180 | 270;
  now?: Date;
}): {svg: string; canvasW: number; canvasH: number} {
  const {screen, telemetry, haEntities, exposedEntities, dockerIcons, rotation} = params;
  const now = params.now ?? new Date();
  const isPortrait = rotation === 90 || rotation === 270;
  const canvasW = isPortrait ? LCD_H : LCD_W;
  const canvasH = isPortrait ? LCD_W : LCD_H;
  const bgCol = safeColor(screen.backgroundColor, '#0B0E14');

  const bodyParts: string[] = [
    `<rect x="0" y="0" width="${canvasW}" height="${canvasH}" fill="${bgCol}" />`,
  ];

  if (screen.backgroundType === 'image' && screen.backgroundImage) {
    const bgData = resolveLocalImageDataUri(screen.backgroundImage, now);
    if (bgData) {
      bodyParts.push(
        `<image href="${bgData}" x="0" y="0" width="${canvasW}" height="${canvasH}" preserveAspectRatio="xMidYMid slice" />`
      );
    }
    const dim = Math.max(0, Math.min(1, screen.backgroundDim ?? 0));
    if (dim > 0) {
      bodyParts.push(
        `<rect x="0" y="0" width="${canvasW}" height="${canvasH}" fill="#000000" fill-opacity="${dim}" />`
      );
    }
  }

  const widgetsToRender = isPortrait ? buildPortraitReflowWidgets(screen.widgets) : screen.widgets;
  widgetsToRender.forEach((w, idx) => {
    bodyParts.push(
      renderWidgetSvg({
        w,
        telemetry,
        haEntities,
        exposedEntities,
        dockerIcons,
        index: idx,
        now,
      })
    );
  });

  const innerContent =
    rotation === 180
      ? `<g transform="rotate(180 ${canvasW / 2} ${canvasH / 2})">${bodyParts.join('')}</g>`
      : bodyParts.join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}" viewBox="0 0 ${canvasW} ${canvasH}">${innerContent}</svg>`;
  return {svg, canvasW, canvasH};
}

function rotatePortraitRgbaToPhysicalLcd(
  portraitBuf: Uint8Array,
  rotation: 90 | 270
): Buffer {
  // portraitBuf has dimensions LCD_H (376) x LCD_W (960)
  const out = Buffer.allocUnsafe(LCD_W * LCD_H * 4);
  for (let sy = 0; sy < LCD_W; sy++) {
    for (let sx = 0; sx < LCD_H; sx++) {
      const srcIdx = (sy * LCD_H + sx) * 4;
      const dstX = rotation === 90 ? LCD_W - 1 - sy : sy;
      const dstY = rotation === 90 ? sx : LCD_H - 1 - sx;
      const dstIdx = (dstY * LCD_W + dstX) * 4;
      out[dstIdx] = portraitBuf[srcIdx];
      out[dstIdx + 1] = portraitBuf[srcIdx + 1];
      out[dstIdx + 2] = portraitBuf[srcIdx + 2];
      out[dstIdx + 3] = portraitBuf[srcIdx + 3];
    }
  }
  return out;
}

const luminanceLutCache = new Map<string, Uint8Array>();

export function applyLuminanceBoostRgba(
  rgba: Buffer,
  luminanceBoost = 1.0
): Buffer {
  const boost = Number.isFinite(luminanceBoost) ? Math.max(1.0, Math.min(1.6, luminanceBoost)) : 1.0;
  if (boost <= 1.01) return rgba;

  const key = boost.toFixed(2);
  let lut = luminanceLutCache.get(key);
  if (!lut) {
    lut = new Uint8Array(256);
    const gammaInv = 1 / boost;
    const gain = 1 + (boost - 1) * 0.14;
    for (let v = 0; v < 256; v++) {
      const norm = v / 255;
      const lifted = Math.pow(norm, gammaInv) * gain;
      lut[v] = Math.min(255, Math.max(0, Math.round(lifted * 255)));
    }
    luminanceLutCache.set(key, lut);
  }

  const out = Buffer.allocUnsafe(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    out[i] = lut[rgba[i]];
    out[i + 1] = lut[rgba[i + 1]];
    out[i + 2] = lut[rgba[i + 2]];
    out[i + 3] = rgba[i + 3];
  }
  return out;
}

export function renderScreenToRgbaBuffer(params: {
  screen: LcdScreen;
  telemetry: TelemetrySnapshot;
  haEntities: HomeAssistantEntity[];
  exposedEntities: ExposedEntity[];
  dockerIcons?: Record<string, string>;
  rotation?: 0 | 90 | 180 | 270;
  brightnessPercent?: number;
  luminanceBoost?: number;
  blank?: boolean;
  now?: Date;
}): Buffer {
  if (params.blank) {
    const black = Buffer.alloc(LCD_W * LCD_H * 4);
    for (let i = 3; i < black.length; i += 4) black[i] = 255;
    return black;
  }

  const rotation = params.rotation ?? 0;
  const {svg} = buildScreenSvgDocument({
    screen: params.screen,
    telemetry: params.telemetry,
    haEntities: params.haEntities,
    exposedEntities: params.exposedEntities,
    dockerIcons: params.dockerIcons ?? {},
    rotation,
    now: params.now,
  });

  const fontFiles = discoverFontFiles();
  const resvg = new Resvg(svg, {
    fitTo: {mode: 'original'},
    font: {
      fontFiles,
      loadSystemFonts: fontFiles.length === 0,
      defaultFontFamily: 'DejaVu Sans',
      sansSerifFamily: 'DejaVu Sans',
      monospaceFamily: 'JetBrains Mono',
    },
  });
  const rendered = resvg.render();
  const rawPixels = rendered.pixels;

  let physicalRgba: Buffer;
  if (rotation === 90 || rotation === 270) {
    physicalRgba = rotatePortraitRgbaToPhysicalLcd(rawPixels, rotation);
  } else {
    physicalRgba = Buffer.from(rawPixels.buffer, rawPixels.byteOffset, rawPixels.byteLength);
  }

  const boostedRgba = applyLuminanceBoostRgba(physicalRgba, params.luminanceBoost ?? 1.0);

  if (params.brightnessPercent !== undefined && params.brightnessPercent < 100) {
    return applyBrightnessScaleRgba(boostedRgba, params.brightnessPercent, LCD_W, LCD_H);
  }

  return boostedRgba;
}

export function renderScreenToPngBuffer(params: {
  screen: LcdScreen;
  telemetry: TelemetrySnapshot;
  haEntities: HomeAssistantEntity[];
  exposedEntities: ExposedEntity[];
  dockerIcons?: Record<string, string>;
  rotation?: 0 | 90 | 180 | 270;
  brightnessPercent?: number;
  luminanceBoost?: number;
  blank?: boolean;
  now?: Date;
}): Buffer {
  const rgba = renderScreenToRgbaBuffer(params);
  return encodePngRgba(rgba, LCD_W, LCD_H);
}
