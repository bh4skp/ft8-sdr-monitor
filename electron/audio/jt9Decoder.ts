import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  DecoderConfigUpdate,
  DecoderStatus,
  DelayState,
  Ft8DecodeRecord,
} from '../shared-types';
import { StreamingResampler } from './resampler';
import { writeMonoPcm16Wav } from './wavWriter';

const SAMPLE_RATE = 12000;
const SLOT_SECONDS = 15;
const SLOT_MS = SLOT_SECONDS * 1000;
const SLOT_SAMPLES = SAMPLE_RATE * SLOT_SECONDS; // 180,000 samples

// 60-second continuous ring buffer so we can slice delayed slots and run coarse latency search
const RING_SECONDS = 60;
const RING_SAMPLES = SAMPLE_RATE * RING_SECONDS; // 720,000 samples (~1.44 MB)

const MIN_DELAY_MS = -3000;
const MAX_DELAY_MS = 12000;
const DEFAULT_DELAY_MS = 2000; // Typical WebSDR/KiwiSDR latency is ~1.5-4.0s
const SLOT_SETTLE_MARGIN_MS = 250;
// Candidate offsets spaced by 2.5s cover -2.0s .. +12.0s given jt9's ~±2.0s DT capture window
const COARSE_PROBE_OFFSETS_MS = [0, 2500, 5000, 7500, 10000, -1500];

