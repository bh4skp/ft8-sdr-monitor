import React, { useEffect, useState } from 'react';
import type { AudioMeterPayload, DecoderStatus } from '../../electron/shared-types';
import {
  FT8_BANDS,
  PRESET_SDR_SITES,
  SDR_DIRECTORIES,
  type Ft8Band,
  type SdrAdapterType,
  type SdrSitePreset,
} from '../adapters';
import { isSameSiteUrl } from '../utils/siteStore';

interface TopBarProps {
  currentUrl: string;
  customSites: SdrSitePreset[];
  isCurrentBookmarked: boolean;
  adapterType: SdrAdapterType;
  activeBandId: string | null;
  monitorEnabled: boolean;
  audioMeter: AudioMeterPayload | null;
  decoderStatus: DecoderStatus | null;
  onNavigate: (url: string, forcedType?: SdrAdapterType) => void;
  onReload: () => void;
  onToggleBookmarkCurrent: () => void;
  onOpenSiteManager: () => void;
  onSelectAdapterType: (type: SdrAdapterType) => void;
  onSelectBand: (band: Ft8Band) => void;
  onToggleMonitor: () => void;
  onToggleAutoDelay: () => void;
  onNudgeDelay: (deltaMs: number) => void;
  onOpenSettings: () => void;
}

function formatUtcClock(nowMs: number): { clock: string; slotSec: number; remaining: number; pct: number } {
  const d = new Date(nowMs);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  const slotMs = nowMs % 15000;
  const slotSec = slotMs / 1000;
  const remaining = Math.max(0, 15 - slotSec);
  const pct = (slotMs / 15000) * 100;
  return { clock: `${hh}:${mm}:${ss}`, slotSec, remaining, pct };
}

