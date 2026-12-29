import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AudioMeterPayload,
  DecoderStatus,
  Ft8DecodeRecord,
} from '../electron/shared-types';
import {
  PRESET_SDR_SITES,
  detectAdapterType,
  getSdrAdapter,
  type Ft8Band,
  type SdrAdapterType,
  type TuneResult,
} from './adapters';
import { DecodeTable } from './components/DecodeTable';
import { TopBar } from './components/TopBar';
import type { ElectronWebviewElement } from './vite-env';

const MAX_RECORDS = 1000;

export const App: React.FC = () => {
  const defaultSite = PRESET_SDR_SITES[0];
  const [currentUrl, setCurrentUrl] = useState(defaultSite.url);
  const [adapterType, setAdapterType] = useState<SdrAdapterType>(defaultSite.type);
  const [activeBandId, setActiveBandId] = useState<string | null>(null);
  const [webviewPreloadUrl, setWebviewPreloadUrl] = useState<string | null>(null);
  const [monitorEnabled, setMonitorEnabled] = useState(false);
  const [audioMeter, setAudioMeter] = useState<AudioMeterPayload | null>(null);
  const [decoderStatus, setDecoderStatus] = useState<DecoderStatus | null>(null);
  const [records, setRecords] = useState<Ft8DecodeRecord[]>([]);
  const [tuneNote, setTuneNote] = useState<string>('就绪 — 请选择波段或在左侧页面启动音频');

  // Split pane state
  const [leftPct, setLeftPct] = useState(62);
  const [isDragging, setIsDragging] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const webviewRef = useRef<ElectronWebviewElement | null>(null);

  // Settings modal state
  const isWin = window.ft8Api?.platform === 'win32';
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [jt9PathInput, setJt9PathInput] = useState(
    isWin ? 'C:\\WSJT\\wsjtx\\bin\\jt9.exe' : '/Applications/wsjtx.app/Contents/MacOS/jt9'
  );
  const [jt9ArgsInput, setJt9ArgsInput] = useState('--ft8 -d 3 -p 15');
  const [delaySecInput, setDelaySecInput] = useState('2.0');
  const [autoDelayInput, setAutoDelayInput] = useState(true);

  useEffect(() => {
    const api = window.ft8Api;
    if (!api) return;

    api.getWebviewPreloadPath().then(setWebviewPreloadUrl).catch(() => {});
    api.getMonitorState().then(setMonitorEnabled).catch(() => {});
    api
      .getDecoderStatus()
      .then((status) => {
        setDecoderStatus(status);
        setJt9PathInput(status.jt9Path);
        setJt9ArgsInput(status.jt9Args.join(' '));
        setDelaySecInput((status.delayMs / 1000).toFixed(2));
        setAutoDelayInput(status.autoDelay);
      })
      .catch(() => {});

    const offMeter = api.onAudioMeter((payload) => {
      setAudioMeter(payload);
    });
    const offDecodes = api.onFt8Decodes((batch) => {
      setRecords((prev) => {
        const next = [...prev, ...batch];
        return next.length > MAX_RECORDS ? next.slice(next.length - MAX_RECORDS) : next;
      });
    });
    const offStatus = api.onDecoderStatus((status) => {
      setDecoderStatus(status);
    });

    return () => {
      offMeter();
      offDecodes();
      offStatus();
    };
  }, []);

  // Resizable split divider mouse handling
  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: MouseEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setLeftPct(Math.max(30, Math.min(78, pct)));
    };
    const onUp = () => setIsDragging(false);

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isDragging]);

  const handleNavigate = useCallback((url: string, forcedType?: SdrAdapterType) => {
    setCurrentUrl(url);
    setAdapterType(forcedType ?? detectAdapterType(url));
    setTuneNote(`正在加载 ${url}`);
    window.ft8Api?.resetLatencyCalibration();
    if (webviewRef.current) {
      webviewRef.current.src = url;
    }
  }, []);

  const handleReload = useCallback(() => {
    webviewRef.current?.reload();
  }, []);

  const handleToggleMonitor = useCallback(async () => {
    const api = window.ft8Api;
    if (!api) return;
    const next = await api.setMonitorState(!monitorEnabled);
    setMonitorEnabled(next);
  }, [monitorEnabled]);

  const handleToggleAutoDelay = useCallback(async () => {
    const api = window.ft8Api;
    if (!api) return;
    const currentlyAuto = decoderStatus?.autoDelay ?? true;
    const updated = await api.updateDecoderConfig({
      autoDelay: !currentlyAuto,
      recalibrate: !currentlyAuto,
    });
    setDecoderStatus(updated);
  }, [decoderStatus?.autoDelay]);

  const handleNudgeDelay = useCallback(
    async (deltaMs: number) => {
      const api = window.ft8Api;
      if (!api) return;
      const baseMs = decoderStatus?.delayMs ?? 2000;
      const updated = await api.updateDecoderConfig({
        autoDelay: false,
        delayMs: baseMs + deltaMs,
      });
      setDecoderStatus(updated);
    },
    [decoderStatus?.delayMs]
  );

  const handleOpenSettings = useCallback(() => {
    if (decoderStatus) {
      setJt9PathInput(decoderStatus.jt9Path);
      setJt9ArgsInput(decoderStatus.jt9Args.join(' '));
      setDelaySecInput((decoderStatus.delayMs / 1000).toFixed(2));
      setAutoDelayInput(decoderStatus.autoDelay);
    }
    setSettingsOpen(true);
  }, [decoderStatus]);

  const handleSelectBand = useCallback(
    async (band: Ft8Band) => {
      setActiveBandId(band.id);
      window.ft8Api?.setBandContext(band.label, band.freqKhz);

      const webview = webviewRef.current;
      if (!webview) return;

      const adapter = getSdrAdapter(adapterType);
      const script = adapter.buildTuneScript(band.freqKhz);

      try {
        const result = (await webview.executeJavaScript<TuneResult>(script, true)) || {
          ok: false,
          method: 'no-result',
        };

        if (result.ok) {
          setTuneNote(`已调谐 ${band.label} (${band.freqKhz} kHz USB) · ${result.method}`);
          return;
        }

        if (result.needsUrlFallback && adapter.buildFallbackUrl) {
          const fallbackUrl = adapter.buildFallbackUrl(
            webview.getURL?.() || currentUrl,
            band.freqKhz
          );
          if (fallbackUrl) {
            setCurrentUrl(fallbackUrl);
            webview.src = fallbackUrl;
            setTuneNote(`已通过 URL 跳转调谐 ${band.label} (${band.freqKhz} kHz USB)`);
            return;
          }
        }

        setTuneNote(`调谐 ${band.label} 未命中页面 API (${result.method})，请确认页面已加载完成`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setTuneNote(`调谐失败: ${msg}`);
      }
    },
    [adapterType, currentUrl]
  );

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = window.ft8Api;
    if (!api) return;
    const args = jt9ArgsInput
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const parsedDelaySec = Number.parseFloat(delaySecInput);
    const updated = await api.updateDecoderConfig({
      jt9Path: jt9PathInput.trim(),
      jt9Args: args.length > 0 ? args : ['--ft8', '-d', '3', '-p', '15'],
      autoDelay: autoDelayInput,
      delayMs: Number.isFinite(parsedDelaySec) ? Math.round(parsedDelaySec * 1000) : undefined,
    });
    setDecoderStatus(updated);
    setSettingsOpen(false);
  };

  const handleRecalibrateNow = async () => {
    const api = window.ft8Api;
    if (!api) return;
    const updated = await api.updateDecoderConfig({ recalibrate: true });
    setDecoderStatus(updated);
    setAutoDelayInput(true);
    setSettingsOpen(false);
  };

  const handleBrowseJt9 = async () => {
    const selected = await window.ft8Api?.browseJt9Binary();
    if (selected) {
      setJt9PathInput(selected);
    }
  };

  return (
    <div className="app-shell">
      <TopBar
        currentUrl={currentUrl}
        adapterType={adapterType}
        activeBandId={activeBandId}
        monitorEnabled={monitorEnabled}
        audioMeter={audioMeter}
        decoderStatus={decoderStatus}
        onNavigate={handleNavigate}
        onReload={handleReload}
        onSelectAdapterType={setAdapterType}
        onSelectBand={handleSelectBand}
        onToggleMonitor={handleToggleMonitor}
        onToggleAutoDelay={handleToggleAutoDelay}
        onNudgeDelay={handleNudgeDelay}
        onOpenSettings={handleOpenSettings}
      />

      <main className="main-split" ref={splitContainerRef}>
        <section className="left-pane" style={{ width: `${leftPct}%` }}>
          <div
            className="webview-container"
            style={{ pointerEvents: isDragging ? 'none' : 'auto' }}
          >
            {webviewPreloadUrl ? (
              <webview
                ref={webviewRef}
                className="sdr-webview"
                src={currentUrl}
                preload={webviewPreloadUrl}
                webpreferences="contextIsolation=false,nodeIntegration=false,sandbox=false"
                allowpopups={true}
              />
            ) : (
              <div className="empty-state">正在初始化静默音频采集桥接...</div>
            )}
          </div>
          <div className="webview-footer">
            <span>{tuneNote}</span>
            <span>
              抓流模式:{' '}
              {audioMeter?.captureMode === 'worklet'
                ? 'AudioWorklet'
                : audioMeter?.captureMode === 'script-processor'
                  ? 'ScriptProcessor'
                  : '等待音频'}
            </span>
          </div>
        </section>

        <div
          className="split-divider"
          onMouseDown={() => setIsDragging(true)}
          title="拖动调整左右分屏比例"
        />

        <section className="right-pane" style={{ width: `${100 - leftPct}%` }}>
          <DecodeTable
            records={records}
            decoderStatus={decoderStatus}
            onClear={() => setRecords([])}
          />
        </section>
      </main>

      {settingsOpen && (
        <div className="modal-backdrop" onClick={() => setSettingsOpen(false)}>
          <form
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveSettings}
          >
            <h3>WSJT-X jt9 解码器配置</h3>
            <label className="field-label">
              jt9 可执行文件路径
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  className="input url-input"
                  value={jt9PathInput}
                  onChange={(e) => setJt9PathInput(e.target.value)}
                  placeholder={
                    isWin
                      ? 'C:\\WSJT\\wsjtx\\bin\\jt9.exe'
                      : '/Applications/wsjtx.app/Contents/MacOS/jt9'
                  }
                />
                <button type="button" className="btn" onClick={handleBrowseJt9}>
                  浏览...
                </button>
              </div>
            </label>
            <label className="field-label">
              命令行参数（空格分隔）
              <input
                className="input url-input"
                value={jt9ArgsInput}
                onChange={(e) => setJt9ArgsInput(e.target.value)}
              />
            </label>
            <label className="field-label">
              网络延时补偿（秒，范围 -3.0 ~ +12.0，用于对齐 WebSDR/KiwiSDR 音频延迟）
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input
                  className="input url-input"
                  type="number"
                  step="0.1"
                  min="-3"
                  max="12"
                  value={delaySecInput}
                  onChange={(e) => setDelaySecInput(e.target.value)}
                />
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', color: '#e2e8f0' }}>
                  <input
                    type="checkbox"
                    checked={autoDelayInput}
                    onChange={(e) => setAutoDelayInput(e.target.checked)}
                  />
                  实时自动矫正
                </label>
              </div>
            </label>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <button type="button" className="btn" onClick={handleRecalibrateNow}>
                立即重新自动校准
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn" onClick={() => setSettingsOpen(false)}>
                  取消
                </button>
                <button type="submit" className="btn btn-primary">
                  保存并检测
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
