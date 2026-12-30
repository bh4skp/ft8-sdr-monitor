import { app, BrowserWindow, dialog, ipcMain, session, type WebContents } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Ft8SlotDecoder } from './audio/jt9Decoder';
import type {
  AudioMeterPayload,
  DecoderConfigUpdate,
  DecoderStatus,
  Ft8DecodeRecord,
  ProxyConfig,
} from './shared-types';

// Bypass autoplay restrictions so WebSDR/KiwiSDR audio can start without user gesture
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Prevent Chromium from throttling background audio/timers when user switches apps
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

let mainWindow: BrowserWindow | null = null;
let monitorEnabled = false;
let lastMeterSentAt = 0;
const attachedWebviews = new Set<WebContents>();

const devUrl = process.env.VITE_DEV_SERVER_URL;

// --- Proxy configuration (persisted in userData/proxy-config.json) ---
const DEFAULT_PROXY_CONFIG: ProxyConfig = {
  mode: 'system',
  proxyRules: '',
  proxyBypassRules: 'localhost,127.0.0.1,<local>',
};
let currentProxyConfig: ProxyConfig = { ...DEFAULT_PROXY_CONFIG };

function getProxyConfigPath(): string {
  return path.join(app.getPath('userData'), 'proxy-config.json');
}

function loadProxyConfig(): ProxyConfig {
  try {
    const raw = fs.readFileSync(getProxyConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<ProxyConfig>;
    if (parsed && (parsed.mode === 'system' || parsed.mode === 'direct' || parsed.mode === 'custom')) {
      return {
        mode: parsed.mode,
        proxyRules: typeof parsed.proxyRules === 'string' ? parsed.proxyRules.trim() : '',
        proxyBypassRules:
          typeof parsed.proxyBypassRules === 'string' && parsed.proxyBypassRules.trim()
            ? parsed.proxyBypassRules.trim()
            : DEFAULT_PROXY_CONFIG.proxyBypassRules,
      };
    }
  } catch {
    // First run or unreadable config
  }
  return { ...DEFAULT_PROXY_CONFIG };
}

async function applyProxyConfig(config: ProxyConfig, persist = true): Promise<ProxyConfig> {
  const normalized: ProxyConfig = {
    mode: config.mode === 'direct' || config.mode === 'custom' ? config.mode : 'system',
    proxyRules: (config.proxyRules || '').trim(),
    proxyBypassRules: (config.proxyBypassRules || DEFAULT_PROXY_CONFIG.proxyBypassRules || '').trim(),
  };

  if (normalized.mode === 'custom' && normalized.proxyRules) {
    await session.defaultSession.setProxy({
      mode: 'fixed_servers',
      proxyRules: normalized.proxyRules,
      proxyBypassRules: normalized.proxyBypassRules || 'localhost,127.0.0.1,<local>',
    });
  } else if (normalized.mode === 'direct') {
    await session.defaultSession.setProxy({ mode: 'direct' });
  } else {
    await session.defaultSession.setProxy({ mode: 'system' });
  }

  currentProxyConfig = normalized;
  if (persist) {
    try {
      fs.writeFileSync(getProxyConfigPath(), JSON.stringify(normalized, null, 2), 'utf8');
    } catch {
      // Ignore write failures
    }
  }
  return currentProxyConfig;
}

// --- Real-time audio dropout & stall tracker (15s sliding window) ---
interface DropoutSpan {
  startMs: number;
  endMs: number;
}

const SILENCE_RMS_THRESHOLD = 0.00015; // ~ -76 dBFS (WebSDR underruns output pure zeros)
const MIN_DROPOUT_EVENT_MS = 160; // ~1 FT8 symbol duration
const CHUNK_GAP_THRESHOLD_MS = 280;
const HEALTH_WINDOW_MS = 15000;

class StreamHealthTracker {
  private hadGoodAudio = false;
  private lastGoodAudioAt = 0;
  private lastChunkAt = 0;
  private lastSampleRate = 0;
  private lastCaptureMode: 'worklet' | 'script-processor' | 'none' = 'none';
  private activeSilentStartMs: number | null = null;
  private spans: DropoutSpan[] = [];

  public reset(): void {
    this.hadGoodAudio = false;
    this.lastGoodAudioAt = 0;
    this.lastChunkAt = 0;
    this.activeSilentStartMs = null;
    this.spans = [];
  }

  public recordChunk(
    rms: number,
    sampleRate: number,
    sampleCount: number,
    captureMode: 'worklet' | 'script-processor',
    now: number
  ): void {
    const chunkMs = sampleRate > 0 ? (sampleCount / sampleRate) * 1000 : 85;
    this.lastSampleRate = sampleRate;
    this.lastCaptureMode = captureMode;

    // Detect IPC/WebAudio arrival gap (stall where no chunks arrived)
    if (this.hadGoodAudio && this.lastChunkAt > 0) {
      const gapMs = now - this.lastChunkAt;
      if (gapMs > Math.max(CHUNK_GAP_THRESHOLD_MS, chunkMs * 2.5)) {
        this.spans.push({ startMs: this.lastChunkAt, endMs: now });
      }
    }
    this.lastChunkAt = now;

    if (rms >= SILENCE_RMS_THRESHOLD) {
      if (this.activeSilentStartMs !== null) {
        const dur = now - this.activeSilentStartMs;
        if (dur >= MIN_DROPOUT_EVENT_MS) {
          this.spans.push({ startMs: this.activeSilentStartMs, endMs: now });
        }
        this.activeSilentStartMs = null;
      }
      this.hadGoodAudio = true;
      this.lastGoodAudioAt = now;
    } else if (this.hadGoodAudio) {
      if (this.activeSilentStartMs === null) {
        this.activeSilentStartMs = Math.max(0, now - chunkMs);
      }
    }

    this.prune(now);
  }

  private prune(now: number): void {
    const cutoff = now - HEALTH_WINDOW_MS;
    while (this.spans.length > 0 && this.spans[0].endMs < cutoff) {
      this.spans.shift();
    }
  }

  public getStats(now: number): {
    dropoutCount15s: number;
    dropoutMs15s: number;
    healthPct: number;
    stalledSec: number;
    hadGoodAudio: boolean;
    lastChunkAt: number;
    lastSampleRate: number;
    lastCaptureMode: 'worklet' | 'script-processor' | 'none';
  } {
    this.prune(now);
    const cutoff = now - HEALTH_WINDOW_MS;
    let dropoutCount15s = 0;
    let dropoutMs15s = 0;

    for (const span of this.spans) {
      const start = Math.max(span.startMs, cutoff);
      const end = Math.min(span.endMs, now);
      if (end > start) {
        dropoutCount15s += 1;
        dropoutMs15s += end - start;
      }
    }

    // Include ongoing silent underrun or missing-chunk stall
    if (this.hadGoodAudio) {
      const ongoingStart =
        this.activeSilentStartMs !== null
          ? this.activeSilentStartMs
          : this.lastChunkAt > 0 && now - this.lastChunkAt > CHUNK_GAP_THRESHOLD_MS
            ? this.lastChunkAt
            : null;
      if (ongoingStart !== null) {
        const dur = now - ongoingStart;
        if (dur >= MIN_DROPOUT_EVENT_MS) {
          const start = Math.max(ongoingStart, cutoff);
          dropoutCount15s += 1;
          dropoutMs15s += Math.max(0, now - start);
        }
      }
    }

    dropoutMs15s = Math.min(HEALTH_WINDOW_MS, Math.round(dropoutMs15s));
    const healthPct = this.hadGoodAudio
      ? Math.max(0, Math.min(100, Math.round((1 - dropoutMs15s / HEALTH_WINDOW_MS) * 100)))
      : 100;
    const stalledSec =
      this.hadGoodAudio && this.lastGoodAudioAt > 0 && now - this.lastGoodAudioAt >= 1500
        ? Math.round(((now - this.lastGoodAudioAt) / 1000) * 10) / 10
        : 0;

    return {
      dropoutCount15s,
      dropoutMs15s,
      healthPct,
      stalledSec,
      hadGoodAudio: this.hadGoodAudio,
      lastChunkAt: this.lastChunkAt,
      lastSampleRate: this.lastSampleRate,
      lastCaptureMode: this.lastCaptureMode,
    };
  }
}

const streamHealth = new StreamHealthTracker();
let healthHeartbeatTimer: NodeJS.Timeout | null = null;

const decoder = new Ft8SlotDecoder({
  onDecodes: (records: Ft8DecodeRecord[]) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('ft8:decodes', records);
    }
  },
  onStatus: (status: DecoderStatus) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('decoder:status', status);
    }
  },
});

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'FT8 SDR Monitor',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    autoHideMenuBar: process.platform !== 'darwin',
    backgroundColor: '#0f172a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      backgroundThrottling: false,
    },
  });

  mainWindow.webContents.on('will-attach-webview', (_event, webPreferences) => {
    // Authoritatively configure webview preload & main-world access so Web Audio hooks
    // run in the page's JS world (Electron 20+ defaults to contextIsolation=true & sandbox=true).
    webPreferences.preload = path.join(__dirname, 'webview-preload.cjs');
    webPreferences.contextIsolation = false;
    webPreferences.nodeIntegration = false;
    webPreferences.sandbox = false;
    webPreferences.nodeIntegrationInSubFrames = true;
  });

  mainWindow.webContents.on('did-attach-webview', (_event, wc) => {
    attachedWebviews.add(wc);
    wc.on('destroyed', () => {
      attachedWebviews.delete(wc);
    });
    // Keep target="_blank" links from websdr.org / kiwisdr.com directories inside the same webview
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) {
        void wc.loadURL(url);
      }
      return { action: 'deny' };
    });
    wc.on('console-message', (_e, _level, message) => {
      if (message.startsWith('[ft8-preload]')) {
        console.log(message);
      }
    });
    // Sync current silent/monitor state once webview finishes loading
    wc.on('dom-ready', () => {
      wc.send('audio:set-monitor', monitorEnabled);
    });
  });

  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('app:get-webview-preload', () => {
    const preloadPath = path.join(__dirname, 'webview-preload.cjs');
    return pathToFileURL(preloadPath).toString();
  });

  ipcMain.handle('audio:get-monitor-state', () => monitorEnabled);

  ipcMain.handle('audio:set-monitor', (_event, enabled: boolean) => {
    monitorEnabled = Boolean(enabled);
    for (const wc of attachedWebviews) {
      if (!wc.isDestroyed()) {
        wc.send('audio:set-monitor', monitorEnabled);
      }
    }
    return monitorEnabled;
  });

  ipcMain.handle('decoder:get-status', () => decoder.getStatus());

  ipcMain.handle('decoder:update-config', (_event, update: DecoderConfigUpdate) => {
    return decoder.updateConfig(update);
  });

  ipcMain.handle('dialog:select-jt9', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择 WSJT-X jt9 解码器',
      properties: ['openFile'],
      filters:
        process.platform === 'win32'
          ? [
              { name: 'jt9 可执行文件', extensions: ['exe'] },
              { name: '所有文件', extensions: ['*'] },
            ]
          : undefined,
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  ipcMain.handle('proxy:get-config', () => currentProxyConfig);

  ipcMain.handle('proxy:set-config', async (_event, config: ProxyConfig) => {
    return applyProxyConfig(config, true);
  });

  ipcMain.on('decoder:set-band', (_event, payload: { band?: string; dialFreqKhz?: number }) => {
    decoder.setBandContext(payload?.band, payload?.dialFreqKhz);
  });

  ipcMain.on('decoder:reset-calibration', () => {
    streamHealth.reset();
    decoder.resetCalibration();
  });

  ipcMain.on(
    'audio:pcm-chunk',
    (
      _event,
      payload: {
        samples: Float32Array | ArrayBufferView;
        sampleRate: number;
        rms: number;
        peak: number;
        captureMode?: 'worklet' | 'script-processor';
        timestamp: number;
      }
    ) => {
      if (!payload || !payload.samples || !payload.sampleRate) return;

      const floatSamples =
        payload.samples instanceof Float32Array
          ? payload.samples
          : new Float32Array(
              payload.samples.buffer,
              payload.samples.byteOffset,
              payload.samples.byteLength / 4
            );

      const now = Date.now();
      const captureMode = payload.captureMode || 'script-processor';
      streamHealth.recordChunk(
        payload.rms,
        payload.sampleRate,
        floatSamples.length,
        captureMode,
        now
      );

      decoder.pushAudio(floatSamples, payload.sampleRate, payload.timestamp || now);

      if (now - lastMeterSentAt >= 65 && mainWindow && !mainWindow.isDestroyed()) {
        lastMeterSentAt = now;
        const db = payload.rms > 1e-6 ? 20 * Math.log10(payload.rms) : -96;
        const health = streamHealth.getStats(now);
        const meter: AudioMeterPayload = {
          rms: payload.rms,
          peak: payload.peak,
          db,
          sampleRate: payload.sampleRate,
          active: true,
          captureMode,
          timestamp: now,
          dropoutCount15s: health.dropoutCount15s,
          dropoutMs15s: health.dropoutMs15s,
          healthPct: health.healthPct,
          stalledSec: health.stalledSec,
        };
        mainWindow.webContents.send('audio:meter', meter);
      }
    }
  );
}

