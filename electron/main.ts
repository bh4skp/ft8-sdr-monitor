import { app, BrowserWindow, dialog, ipcMain, type WebContents } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Ft8SlotDecoder } from './audio/jt9Decoder';
import type {
  AudioMeterPayload,
  DecoderConfigUpdate,
  DecoderStatus,
  Ft8DecodeRecord,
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

  ipcMain.on('decoder:set-band', (_event, payload: { band?: string; dialFreqKhz?: number }) => {
    decoder.setBandContext(payload?.band, payload?.dialFreqKhz);
  });

  ipcMain.on('decoder:reset-calibration', () => {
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

      decoder.pushAudio(floatSamples, payload.sampleRate, payload.timestamp || Date.now());

      const now = Date.now();
      if (now - lastMeterSentAt >= 65 && mainWindow && !mainWindow.isDestroyed()) {
        lastMeterSentAt = now;
        const db = payload.rms > 1e-6 ? 20 * Math.log10(payload.rms) : -96;
        const meter: AudioMeterPayload = {
          rms: payload.rms,
          peak: payload.peak,
          db,
          sampleRate: payload.sampleRate,
          active: true,
          captureMode: payload.captureMode || 'script-processor',
          timestamp: now,
        };
        mainWindow.webContents.send('audio:meter', meter);
      }
    }
  );
}

app.whenReady().then(() => {
  registerIpcHandlers();
  decoder.start();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  decoder.stop();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  decoder.stop();
});
