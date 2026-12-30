import { contextBridge, ipcRenderer } from 'electron';
import type {
  AudioMeterPayload,
  DecoderConfigUpdate,
  DecoderStatus,
  Ft8DecodeRecord,
  ProxyConfig,
} from './shared-types';

export interface Ft8ElectronApi {
  platform: NodeJS.Platform;
  getWebviewPreloadPath: () => Promise<string>;
  getMonitorState: () => Promise<boolean>;
  setMonitorState: (enabled: boolean) => Promise<boolean>;
  getDecoderStatus: () => Promise<DecoderStatus>;
  updateDecoderConfig: (update: DecoderConfigUpdate) => Promise<DecoderStatus>;
  browseJt9Binary: () => Promise<string | null>;
  getProxyConfig: () => Promise<ProxyConfig>;
  setProxyConfig: (config: ProxyConfig) => Promise<ProxyConfig>;
  setBandContext: (band?: string, dialFreqKhz?: number) => void;
  resetLatencyCalibration: () => void;
  onAudioMeter: (cb: (payload: AudioMeterPayload) => void) => () => void;
  onFt8Decodes: (cb: (records: Ft8DecodeRecord[]) => void) => () => void;
  onDecoderStatus: (cb: (status: DecoderStatus) => void) => () => void;
}

const api: Ft8ElectronApi = {
  platform: process.platform,
  getWebviewPreloadPath: () => ipcRenderer.invoke('app:get-webview-preload'),
  getMonitorState: () => ipcRenderer.invoke('audio:get-monitor-state'),
  setMonitorState: (enabled: boolean) => ipcRenderer.invoke('audio:set-monitor', enabled),
  getDecoderStatus: () => ipcRenderer.invoke('decoder:get-status'),
  updateDecoderConfig: (update: DecoderConfigUpdate) =>
    ipcRenderer.invoke('decoder:update-config', update),
  browseJt9Binary: () => ipcRenderer.invoke('dialog:select-jt9'),
  getProxyConfig: () => ipcRenderer.invoke('proxy:get-config'),
  setProxyConfig: (config: ProxyConfig) => ipcRenderer.invoke('proxy:set-config', config),
  setBandContext: (band?: string, dialFreqKhz?: number) => {
    ipcRenderer.send('decoder:set-band', { band, dialFreqKhz });
  },
  resetLatencyCalibration: () => {
    ipcRenderer.send('decoder:reset-calibration');
  },
  onAudioMeter: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: AudioMeterPayload) => cb(payload);
    ipcRenderer.on('audio:meter', listener);
    return () => ipcRenderer.removeListener('audio:meter', listener);
  },
  onFt8Decodes: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, records: Ft8DecodeRecord[]) => cb(records);
    ipcRenderer.on('ft8:decodes', listener);
    return () => ipcRenderer.removeListener('ft8:decodes', listener);
  },
  onDecoderStatus: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, status: DecoderStatus) => cb(status);
    ipcRenderer.on('decoder:status', listener);
    return () => ipcRenderer.removeListener('decoder:status', listener);
  },
};

contextBridge.exposeInMainWorld('ft8Api', api);