app.whenReady().then(async () => {
  await applyProxyConfig(loadProxyConfig(), false).catch(() => {});
  registerIpcHandlers();
  decoder.start();
  createWindow();

  // Keep emitting meter updates when audio chunks stop arriving completely so stalledSec advances
  healthHeartbeatTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const now = Date.now();
    const health = streamHealth.getStats(now);
    if (health.hadGoodAudio && now - lastMeterSentAt >= 900) {
      lastMeterSentAt = now;
      const meter: AudioMeterPayload = {
        rms: 0,
        peak: 0,
        db: -96,
        sampleRate: health.lastSampleRate,
        active: false,
        captureMode: health.lastCaptureMode,
        timestamp: now,
        dropoutCount15s: health.dropoutCount15s,
        dropoutMs15s: health.dropoutMs15s,
        healthPct: health.healthPct,
        stalledSec: health.stalledSec,
      };
      mainWindow.webContents.send('audio:meter', meter);
    }
  }, 1000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (healthHeartbeatTimer) {
    clearInterval(healthHeartbeatTimer);
    healthHeartbeatTimer = null;
  }
  decoder.stop();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (healthHeartbeatTimer) {
    clearInterval(healthHeartbeatTimer);
    healthHeartbeatTimer = null;
  }
  decoder.stop();
});
