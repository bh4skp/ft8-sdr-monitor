export type SdrAdapterType = 'websdr' | 'kiwisdr';

export interface SdrSitePreset {
  id: string;
  name: string;
  url: string;
  type: SdrAdapterType;
  region: string;
  isCustom?: boolean;
}

export interface SdrDirectoryLink {
  id: string;
  name: string;
  url: string;
  description: string;
}

export const SDR_DIRECTORIES: SdrDirectoryLink[] = [
  {
    id: 'dir-websdr-org',
    name: 'WebSDR 官方目录 (websdr.org)',
    url: 'http://websdr.org/',
    description: '全球 PA3FWM WebSDR 官方实时列表',
  },
  {
    id: 'dir-kiwisdr-map',
    name: 'KiwiSDR 全球地图 (rx.linkfanel.net)',
    url: 'http://rx.linkfanel.net/',
    description: '按地理位置浏览全球 KiwiSDR 与 WebSDR',
  },
  {
    id: 'dir-kiwisdr-public',
    name: 'KiwiSDR 官方列表 (kiwisdr.com/public)',
    url: 'http://kiwisdr.com/public/',
    description: 'KiwiSDR 官方公开接收机目录',
  },
];

export interface Ft8Band {
  id: string;
  label: string;
  freqKhz: number;
}

export interface TuneResult {
  ok: boolean;
  method: string;
  needsEnterKey?: boolean;
  needsUrlFallback?: boolean;
  fallbackUrl?: string;
}

export interface SdrAdapter {
  readonly type: SdrAdapterType;
  readonly displayName: string;
  /** Returns an IIFE JS string to execute inside the <webview> to tune to freqKhz in USB mode. */
  buildTuneScript: (freqKhz: number) => string;
  /** Optional URL fallback when JS API injection is unavailable (e.g., KiwiSDR ?f=14074usb). */
  buildFallbackUrl?: (currentUrl: string, freqKhz: number) => string | null;
}

export const FT8_BANDS: Ft8Band[] = [
  { id: '40m', label: '40m', freqKhz: 7074 },
  { id: '30m', label: '30m', freqKhz: 10136 },
  { id: '20m', label: '20m', freqKhz: 14074 },
  { id: '17m', label: '17m', freqKhz: 18100 },
  { id: '15m', label: '15m', freqKhz: 21074 },
  { id: '12m', label: '12m', freqKhz: 24915 },
  { id: '10m', label: '10m', freqKhz: 28074 },
];

export const PRESET_SDR_SITES: SdrSitePreset[] = [
  {
    id: 'kfs-websdr',
    name: 'KFS WebSDR (Half Moon Bay, CA)',
    url: 'http://websdr1.kfsdr.com:8901/',
    type: 'websdr',
    region: 'US West',
  },
  {
    id: 'utah-websdr',
    name: 'Northern Utah WebSDR #1',
    url: 'http://websdr1.sdrutah.org:8901/',
    type: 'websdr',
    region: 'US West',
  },
  {
    id: 'twente-websdr',
    name: 'University of Twente WebSDR',
    url: 'http://websdr.ewi.utwente.nl:8901/',
    type: 'websdr',
    region: 'EU',
  },
  {
    id: 'kfs-kiwisdr',
    name: 'KFS KiwiSDR (Half Moon Bay, CA)',
    url: 'http://kfs.kiwisdr.com:8073/',
    type: 'kiwisdr',
    region: 'US West',
  },
];
