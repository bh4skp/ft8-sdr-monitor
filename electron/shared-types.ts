export interface AudioPcmChunk {
  samples: Float32Array;
  sampleRate: number;
  rms: number;
  peak: number;
  timestamp: number;
}

export interface AudioMeterPayload {
  rms: number;
  peak: number;
  db: number;
  sampleRate: number;
  active: boolean;
  captureMode: 'worklet' | 'script-processor' | 'none';
  timestamp: number;
  dropoutCount15s: number;
  dropoutMs15s: number;
  healthPct: number;
  stalledSec: number;
}

export type ProxyMode = 'system' | 'direct' | 'custom';

export interface ProxyConfig {
  mode: ProxyMode;
  proxyRules: string;
  proxyBypassRules?: string;
}

export interface Ft8DecodeRecord {
  id: string;
  utc: string; // HHMMSS
  db: number;
  dt: number;
  freq: number;
  message: string;
  isCq: boolean;
  band?: string;
  dialFreqKhz?: number;
  decodedAt: number;
}

export type DelayState = 'searching' | 'locked' | 'manual';

export interface DecoderStatus {
  available: boolean;
  jt9Path: string;
  jt9Args: string[];
  decoding: boolean;
  lastError: string | null;
  lastSlotUtc: string | null;
  totalDecoded: number;
  delayMs: number;
  autoDelay: boolean;
  delayState: DelayState;
  lastMedianDt: number | null;
}

export interface DecoderConfigUpdate {
  jt9Path?: string;
  jt9Args?: string[];
  delayMs?: number;
  autoDelay?: boolean;
  recalibrate?: boolean;
}
