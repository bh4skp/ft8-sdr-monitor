import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AudioMeterPayload,
  DecoderStatus,
  Ft8DecodeRecord,
  ProxyConfig,
  ProxyMode,
} from '../electron/shared-types';
import {
  FT8_BANDS,
  PRESET_SDR_SITES,
  SDR_DIRECTORIES,
  detectAdapterType,
  getSdrAdapter,
  type Ft8Band,
  type SdrAdapterType,
  type SdrSitePreset,
  type TuneResult,
} from './adapters';
import { DecodeTable } from './components/DecodeTable';
import { TopBar } from './components/TopBar';
import {
  loadAdifIndex,
  parseAdifText,
  saveAdifIndex,
  type AdifLogIndex,
} from './utils/adif';
import {
  createCustomSite,
  isSameSiteUrl,
  loadCustomSites,
  normalizeSiteUrl,
  saveCustomSites,
} from './utils/siteStore';
import type { ElectronWebviewElement } from './vite-env';

const MAX_RECORDS = 1000;
const WATCHDOG_STORAGE_KEY = 'ft8_watchdog_config_v1';

interface WatchdogPrefs {
  autoReconnect: boolean;
  thresholdSec: number;
}

function loadWatchdogPrefs(): WatchdogPrefs {
  try {
    const raw = localStorage.getItem(WATCHDOG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WatchdogPrefs>;
      return {
        autoReconnect: parsed.autoReconnect !== false,
        thresholdSec:
          typeof parsed.thresholdSec === 'number' && parsed.thresholdSec >= 10 && parsed.thresholdSec <= 120
            ? Math.round(parsed.thresholdSec)
            : 25,
      };
    }
  } catch {
    // Ignore storage errors
  }
  return { autoReconnect: true, thresholdSec: 25 };
}

