/**
 * Streaming Float32 PCM -> 12000 Hz 16-bit signed mono PCM resampler.
 * Includes a 2nd-order Butterworth anti-aliasing low-pass filter when downsampling.
 */
export class StreamingResampler {
  public readonly targetRate: number;
  private sourceRate = 0;
  private phase = 0;
  private lastSample = 0;
  private hasLastSample = false;

  // Biquad LPF coefficients and state
  private useFilter = false;
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(targetRate = 12000) {
    this.targetRate = targetRate;
  }

  public reset(): void {
    this.phase = 0;
    this.lastSample = 0;
    this.hasLastSample = false;
    this.x1 = 0;
    this.x2 = 0;
    this.y1 = 0;
    this.y2 = 0;
  }

  private configure(sourceRate: number): void {
    this.sourceRate = sourceRate;
    this.reset();

    // Apply anti-aliasing LPF at ~4800 Hz when downsampling from > 12 kHz
    // (FT8 audio passband is ~200-3000 Hz, target Nyquist is 6000 Hz)
    if (sourceRate > this.targetRate * 1.05) {
      const cutoff = Math.min(4800, this.targetRate * 0.42);
      const omega = (2 * Math.PI * cutoff) / sourceRate;
      const sinW = Math.sin(omega);
      const cosW = Math.cos(omega);
      const q = Math.SQRT1_2; // Butterworth Q = 0.7071
      const alpha = sinW / (2 * q);

      const a0 = 1 + alpha;
      this.b0 = ((1 - cosW) / 2) / a0;
      this.b1 = (1 - cosW) / a0;
      this.b2 = ((1 - cosW) / 2) / a0;
      this.a1 = (-2 * cosW) / a0;
      this.a2 = (1 - alpha) / a0;
      this.useFilter = true;
    } else {
      this.useFilter = false;
    }
  }

  private filterSample(x: number): number {
    if (!this.useFilter) return x;
    const y =
      this.b0 * x +
      this.b1 * this.x1 +
      this.b2 * this.x2 -
      this.a1 * this.y1 -
      this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }

  private floatToInt16(sample: number): number {
    const clamped = sample > 1 ? 1 : sample < -1 ? -1 : sample;
    return clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
  }

  public process(input: Float32Array, sourceRate: number): Int16Array {
    if (!input.length || !Number.isFinite(sourceRate) || sourceRate <= 0) {
      return new Int16Array(0);
    }

    if (Math.abs(sourceRate - this.sourceRate) > 1) {
      this.configure(sourceRate);
    }

    // Fast path: already 12000 Hz
    if (Math.abs(sourceRate - this.targetRate) < 1) {
      const out = new Int16Array(input.length);
      for (let i = 0; i < input.length; i++) {
        out[i] = this.floatToInt16(input[i]);
      }
      return out;
    }

    // Filter input in-place into a temporary Float32Array
    const filtered = new Float32Array(input.length);
    for (let i = 0; i < input.length; i++) {
      filtered[i] = this.filterSample(input[i]);
    }

    const ratio = sourceRate / this.targetRate;
    const estimatedOut = Math.ceil(filtered.length / ratio) + 2;
    const out = new Int16Array(estimatedOut);
    let outIdx = 0;

    let pos = this.phase;
    const len = filtered.length;

    while (pos < len) {
      const idx = Math.floor(pos);
      const frac = pos - idx;

      let s0: number;
      let s1: number;

      if (idx < 0) {
        s0 = this.hasLastSample ? this.lastSample : filtered[0];
        s1 = filtered[0];
      } else {
        s0 = filtered[idx];
        s1 = idx + 1 < len ? filtered[idx + 1] : filtered[len - 1];
      }

      const interpolated = s0 + (s1 - s0) * frac;
      out[outIdx++] = this.floatToInt16(interpolated);
      pos += ratio;
    }

    this.phase = pos - len;
    this.lastSample = filtered[len - 1];
    this.hasLastSample = true;

    return out.subarray(0, outIdx);
  }
}