export const TopBar: React.FC<TopBarProps> = ({
  currentUrl,
  customSites,
  isCurrentBookmarked,
  adapterType,
  activeBandId,
  monitorEnabled,
  audioMeter,
  decoderStatus,
  onNavigate,
  onReload,
  onToggleBookmarkCurrent,
  onOpenSiteManager,
  onSelectAdapterType,
  onSelectBand,
  onToggleMonitor,
  onToggleAutoDelay,
  onNudgeDelay,
  onOpenSettings,
}) => {
  const [urlInput, setUrlInput] = useState(currentUrl);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setUrlInput(currentUrl);
  }, [currentUrl]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 100);
    return () => window.clearInterval(id);
  }, []);

  const delayMs = decoderStatus?.delayMs ?? 2000;
  const delaySecStr = `${delayMs >= 0 ? '+' : ''}${(delayMs / 1000).toFixed(1)}s`;
  const autoDelay = decoderStatus?.autoDelay ?? true;
  const delayState = decoderStatus?.delayState ?? 'searching';
  const delayDotClass =
    delayState === 'locked' ? 'ok' : delayState === 'manual' ? 'info' : 'busy';
  const delayTooltip = [
    `网络延时补偿: ${delaySecStr} (${autoDelay ? (delayState === 'locked' ? '自动已锁定' : '自动校准中') : '手动固定'})`,
    decoderStatus?.lastMedianDt !== null && decoderStatus?.lastMedianDt !== undefined
      ? `上周期 DT 中位数: ${decoderStatus.lastMedianDt >= 0 ? '+' : ''}${decoderStatus.lastMedianDt.toFixed(2)}s`
      : '等待解码信号以自动锁定 DT',
    '点击 -/+ 可手动微调 0.5s，点击 自动/手动 可切换模式',
  ].join('\n');

  const utc = formatUtcClock(nowMs);
  const audioFresh = audioMeter !== null && nowMs - audioMeter.timestamp < 1500;
  const audioDb = audioFresh && audioMeter ? audioMeter.db : -96;
  // Map -60 dBFS .. 0 dBFS to 0% .. 100%
  const audioPct = audioFresh ? Math.max(2, Math.min(100, ((audioDb + 60) / 60) * 100)) : 0;

  const matchedCustom = customSites.find((s) => isSameSiteUrl(s.url, currentUrl));
  const matchedPresetSite = PRESET_SDR_SITES.find((s) => isSameSiteUrl(s.url, currentUrl));
  const matchedDir = SDR_DIRECTORIES.find((d) => isSameSiteUrl(d.url, currentUrl));
  const selectedSiteId =
    matchedCustom?.id ?? matchedPresetSite?.id ?? matchedDir?.id ?? '__custom__';

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    onNavigate(normalized);
  };

  const handlePresetChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    const custom = customSites.find((s) => s.id === val);
    if (custom) {
      onNavigate(custom.url, custom.type);
      return;
    }
    const preset = PRESET_SDR_SITES.find((s) => s.id === val);
    if (preset) {
      onNavigate(preset.url, preset.type);
      return;
    }
    const dir = SDR_DIRECTORIES.find((d) => d.id === val);
    if (dir) {
      onNavigate(dir.url);
    }
  };

  const decoderDotClass = !decoderStatus?.available
    ? 'err'
    : decoderStatus.decoding
      ? 'busy'
      : 'ok';

  const decoderLabel = !decoderStatus?.available
    ? 'jt9 未就绪'
    : decoderStatus.decoding
      ? 'jt9 解码中...'
      : 'jt9 就绪';

  const isMac = window.ft8Api?.platform === 'darwin';

  return (
    <header className="topbar">
      {/* Row 1: Site selector, custom URL, adapter selector, silent/monitor toggle, jt9 status */}
      <div className={`topbar-row${isMac ? ' titlebar-safe' : ''}`}>
        <select
          className="select site-select"
          value={selectedSiteId}
          onChange={handlePresetChange}
          title="选择收藏站点、预置站点或打开官方 SDR 目录"
        >
          {customSites.length > 0 && (
            <optgroup label="★ 我的收藏">
              {customSites.map((site) => (
                <option key={site.id} value={site.id}>
                  ★ {site.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="预置站点">
            {PRESET_SDR_SITES.map((site) => (
              <option key={site.id} value={site.id}>
                {site.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="🌐 官方站点目录（点开后可一键收藏）">
            {SDR_DIRECTORIES.map((dir) => (
              <option key={dir.id} value={dir.id}>
                🌐 {dir.name}
              </option>
            ))}
          </optgroup>
          {selectedSiteId === '__custom__' && <option value="__custom__">当前自定义站点</option>}
        </select>

        <form className="url-form" onSubmit={handleUrlSubmit}>
          <input
            className="input url-input"
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="输入 WebSDR 或 KiwiSDR 地址，或从左侧打开官方目录"
          />
          <button type="submit" className="btn btn-primary">
            打开
          </button>
          <button type="button" className="btn" onClick={onReload} title="刷新 SDR 页面">
            刷新
          </button>
          <button
            type="button"
            className={`btn ${isCurrentBookmarked ? 'btn-bookmarked' : ''}`}
            onClick={onToggleBookmarkCurrent}
            title={
              isCurrentBookmarked
                ? '已收藏在下拉清单中（点击取消收藏）'
                : '将当前打开的 WebSDR/KiwiSDR 一键收藏到下拉列表'
            }
          >
            {isCurrentBookmarked ? '★ 已收藏' : '☆ 收藏'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={onOpenSiteManager}
            title="管理收藏的 WebSDR / KiwiSDR 站点或浏览官方目录"
          >
            站点
          </button>
        </form>

        <select
          className="select"
          value={adapterType}
          onChange={(e) => onSelectAdapterType(e.target.value as SdrAdapterType)}
          title="调频脚本适配器类型"
        >
          <option value="websdr">适配器: WebSDR</option>
          <option value="kiwisdr">适配器: KiwiSDR</option>
        </select>

        <button
          type="button"
          className={`btn ${monitorEnabled ? 'btn-monitor-live' : 'btn-monitor-silent'}`}
          onClick={onToggleMonitor}
          title="切换静默抓流与本地监听（仅控制本应用音频，不影响系统其他软件）"
        >
          {monitorEnabled ? '🔊 监听中' : '🔇 静默抓流'}
        </button>

        <button
          type="button"
          className="status-pill"
          onClick={onOpenSettings}
          title={decoderStatus?.jt9Path || '配置 jt9 解码器路径'}
        >
          <span className={`status-dot ${decoderDotClass}`} />
          <span>{decoderLabel}</span>
        </button>
      </div>

      {/* Row 2: FT8 Band shortcuts + UTC 15s countdown + Audio level meter */}
      <div className="topbar-row">
        <div className="band-group">
          {FT8_BANDS.map((band) => (
            <button
              key={band.id}
              type="button"
              className={`band-btn ${activeBandId === band.id ? 'active' : ''}`}
              onClick={() => onSelectBand(band)}
              title={`切换至 ${band.label} FT8 (${band.freqKhz} kHz USB)`}
            >
              {band.label} ({band.freqKhz})
            </button>
          ))}
        </div>

        <div className="telemetry-group">
          <div className="widget-box delay-widget" title={delayTooltip}>
            <span className={`status-dot ${delayDotClass}`} />
            <span className="widget-label">延时 {delaySecStr}</span>
            <button
              type="button"
              className="delay-mini-btn"
              onClick={() => onNudgeDelay(-500)}
              title="延时补偿 -0.5s（切换为手动）"
            >
              -
            </button>
            <button
              type="button"
              className="delay-mini-btn"
              onClick={() => onNudgeDelay(500)}
              title="延时补偿 +0.5s（切换为手动）"
            >
              +
            </button>
            <button
              type="button"
              className={`delay-mode-btn ${autoDelay ? 'active' : ''}`}
              onClick={onToggleAutoDelay}
              title={autoDelay ? '当前：实时自动校准延时（点击切换手动）' : '当前：手动延时（点击恢复自动校准）'}
            >
              {autoDelay ? '自动' : '手动'}
            </button>
          </div>

          <div className="widget-box" title="UTC 时间与 FT8 15 秒槽位倒计时">
            <span className="widget-label">UTC {utc.clock}</span>
            <div className="progress-track">
              <div className="progress-fill-utc" style={{ width: `${utc.pct.toFixed(1)}%` }} />
            </div>
            <span className="widget-label" style={{ minWidth: 38, textAlign: 'right' }}>
              -{utc.remaining.toFixed(1)}s
            </span>
          </div>

          <div className="widget-box" title="静默音频采集实时电平（确认有音频流入）">
            <span className="widget-label">AF</span>
            <div className="progress-track" style={{ width: 76 }}>
              <div className="progress-fill-audio" style={{ width: `${audioPct.toFixed(1)}%` }} />
            </div>
            <span className="widget-label" style={{ minWidth: 74, textAlign: 'right' }}>
              {audioFresh && audioMeter
                ? `${audioDb.toFixed(0)}dB · ${(audioMeter.sampleRate / 1000).toFixed(0)}k`
                : '无音频流'}
            </span>
          </div>

          {audioMeter && (
            <button
              type="button"
              className={`widget-box health-widget ${
                audioMeter.stalledSec >= 4
                  ? 'health-err'
                  : audioMeter.dropoutCount15s > 0
                    ? 'health-warn'
                    : 'health-ok'
              }`}
              onClick={onOpenSettings}
              title={[
                `近15秒音频流健康度: ${audioMeter.healthPct}%`,
                `卡顿次数: ${audioMeter.dropoutCount15s} 次（累计中断 ${(audioMeter.dropoutMs15s / 1000).toFixed(1)}s）`,
                audioMeter.stalledSec >= 2 ? `当前连续断流: ${audioMeter.stalledSec.toFixed(1)}s` : '当前音频流连续正常',
                '点击可配置网络代理或断流自动重连',
              ].join('\n')}
            >
              <span
                className={`status-dot ${
                  audioMeter.stalledSec >= 4
                    ? 'err'
                    : audioMeter.dropoutCount15s > 0
                      ? 'busy'
                      : 'ok'
                }`}
              />
              <span className="widget-label">
                {audioMeter.stalledSec >= 4
                  ? `断流 ${audioMeter.stalledSec.toFixed(0)}s`
                  : audioMeter.dropoutCount15s > 0
                    ? `卡顿 ${audioMeter.dropoutCount15s}次 (-${(audioMeter.dropoutMs15s / 1000).toFixed(1)}s)`
                    : `流稳 ${audioMeter.healthPct}%`}
              </span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