export const App: React.FC = () => {
  const defaultSite = PRESET_SDR_SITES[0];
  const [customSites, setCustomSites] = useState<SdrSitePreset[]>(() => loadCustomSites());
  const [currentUrl, setCurrentUrl] = useState(defaultSite.url);
  const [currentPageTitle, setCurrentPageTitle] = useState(defaultSite.name);
  const [adapterType, setAdapterType] = useState<SdrAdapterType>(defaultSite.type);
  const [activeBandId, setActiveBandId] = useState<string | null>(null);
  const [webviewPreloadUrl, setWebviewPreloadUrl] = useState<string | null>(null);
  const [monitorEnabled, setMonitorEnabled] = useState(false);
  const [audioMeter, setAudioMeter] = useState<AudioMeterPayload | null>(null);
  const [decoderStatus, setDecoderStatus] = useState<DecoderStatus | null>(null);
  const [records, setRecords] = useState<Ft8DecodeRecord[]>([]);
  const [adifIndex, setAdifIndex] = useState<AdifLogIndex | null>(() => loadAdifIndex());
  const [tuneNote, setTuneNote] = useState<string>('就绪 — 请选择波段或在左侧页面启动音频');

  // Site manager modal state
  const [siteManagerOpen, setSiteManagerOpen] = useState(false);
  const [newSiteName, setNewSiteName] = useState('');
  const [newSiteUrl, setNewSiteUrl] = useState('');
  const [newSiteType, setNewSiteType] = useState<SdrAdapterType>('websdr');

  // Split pane state (50/50 default so right-hand decode table has generous space)
  const [leftPct, setLeftPct] = useState(50);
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

  // Proxy & stream watchdog state
  const [proxyConfig, setProxyConfig] = useState<ProxyConfig>({
    mode: 'system',
    proxyRules: '',
  });
  const [proxyModeInput, setProxyModeInput] = useState<ProxyMode>('system');
  const [proxyRulesInput, setProxyRulesInput] = useState('');
  const [watchdogPrefs, setWatchdogPrefs] = useState<WatchdogPrefs>(() => loadWatchdogPrefs());
  const [autoReconnectInput, setAutoReconnectInput] = useState(() => loadWatchdogPrefs().autoReconnect);
  const [reconnectSecInput, setReconnectSecInput] = useState(() => String(loadWatchdogPrefs().thresholdSec));

  const pendingRestoreBandRef = useRef<Ft8Band | null>(null);
  const lastReconnectAtRef = useRef<number>(0);

  useEffect(() => {
    const api = window.ft8Api;
    if (!api) return;

    api.getWebviewPreloadPath().then(setWebviewPreloadUrl).catch(() => {});
    api.getMonitorState().then(setMonitorEnabled).catch(() => {});
    api
      .getProxyConfig()
      .then((cfg) => {
        setProxyConfig(cfg);
        setProxyModeInput(cfg.mode);
        setProxyRulesInput(cfg.proxyRules);
      })
      .catch(() => {});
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
      setLeftPct(Math.max(25, Math.min(75, pct)));
    };
    const onUp = () => setIsDragging(false);

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isDragging]);

  // Track <webview> navigation & title so browsing websdr.org / kiwisdr directories updates URL & 1-click bookmark
  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview) return;

    const onNavigate = (ev: Event) => {
      const url = (ev as unknown as { url?: string }).url;
      if (url && /^https?:\/\//i.test(url)) {
        setCurrentUrl(url);
        setAdapterType(detectAdapterType(url));
        window.ft8Api?.resetLatencyCalibration();
      }
    };
    const onTitleUpdated = (ev: Event) => {
      const title = (ev as unknown as { title?: string }).title;
      if (title && title.trim()) {
        setCurrentPageTitle(title.trim());
      }
    };

    webview.addEventListener('did-navigate', onNavigate);
    webview.addEventListener('did-navigate-in-page', onNavigate);
    webview.addEventListener('page-title-updated', onTitleUpdated);
    return () => {
      webview.removeEventListener('did-navigate', onNavigate);
      webview.removeEventListener('did-navigate-in-page', onNavigate);
      webview.removeEventListener('page-title-updated', onTitleUpdated);
    };
  }, [webviewPreloadUrl]);

  const isCurrentBookmarked = customSites.some((s) => isSameSiteUrl(s.url, currentUrl));

  const updateCustomSites = useCallback((next: SdrSitePreset[]) => {
    setCustomSites(next);
    saveCustomSites(next);
  }, []);

  const handleToggleBookmarkCurrent = useCallback(() => {
    const liveUrl = webviewRef.current?.getURL?.() || currentUrl;
    if (!liveUrl || !/^https?:\/\//i.test(liveUrl)) return;

    const existing = customSites.find((s) => isSameSiteUrl(s.url, liveUrl));
    if (existing) {
      updateCustomSites(customSites.filter((s) => s.id !== existing.id));
      setTuneNote(`已取消收藏：${existing.name}`);
      return;
    }

    const site = createCustomSite({
      name: currentPageTitle || liveUrl,
      url: liveUrl,
      type: detectAdapterType(liveUrl),
    });
    updateCustomSites([site, ...customSites]);
    setTuneNote(`已一键收藏到下拉列表：${site.name}`);
  }, [currentUrl, currentPageTitle, customSites, updateCustomSites]);

  const handleAddCustomSite = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeSiteUrl(newSiteUrl);
    if (!normalized) return;
    const site = createCustomSite({
      name: newSiteName,
      url: normalized,
      type: newSiteType,
    });
    const deduped = customSites.filter((s) => !isSameSiteUrl(s.url, site.url));
    updateCustomSites([site, ...deduped]);
    setNewSiteName('');
    setNewSiteUrl('');
    setTuneNote(`已添加收藏站点：${site.name}`);
  };

  const handleDeleteCustomSite = useCallback(
    (id: string) => {
      updateCustomSites(customSites.filter((s) => s.id !== id));
    },
    [customSites, updateCustomSites]
  );

  const handleImportAdif = useCallback(async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseAdifText(text, file.name);
      setAdifIndex(parsed);
      saveAdifIndex(parsed);
      setTuneNote(
        `已导入 ADIF (${file.name})：${parsed.qsoCount} 条 QSO · ${parsed.workedDxcc.size} 个 DXCC · ${parsed.workedGrids.size} 个网格`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTuneNote(`导入 ADIF 失败: ${msg}`);
    }
  }, []);

  const handleClearAdif = useCallback(() => {
    setAdifIndex(null);
    saveAdifIndex(null);
    setTuneNote('已清除已导入的 ADIF 日志');
  }, []);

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
    setProxyModeInput(proxyConfig.mode);
    setProxyRulesInput(proxyConfig.proxyRules);
    setAutoReconnectInput(watchdogPrefs.autoReconnect);
    setReconnectSecInput(String(watchdogPrefs.thresholdSec));
    setSettingsOpen(true);
  }, [decoderStatus, proxyConfig, watchdogPrefs]);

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
          if (result.needsEnterKey && typeof webview.sendInputEvent === 'function') {
            // Focus the webview host first so Chromium routes Return to the focused frequency input
            try {
              webview.focus();
              webview.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
              webview.sendInputEvent({ type: 'char', keyCode: 'Return' });
              webview.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
            } catch {
              // Ignore if webview cannot accept input event
            }
          }
          setTuneNote(`已调谐 ${band.label} (${band.freqKhz} kHz USB-wide) · ${result.method}`);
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

  // Restore active FT8 band automatically after watchdog auto-reconnect or proxy change reload
  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview) return;

    let restoreTimer: number | null = null;
    const onFinishLoad = () => {
      const band = pendingRestoreBandRef.current;
      if (!band) return;
      pendingRestoreBandRef.current = null;
      restoreTimer = window.setTimeout(() => {
        void handleSelectBand(band);
      }, 1800);
    };

    webview.addEventListener('did-finish-load', onFinishLoad);
    return () => {
      webview.removeEventListener('did-finish-load', onFinishLoad);
      if (restoreTimer !== null) {
        window.clearTimeout(restoreTimer);
      }
    };
  }, [webviewPreloadUrl, handleSelectBand]);

  // Stream stall watchdog: auto-reload SDR and restore band if audio stays stalled
  useEffect(() => {
    if (!watchdogPrefs.autoReconnect) return;
    if (!audioMeter || audioMeter.stalledSec < watchdogPrefs.thresholdSec) return;

    const now = Date.now();
    if (now - lastReconnectAtRef.current < 35000) return;
    lastReconnectAtRef.current = now;

    if (activeBandId) {
      pendingRestoreBandRef.current = FT8_BANDS.find((b) => b.id === activeBandId) || null;
    }
    window.ft8Api?.resetLatencyCalibration();
    webviewRef.current?.reload();
    setTuneNote(
      `检测到音频连续断流 ${audioMeter.stalledSec.toFixed(0)}s，正在自动重连${
        activeBandId ? `并恢复 ${activeBandId}` : ''
      }...`
    );
  }, [audioMeter, watchdogPrefs.autoReconnect, watchdogPrefs.thresholdSec, activeBandId]);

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

    // Save watchdog preferences
    const parsedReconnectSec = Number.parseInt(reconnectSecInput, 10);
    const nextWatchdog: WatchdogPrefs = {
      autoReconnect: autoReconnectInput,
      thresholdSec: Number.isFinite(parsedReconnectSec)
        ? Math.max(10, Math.min(120, parsedReconnectSec))
        : 25,
    };
    setWatchdogPrefs(nextWatchdog);
    try {
      localStorage.setItem(WATCHDOG_STORAGE_KEY, JSON.stringify(nextWatchdog));
    } catch {
      // Ignore
    }

    // Apply proxy config if changed
    const nextProxy: ProxyConfig = {
      mode: proxyModeInput,
      proxyRules: proxyRulesInput.trim(),
    };
    const proxyChanged =
      nextProxy.mode !== proxyConfig.mode || nextProxy.proxyRules !== proxyConfig.proxyRules;
    if (proxyChanged) {
      const applied = await api.setProxyConfig(nextProxy);
      setProxyConfig(applied);
      window.ft8Api?.resetLatencyCalibration();
      if (activeBandId) {
        pendingRestoreBandRef.current = FT8_BANDS.find((b) => b.id === activeBandId) || null;
      }
      webviewRef.current?.reload();
      setTuneNote(
        applied.mode === 'custom' && applied.proxyRules
          ? `已切换代理 (${applied.proxyRules}) 并重新加载 SDR`
          : applied.mode === 'direct'
            ? '已切换为直连模式并重新加载 SDR'
            : '已切换为跟随系统代理并重新加载 SDR'
      );
    }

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
        customSites={customSites}
        isCurrentBookmarked={isCurrentBookmarked}
        adapterType={adapterType}
        activeBandId={activeBandId}
        monitorEnabled={monitorEnabled}
        audioMeter={audioMeter}
        decoderStatus={decoderStatus}
        onNavigate={handleNavigate}
        onReload={handleReload}
        onToggleBookmarkCurrent={handleToggleBookmarkCurrent}
        onOpenSiteManager={() => setSiteManagerOpen(true)}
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
            adifIndex={adifIndex}
            activeBand={activeBandId}
            onImportAdif={handleImportAdif}
            onClearAdif={handleClearAdif}
            onClear={() => setRecords([])}
          />
        </section>
      </main>

      {siteManagerOpen && (
        <div className="modal-backdrop" onClick={() => setSiteManagerOpen(false)}>
          <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>SDR 站点收藏与官方目录</h3>
              <button type="button" className="btn" onClick={() => setSiteManagerOpen(false)}>
                关闭
              </button>
            </div>

            <div className="dir-links-row">
              {SDR_DIRECTORIES.map((dir) => (
                <button
                  key={dir.id}
                  type="button"
                  className="btn"
                  title={dir.description}
                  onClick={() => {
                    handleNavigate(dir.url);
                    setSiteManagerOpen(false);
                  }}
                >
                  🌐 {dir.name}
                </button>
              ))}
            </div>
            <div className="hint-text">
              提示：点开官方目录后，直接在左侧网页点击任意 WebSDR / KiwiSDR 站点，再点顶部「☆ 收藏」即可一键加入下拉清单。
            </div>

            <form className="add-site-form" onSubmit={handleAddCustomSite}>
              <input
                className="input"
                placeholder="站点名称（如：JA1 WebSDR）"
                value={newSiteName}
                onChange={(e) => setNewSiteName(e.target.value)}
              />
              <input
                className="input url-input"
                placeholder="站点地址（如：http://xxx:8901/ 或 :8073/）"
                value={newSiteUrl}
                onChange={(e) => {
                  const val = e.target.value;
                  setNewSiteUrl(val);
                  if (val.trim()) {
                    setNewSiteType(detectAdapterType(val));
                  }
                }}
                required
              />
              <select
                className="select"
                value={newSiteType}
                onChange={(e) => setNewSiteType(e.target.value as SdrAdapterType)}
              >
                <option value="websdr">WebSDR</option>
                <option value="kiwisdr">KiwiSDR</option>
              </select>
              <button type="submit" className="btn btn-primary">
                添加
              </button>
            </form>

            <div className="saved-sites-list">
              {customSites.length === 0 ? (
                <div className="hint-text" style={{ padding: '12px 0', textAlign: 'center' }}>
                  暂无自定义收藏站点，可在上方手动添加或在浏览任意站点时点击「☆ 收藏」。
                </div>
              ) : (
                customSites.map((site) => (
                  <div key={site.id} className="saved-site-item">
                    <div className="saved-site-info">
                      <div className="saved-site-name">
                        <span>{site.name}</span>
                        <span className="badge">{site.type === 'kiwisdr' ? 'KiwiSDR' : 'WebSDR'}</span>
                      </div>
                      <div className="saved-site-url">{site.url}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => {
                          handleNavigate(site.url, site.type);
                          setSiteManagerOpen(false);
                        }}
                      >
                        打开
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => handleDeleteCustomSite(site.id)}
                      >
                        删除
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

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
            <label className="field-label">
              网络代理（海外 WebSDR 丢包/断流时建议开启，立即生效并重连）
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <select
                  className="select"
                  value={proxyModeInput}
                  onChange={(e) => setProxyModeInput(e.target.value as ProxyMode)}
                >
                  <option value="system">跟随系统代理（推荐）</option>
                  <option value="direct">直连（不用代理）</option>
                  <option value="custom">手动指定代理</option>
                </select>
                {proxyModeInput === 'custom' && (
                  <input
                    className="input url-input"
                    value={proxyRulesInput}
                    onChange={(e) => setProxyRulesInput(e.target.value)}
                    placeholder="例如 http://127.0.0.1:7890 或 socks5://127.0.0.1:1080"
                  />
                )}
              </div>
            </label>
            <label className="field-label">
              断流自动重连看门狗（持续断流后自动刷新并恢复当前波段）
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#e2e8f0' }}>
                  <input
                    type="checkbox"
                    checked={autoReconnectInput}
                    onChange={(e) => setAutoReconnectInput(e.target.checked)}
                  />
                  启用自动重连
                </label>
                <span style={{ color: '#94a3b8' }}>断流超过</span>
                <input
                  className="input"
                  style={{ width: 68 }}
                  type="number"
                  min="10"
                  max="120"
                  value={reconnectSecInput}
                  onChange={(e) => setReconnectSecInput(e.target.value)}
                  disabled={!autoReconnectInput}
                />
                <span style={{ color: '#94a3b8' }}>秒触发</span>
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