function detectDefaultJt9Path(): string {
  if (process.env.WSJTX_JT9_PATH && process.env.WSJTX_JT9_PATH.trim()) {
    return process.env.WSJTX_JT9_PATH.trim();
  }

  if (process.platform === 'win32') {
    const candidates = [
      'C:\\WSJT\\wsjtx\\bin\\jt9.exe',
      'C:\\Program Files\\WSJT\\wsjtx\\bin\\jt9.exe',
      'C:\\Program Files (x86)\\WSJT\\wsjtx\\bin\\jt9.exe',
      'D:\\WSJT\\wsjtx\\bin\\jt9.exe',
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
    // Check system PATH for jt9.exe
    const pathEnv = process.env.PATH || process.env.Path || '';
    for (const dir of pathEnv.split(path.delimiter)) {
      if (!dir) continue;
      const candidate = path.join(dir, 'jt9.exe');
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return 'C:\\WSJT\\wsjtx\\bin\\jt9.exe';
  }

  if (process.platform === 'darwin') {
    return '/Applications/wsjtx.app/Contents/MacOS/jt9';
  }

  return '/usr/bin/jt9';
}

export const DEFAULT_JT9_PATH = detectDefaultJt9Path();
export const DEFAULT_JT9_ARGS = ['--ft8', '-d', '3', '-p', '15'];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatUtcWavBaseName(slotStartMs: number): { filename: string; utcLabel: string } {
  const d = new Date(slotStartMs);
  const yy = pad2(d.getUTCFullYear() % 100);
  const mm = pad2(d.getUTCMonth() + 1);
  const dd = pad2(d.getUTCDate());
  const hh = pad2(d.getUTCHours());
  const mi = pad2(d.getUTCMinutes());
  const ss = pad2(d.getUTCSeconds());
  return {
    filename: `${yy}${mm}${dd}_${hh}${mi}${ss}.wav`,
    utcLabel: `${hh}${mi}${ss}`,
  };
}

function computeMedian(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function computePcm16Rms(samples: Int16Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  // Stride by 4 for fast energy check
  let count = 0;
  for (let i = 0; i < samples.length; i += 4) {
    const v = samples[i] / 32768;
    sumSq += v * v;
    count++;
  }
  return count > 0 ? Math.sqrt(sumSq / count) : 0;
}

/**
 * Parses a single jt9 --ft8 stdout line, e.g.:
 *   180500 -12  0.2 1423 ~  CQ K1ABC FN42
 *   180500   3 -0.4  812 ~  W1AW K1ABC -05
 */
export function parseJt9Line(
  line: string,
  fallbackUtc: string,
  meta?: { band?: string; dialFreqKhz?: number }
): Ft8DecodeRecord | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('<DecodeFinished>')) {
    return null;
  }

  const match = trimmed.match(
    /^(\d{6})\s+(-?\d+)\s+(-?\d+\.\d+)\s+(\d+)\s+[~+#@:]\s+(.+)$/
  );
  if (!match) {
    return null;
  }

  const [, utc, dbStr, dtStr, freqStr, rawMessage] = match;
  const message = rawMessage.trim();
  if (!message) return null;

  const db = Number.parseInt(dbStr, 10);
  const dt = Number.parseFloat(dtStr);
  const freq = Number.parseInt(freqStr, 10);
  const isCq = /^(CQ\b|QRZ\b)/i.test(message);

  return {
    id: `${utc || fallbackUtc}-${freq}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    utc: utc || fallbackUtc,
    db,
    dt,
    freq,
    message,
    isCq,
    band: meta?.band,
    dialFreqKhz: meta?.dialFreqKhz,
    decodedAt: Date.now(),
  };
}

export class Ft8SlotDecoder {
  private readonly resampler = new StreamingResampler(SAMPLE_RATE);
  private jt9Path = DEFAULT_JT9_PATH;
  private jt9Args = [...DEFAULT_JT9_ARGS];
  private available = false;
  private decodingCount = 0;
  private lastError: string | null = null;
  private lastSlotUtc: string | null = null;
  private totalDecoded = 0;

  // Continuous 60s ring buffer anchored to wall-clock ms
  private readonly ring = new Int16Array(RING_SAMPLES);
  private writeSampleIndex = 0;
  private firstValidSample = 0;
  private anchorTimeMs = 0;
  private hasAudioAnchor = false;

  // Real-time latency compensation state
  private delayMs = DEFAULT_DELAY_MS;
  private autoDelay = true;
  private delayState: DelayState = 'searching';
  private lastMedianDt: number | null = null;
  private consecutiveEmptySlots = 0;
  private probing = false;
  private lastProbeAtMs = 0;

  private lastScheduledSlotMs = 0;
  private slotTimer: NodeJS.Timeout | null = null;

  private activeBand?: string;
  private activeDialFreqKhz?: number;

  private readonly onDecodes: (records: Ft8DecodeRecord[]) => void;
  private readonly onStatus: (status: DecoderStatus) => void;

  constructor(options: {
    onDecodes: (records: Ft8DecodeRecord[]) => void;
    onStatus: (status: DecoderStatus) => void;
  }) {
    this.onDecodes = options.onDecodes;
    this.onStatus = options.onStatus;
    this.checkBinary();
  }

  public start(): void {
    if (this.slotTimer) return;
    const now = Date.now();
    this.lastScheduledSlotMs =
      Math.floor((now - this.delayMs - SLOT_SETTLE_MARGIN_MS) / SLOT_MS) * SLOT_MS - SLOT_MS;

    // Poll every 150ms to slice UTC 15s slots shifted by current network delayMs
    this.slotTimer = setInterval(() => {
      this.checkAndDispatchSlot();
    }, 150);
  }

  public stop(): void {
    if (this.slotTimer) {
      clearInterval(this.slotTimer);
      this.slotTimer = null;
    }
  }

  public setBandContext(band?: string, dialFreqKhz?: number): void {
    this.activeBand = band;
    this.activeDialFreqKhz = dialFreqKhz;
  }

  public resetCalibration(): void {
    if (this.autoDelay) {
      this.delayState = 'searching';
      this.consecutiveEmptySlots = 0;
      this.lastMedianDt = null;
      this.lastProbeAtMs = 0;
      this.emitStatus();
    }
  }

  public updateConfig(update: DecoderConfigUpdate): DecoderStatus {
    if (update.jt9Path && update.jt9Path.trim()) {
      this.jt9Path = update.jt9Path.trim();
    }
    if (update.jt9Args && update.jt9Args.length > 0) {
      this.jt9Args = update.jt9Args;
    }
    if (typeof update.autoDelay === 'boolean') {
      this.autoDelay = update.autoDelay;
      if (!this.autoDelay) {
        this.delayState = 'manual';
      } else {
        this.delayState = this.lastMedianDt !== null ? 'locked' : 'searching';
        this.consecutiveEmptySlots = 0;
      }
    }
    if (typeof update.delayMs === 'number' && Number.isFinite(update.delayMs)) {
      this.delayMs = clamp(Math.round(update.delayMs), MIN_DELAY_MS, MAX_DELAY_MS);
      if (update.autoDelay === undefined && !this.autoDelay) {
        this.delayState = 'manual';
      }
    }
    if (update.recalibrate) {
      this.autoDelay = true;
      this.delayState = 'searching';
      this.consecutiveEmptySlots = 0;
      this.lastMedianDt = null;
      this.lastProbeAtMs = 0;
      // Trigger immediate coarse probe on buffered audio if available
      if (this.hasAudioAnchor) {
        const latestCompletedSlot =
          Math.floor((Date.now() - SLOT_SETTLE_MARGIN_MS) / SLOT_MS) * SLOT_MS - SLOT_MS;
        void this.runCoarseLatencySearch(latestCompletedSlot, null);
      }
    }

    this.checkBinary();
    this.emitStatus();
    return this.getStatus();
  }

  public checkBinary(): boolean {
    try {
      fs.accessSync(this.jt9Path, fs.constants.X_OK);
      this.available = true;
      if (this.lastError?.includes('未找到 jt9')) {
        this.lastError = null;
      }
    } catch {
      this.available = false;
      this.lastError = `未找到 jt9 解码器：${this.jt9Path}（请安装 WSJT-X 或在设置中指定路径）`;
    }
    return this.available;
  }

  public getStatus(): DecoderStatus {
    return {
      available: this.available,
      jt9Path: this.jt9Path,
      jt9Args: [...this.jt9Args],
      decoding: this.decodingCount > 0,
      lastError: this.lastError,
      lastSlotUtc: this.lastSlotUtc,
      totalDecoded: this.totalDecoded,
      delayMs: this.delayMs,
      autoDelay: this.autoDelay,
      delayState: this.delayState,
      lastMedianDt: this.lastMedianDt,
    };
  }

  public pushAudio(samples: Float32Array, sourceRate: number, chunkEndTimeMs = Date.now()): void {
    const pcm12k = this.resampler.process(samples, sourceRate);
    if (pcm12k.length === 0) return;

    const chunkDurationMs = (pcm12k.length / SAMPLE_RATE) * 1000;
    const chunkStartMs = chunkEndTimeMs - chunkDurationMs;

    if (!this.hasAudioAnchor) {
      this.writeSampleIndex = 0;
      this.firstValidSample = 0;
      this.anchorTimeMs = chunkStartMs;
      this.hasAudioAnchor = true;
    } else {
      const expectedStartMs = this.anchorTimeMs + (this.writeSampleIndex / SAMPLE_RATE) * 1000;
      const driftMs = chunkStartMs - expectedStartMs;

      if (Math.abs(driftMs) <= 450) {
        // Gently track small clock skew between WebAudio and system UTC without gaps/clicks
        this.anchorTimeMs += driftMs * 0.05;
      } else if (driftMs > 450 && driftMs < 30000) {
        // Audio paused briefly: zero-fill the gap so timestamps remain accurate
        const gapSamples = Math.round((driftMs / 1000) * SAMPLE_RATE);
        this.writeZeros(gapSamples);
      } else {
        // Large jump (>30s or backward): re-anchor fresh
        this.firstValidSample = this.writeSampleIndex;
        this.anchorTimeMs = chunkStartMs - (this.writeSampleIndex / SAMPLE_RATE) * 1000;
      }
    }

    this.writePcm(pcm12k);
  }

  private writePcm(pcm: Int16Array): void {
    const len = pcm.length;
    let pos = this.writeSampleIndex % RING_SAMPLES;
    const firstPart = Math.min(len, RING_SAMPLES - pos);
    this.ring.set(pcm.subarray(0, firstPart), pos);
    if (firstPart < len) {
      this.ring.set(pcm.subarray(firstPart), 0);
    }
    this.writeSampleIndex += len;
    const oldestAllowed = this.writeSampleIndex - RING_SAMPLES;
    if (this.firstValidSample < oldestAllowed) {
      this.firstValidSample = oldestAllowed;
    }
  }

  private writeZeros(count: number): void {
    const toFill = Math.min(count, RING_SAMPLES);
    let pos = this.writeSampleIndex % RING_SAMPLES;
    const firstPart = Math.min(toFill, RING_SAMPLES - pos);
    this.ring.fill(0, pos, pos + firstPart);
    if (firstPart < toFill) {
      this.ring.fill(0, 0, toFill - firstPart);
    }
    this.writeSampleIndex += count;
    const oldestAllowed = this.writeSampleIndex - RING_SAMPLES;
    if (this.firstValidSample < oldestAllowed) {
      this.firstValidSample = oldestAllowed;
    }
  }

  private extractWindow(windowStartMs: number): {
    samples: Int16Array;
    validSamples: number;
    rms: number;
  } {
    const out = new Int16Array(SLOT_SAMPLES);
    if (!this.hasAudioAnchor) {
      return { samples: out, validSamples: 0, rms: 0 };
    }

    const startSample = Math.round(((windowStartMs - this.anchorTimeMs) / 1000) * SAMPLE_RATE);
    const endSample = startSample + SLOT_SAMPLES;

    const availStart = Math.max(startSample, this.firstValidSample);
    const availEnd = Math.min(endSample, this.writeSampleIndex);

    if (availEnd <= availStart) {
      return { samples: out, validSamples: 0, rms: 0 };
    }

    const validSamples = availEnd - availStart;
    const outOffset = availStart - startSample;
    const ringPos = ((availStart % RING_SAMPLES) + RING_SAMPLES) % RING_SAMPLES;
    const firstPart = Math.min(validSamples, RING_SAMPLES - ringPos);

    out.set(this.ring.subarray(ringPos, ringPos + firstPart), outOffset);
    if (firstPart < validSamples) {
      out.set(this.ring.subarray(0, validSamples - firstPart), outOffset + firstPart);
    }

    return { samples: out, validSamples, rms: computePcm16Rms(out) };
  }

  private checkAndDispatchSlot(): void {
    if (!this.hasAudioAnchor) return;

    const now = Date.now();
    const readySlotMs =
      Math.floor((now - this.delayMs - SLOT_SETTLE_MARGIN_MS) / SLOT_MS) * SLOT_MS - SLOT_MS;

    if (readySlotMs <= this.lastScheduledSlotMs) {
      return;
    }

    this.lastScheduledSlotMs = readySlotMs;
    const usedDelayMs = this.delayMs;
    const { samples, validSamples, rms } = this.extractWindow(readySlotMs + usedDelayMs);

    // Require at least 4 seconds of captured audio in this slot
    if (validSamples >= SAMPLE_RATE * 4) {
      void this.decodeSlot(samples, readySlotMs, usedDelayMs, rms);
    }
  }

  private emitStatus(): void {
    this.onStatus(this.getStatus());
  }

  private async decodeSlot(
    samples: Int16Array,
    slotStartMs: number,
    usedDelayMs: number,
    rms: number
  ): Promise<void> {
    if (!this.available && !this.checkBinary()) {
      this.emitStatus();
      return;
    }

    const { utcLabel } = formatUtcWavBaseName(slotStartMs);
    this.decodingCount += 1;
    this.lastSlotUtc = utcLabel;
    this.emitStatus();

    let records: Ft8DecodeRecord[] = [];
    try {
      records = await this.runJt9OnBuffer(samples, slotStartMs, this.jt9Args);
      this.lastError = null;
      if (records.length > 0) {
        this.totalDecoded += records.length;
        this.onDecodes(records);
        this.applyClosedLoopTracking(records, usedDelayMs);
      } else {
        this.handleEmptySlot(slotStartMs, usedDelayMs, rms);
      }
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
    } finally {
      this.decodingCount = Math.max(0, this.decodingCount - 1);
      this.emitStatus();
    }
  }

  private applyClosedLoopTracking(records: Ft8DecodeRecord[], usedDelayMs: number): void {
    const medianDt = computeMedian(records.map((r) => r.dt));
    this.lastMedianDt = Math.round(medianDt * 100) / 100;
    this.consecutiveEmptySlots = 0;

    if (!this.autoDelay) {
      return;
    }

    this.delayState = 'locked';

    // Positive DT means signals arrived late inside our WAV => delayMs was too small => increase delayMs
    if (Math.abs(medianDt) > 0.12) {
      const gain = records.length >= 4 ? 0.8 : records.length >= 2 ? 0.65 : 0.45;
      const nextDelay = clamp(
        Math.round(usedDelayMs + medianDt * 1000 * gain),
        MIN_DELAY_MS,
        MAX_DELAY_MS
      );
      if (Math.abs(nextDelay - this.delayMs) >= 50) {
        this.delayMs = nextDelay;
        console.log(
          `[ft8-delay] Fine track: ${records.length} decodes, medianDT=${medianDt.toFixed(2)}s -> delay=${(this.delayMs / 1000).toFixed(2)}s`
        );
      }
    }
  }

  private handleEmptySlot(slotStartMs: number, usedDelayMs: number, rms: number): void {
    if (!this.autoDelay) return;
    // Skip coarse search on near-silent audio (no SDR audio or muted/dead feed)
    if (rms < 0.0005) return;

    this.consecutiveEmptySlots += 1;
    const shouldProbe =
      this.delayState === 'searching' || this.consecutiveEmptySlots >= 2;

    if (!shouldProbe || this.probing) return;
    if (Date.now() - this.lastProbeAtMs < 14000) return;

    this.delayState = 'searching';
    this.emitStatus();
    void this.runCoarseLatencySearch(slotStartMs, usedDelayMs);
  }

  private async runCoarseLatencySearch(
    latestSlotMs: number,
    alreadyTriedDelayMs: number | null
  ): Promise<void> {
    if (this.probing || !this.available) return;
    this.probing = true;
    this.lastProbeAtMs = Date.now();
    this.decodingCount += 1;
    this.emitStatus();

    const fastArgs = ['--ft8', '-d', '1', '-p', '15'];

    try {
      for (const offsetMs of COARSE_PROBE_OFFSETS_MS) {
        if (!this.autoDelay) break;
        if (alreadyTriedDelayMs !== null && Math.abs(offsetMs - alreadyTriedDelayMs) < 1100) {
          continue;
        }

        // Prefer latestSlotMs if its delayed window is already buffered; otherwise use previous slot (15s earlier)
        let probeSlotMs = latestSlotMs;
        let extracted = this.extractWindow(probeSlotMs + offsetMs);
        if (extracted.validSamples < SAMPLE_RATE * 13) {
          probeSlotMs = latestSlotMs - SLOT_MS;
          extracted = this.extractWindow(probeSlotMs + offsetMs);
        }
        if (extracted.validSamples < SAMPLE_RATE * 12 || extracted.rms < 0.0005) {
          continue;
        }

        const records = await this.runJt9OnBuffer(extracted.samples, probeSlotMs, fastArgs);
        if (records.length > 0) {
          const medianDt = computeMedian(records.map((r) => r.dt));
          const lockedDelayMs = clamp(
            Math.round(offsetMs + medianDt * 1000),
            MIN_DELAY_MS,
            MAX_DELAY_MS
          );
          this.delayMs = lockedDelayMs;
          this.delayState = 'locked';
          this.lastMedianDt = Math.round(medianDt * 100) / 100;
          this.consecutiveEmptySlots = 0;

          console.log(
            `[ft8-delay] Auto-calibrated! Probe @ ${(offsetMs / 1000).toFixed(1)}s found ${records.length} decodes (medianDT=${medianDt.toFixed(2)}s) -> locked delay=${(lockedDelayMs / 1000).toFixed(2)}s`
          );

          // Immediately re-decode the probed slot at full depth with the newly locked delay
          const refined = this.extractWindow(probeSlotMs + lockedDelayMs);
          let finalRecords = records;
          if (refined.validSamples >= SAMPLE_RATE * 12) {
            const fullRecords = await this.runJt9OnBuffer(
              refined.samples,
              probeSlotMs,
              this.jt9Args
            );
            if (fullRecords.length > 0) {
              finalRecords = fullRecords;
              this.lastMedianDt =
                Math.round(computeMedian(fullRecords.map((r) => r.dt)) * 100) / 100;
            }
          }

          this.totalDecoded += finalRecords.length;
          this.onDecodes(finalRecords);
          return;
        }
      }
    } catch (err) {
      console.warn('[ft8-delay] Coarse latency probe error:', err);
    } finally {
      this.probing = false;
      this.decodingCount = Math.max(0, this.decodingCount - 1);
      this.emitStatus();
    }
  }

  private async runJt9OnBuffer(
    samples: Int16Array,
    slotStartMs: number,
    jt9Args: string[]
  ): Promise<Ft8DecodeRecord[]> {
    const { filename, utcLabel } = formatUtcWavBaseName(slotStartMs);
    const workRoot = path.join(os.tmpdir(), 'ft8-sdr-monitor');
    const slotDir = path.join(
      workRoot,
      `slot-${utcLabel}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    );
    const wavPath = path.join(slotDir, filename);

    try {
      await fsp.mkdir(slotDir, { recursive: true });
      await writeMonoPcm16Wav(wavPath, samples, SAMPLE_RATE);

      const args = [...jt9Args, '-a', slotDir, '-t', slotDir, wavPath];
      const stdout = await this.execJt9(args, slotDir);

      const lines = stdout.split(/\r?\n/);
      const records: Ft8DecodeRecord[] = [];
      for (const line of lines) {
        const parsed = parseJt9Line(line, utcLabel, {
          band: this.activeBand,
          dialFreqKhz: this.activeDialFreqKhz,
        });
        if (parsed) {
          records.push(parsed);
        }
      }
      return records;
    } finally {
      await fsp.rm(slotDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  private execJt9(args: string[], cwd: string): Promise<string> {
    return new Promise((resolve, reject) => {
      // Ensure jt9's own bin directory is in PATH so Windows finds Qt/FFTW DLLs next to jt9.exe
      const jt9Dir = path.dirname(this.jt9Path);
      const env: NodeJS.ProcessEnv = { ...process.env };
      if (process.platform === 'win32') {
        const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'Path';
        const existingPath = env[pathKey] || '';
        env[pathKey] = existingPath ? `${jt9Dir};${existingPath}` : jt9Dir;
      }

      const child = spawn(this.jt9Path, args, {
        cwd,
        env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';

      const timeout = setTimeout(() => {
        if (process.platform === 'win32') {
          child.kill();
        } else {
          child.kill('SIGKILL');
        }
        reject(new Error('jt9 解码超时（>12s）'));
      }, 12000);

      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
      });

      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });

      child.on('error', (err) => {
        clearTimeout(timeout);
        reject(new Error(`启动 jt9 失败: ${err.message}`));
      });

      child.on('close', (code) => {
        clearTimeout(timeout);
        if (code === 0 || stdout.trim().length > 0) {
          resolve(stdout);
        } else {
          reject(new Error(`jt9 退出码 ${code}: ${stderr.trim() || '未知错误'}`));
        }
      });
    });
  }
}
