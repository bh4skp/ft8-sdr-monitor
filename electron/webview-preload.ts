/**
 * WebView Preload Script — Silent Audio Capture & Monitoring Control
 *
 * Runs BEFORE page scripts inside the <webview> (contextIsolation=no, nodeIntegration=no).
 * - Keeps ipcRenderer strictly private inside this closure (never exposed to window).
 * - Intercepts Web Audio API (AudioContext / webkitAudioContext) and <audio> elements.
 * - Routes all destination connections through:
 *     source -> inputGain (1.0) -> monitorGain (0 or 1) -> real destination
 *                               \-> AudioWorkletNode (or ScriptProcessorNode fallback) -> IPC
 */
import { ipcRenderer } from 'electron';

(() => {
  if ((window as unknown as { __ft8AudioHooked?: boolean }).__ft8AudioHooked) {
    return;
  }
  (window as unknown as { __ft8AudioHooked?: boolean }).__ft8AudioHooked = true;

  let monitorEnabled = false;

  interface ContextTap {
    ctx: BaseAudioContext;
    inputGain: GainNode;
    monitorGain: GainNode;
    captureMode: 'worklet' | 'script-processor' | 'none';
    scriptProcessor?: ScriptProcessorNode;
    silentSink?: GainNode;
    workletNode?: AudioWorkletNode;
    workletSilentSink?: GainNode;
    workletPending?: boolean;
  }

  const taps = new WeakMap<BaseAudioContext, ContextTap>();
  const activeTaps = new Set<ContextTap>();
  const hookedMediaElements = new WeakSet<HTMLMediaElement>();
  let sharedMediaCtx: AudioContext | null = null;

  const OriginalAudioContext =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (!OriginalAudioContext) {
    return;
  }

  const originalConnect = AudioNode.prototype.connect as unknown as (
    this: AudioNode,
    destination: AudioNode | AudioParam,
    outputIndex?: number,
    inputIndex?: number
  ) => AudioNode | void;
  const originalDisconnect = AudioNode.prototype.disconnect as unknown as (
    this: AudioNode,
    ...args: unknown[]
  ) => void;

  const WORKLET_PROCESSOR_CODE = `
    class Ft8CaptureProcessor extends AudioWorkletProcessor {
      constructor() {
        super();
        this._chunkSize = 2048;
        this._buffer = new Float32Array(this._chunkSize);
        this._offset = 0;
      }

      process(inputs) {
        const input = inputs[0];
        if (!input || input.length === 0) {
          return true;
        }
        const ch0 = input[0];
        const ch1 = input.length > 1 ? input[1] : null;
        if (!ch0 || ch0.length === 0) {
          return true;
        }

        const len = ch0.length;
        for (let i = 0; i < len; i++) {
          const sample = ch1 ? 0.5 * (ch0[i] + ch1[i]) : ch0[i];
          this._buffer[this._offset++] = sample;
          if (this._offset >= this._chunkSize) {
            const out = this._buffer;
            this.port.postMessage(out, [out.buffer]);
            this._buffer = new Float32Array(this._chunkSize);
            this._offset = 0;
          }
        }
        return true;
      }
    }
    registerProcessor('ft8-capture-processor', Ft8CaptureProcessor);
  `;

  function computeLevel(samples: Float32Array): { rms: number; peak: number } {
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      const v = samples[i];
      const abs = v < 0 ? -v : v;
      if (abs > peak) peak = abs;
      sumSq += v * v;
    }
    const rms = samples.length > 0 ? Math.sqrt(sumSq / samples.length) : 0;
    return { rms, peak };
  }

  function sendChunk(samples: Float32Array, sampleRate: number, captureMode: 'worklet' | 'script-processor'): void {
    const { rms, peak } = computeLevel(samples);
    ipcRenderer.send('audio:pcm-chunk', {
      samples,
      sampleRate,
      rms,
      peak,
      captureMode,
      timestamp: Date.now(),
    });
  }

  function attachScriptProcessor(tap: ContextTap): void {
    if (tap.scriptProcessor) return;
    try {
      const ctx = tap.ctx as AudioContext;
      const processor = ctx.createScriptProcessor(4096, 2, 1);
      const silentSink = ctx.createGain();
      silentSink.gain.value = 0;

      processor.onaudioprocess = (event: AudioProcessingEvent) => {
        const input = event.inputBuffer;
        const ch0 = input.getChannelData(0);
        const ch1 = input.numberOfChannels > 1 ? input.getChannelData(1) : null;
        const mono = new Float32Array(ch0.length);
        if (ch1) {
          for (let i = 0; i < ch0.length; i++) {
            mono[i] = 0.5 * (ch0[i] + ch1[i]);
          }
        } else {
          mono.set(ch0);
        }
        sendChunk(mono, ctx.sampleRate, 'script-processor');
      };

      originalConnect.call(tap.inputGain, processor);
      originalConnect.call(processor, silentSink);
      originalConnect.call(silentSink, ctx.destination);

      tap.scriptProcessor = processor;
      tap.silentSink = silentSink;
      tap.captureMode = 'script-processor';
      console.log('[ft8-preload] Attached ScriptProcessorNode @', ctx.sampleRate, 'Hz');
    } catch (err) {
      console.warn('[ft8-preload] Failed to attach ScriptProcessorNode:', err);
    }
  }

  function detachScriptProcessor(tap: ContextTap): void {
    if (!tap.scriptProcessor) return;
    try {
      tap.scriptProcessor.onaudioprocess = null;
      originalDisconnect.call(tap.scriptProcessor);
      if (tap.silentSink) {
        originalDisconnect.call(tap.silentSink);
      }
    } catch {
      // Ignore disconnect errors
    }
    tap.scriptProcessor = undefined;
    tap.silentSink = undefined;
  }

  function setupCaptureNode(tap: ContextTap): void {
    const ctx = tap.ctx as AudioContext;
    // Note: AudioWorklet is only available in secure contexts (https / localhost).
    // Plain http:// WebSDR & KiwiSDR pages will seamlessly use ScriptProcessorNode.
    const canUseWorklet =
      typeof AudioWorkletNode !== 'undefined' &&
      ctx.audioWorklet &&
      typeof ctx.audioWorklet.addModule === 'function';

    if (!canUseWorklet) {
      attachScriptProcessor(tap);
      return;
    }

    // Start with ScriptProcessor immediately so zero frames are lost while Worklet loads
    attachScriptProcessor(tap);
    if (tap.workletPending) return;
    tap.workletPending = true;

    const blob = new Blob([WORKLET_PROCESSOR_CODE], { type: 'application/javascript' });
    const blobUrl = URL.createObjectURL(blob);

    ctx.audioWorklet
      .addModule(blobUrl)
      .then(() => {
        URL.revokeObjectURL(blobUrl);
        if (ctx.state === 'closed') return;
        const workletNode = new AudioWorkletNode(ctx, 'ft8-capture-processor', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 2,
        });
        const workletSilentSink = ctx.createGain();
        workletSilentSink.gain.value = 0;

        workletNode.port.onmessage = (ev: MessageEvent) => {
          if (ev.data instanceof Float32Array) {
            sendChunk(ev.data, ctx.sampleRate, 'worklet');
          }
        };
        originalConnect.call(tap.inputGain, workletNode);
        originalConnect.call(workletNode, workletSilentSink);
        originalConnect.call(workletSilentSink, ctx.destination);
        detachScriptProcessor(tap);
        tap.workletNode = workletNode;
        tap.workletSilentSink = workletSilentSink;
        tap.captureMode = 'worklet';
        console.log('[ft8-preload] Upgraded capture to AudioWorklet @', ctx.sampleRate, 'Hz');
      })
      .catch(() => {
        URL.revokeObjectURL(blobUrl);
        // Keep ScriptProcessorNode active as fallback
      });
  }

  function ensureTap(ctx: BaseAudioContext): ContextTap | null {
    // Only intercept live AudioContext, not OfflineAudioContext
    if (typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext) {
      return null;
    }

    const existing = taps.get(ctx);
    if (existing) return existing;

    const inputGain = ctx.createGain();
    inputGain.gain.value = 1.0;

    const monitorGain = ctx.createGain();
    monitorGain.gain.value = monitorEnabled ? 1.0 : 0.0;

    // Keep the graph connected to ctx.destination at all times so Chromium keeps pulling audio
    originalConnect.call(inputGain, monitorGain);
    originalConnect.call(monitorGain, ctx.destination);

    const tap: ContextTap = {
      ctx,
      inputGain,
      monitorGain,
      captureMode: 'none',
    };

    taps.set(ctx, tap);
    activeTaps.add(tap);

    if (typeof (ctx as AudioContext).addEventListener === 'function') {
      (ctx as AudioContext).addEventListener('statechange', () => {
        if (ctx.state === 'closed') {
          activeTaps.delete(tap);
        }
      });
    }

    setupCaptureNode(tap);
    return tap;
  }

  function applyMonitorState(enabled: boolean): void {
    monitorEnabled = enabled;
    for (const tap of activeTaps) {
      try {
        if (tap.ctx.state === 'closed') {
          activeTaps.delete(tap);
          continue;
        }
        tap.monitorGain.gain.setTargetAtTime(enabled ? 1.0 : 0.0, tap.ctx.currentTime, 0.015);
      } catch {
        try {
          tap.monitorGain.gain.value = enabled ? 1.0 : 0.0;
        } catch {
          // Ignore
        }
      }
    }
  }

  // Patch AudioNode.prototype.connect to redirect destination connections into tap.inputGain
  AudioNode.prototype.connect = function patchedConnect(
    this: AudioNode,
    destination: AudioNode | AudioParam,
    outputIndex?: number,
    inputIndex?: number
  ): AudioNode | void {
    if (destination && destination === this.context.destination) {
      const tap = ensureTap(this.context);
      if (
        tap &&
        this !== tap.monitorGain &&
        this !== tap.silentSink &&
        this !== tap.workletSilentSink
      ) {
        if (outputIndex !== undefined && inputIndex !== undefined) {
          return originalConnect.call(this, tap.inputGain, outputIndex, inputIndex);
        }
        if (outputIndex !== undefined) {
          return originalConnect.call(this, tap.inputGain, outputIndex);
        }
        return originalConnect.call(this, tap.inputGain);
      }
    }
    if (destination instanceof AudioParam) {
      if (outputIndex !== undefined) {
        return originalConnect.call(this, destination, outputIndex);
      }
      return originalConnect.call(this, destination);
    }
    if (outputIndex !== undefined && inputIndex !== undefined) {
      return originalConnect.call(this, destination, outputIndex, inputIndex);
    }
    if (outputIndex !== undefined) {
      return originalConnect.call(this, destination, outputIndex);
    }
    return originalConnect.call(this, destination);
  } as typeof AudioNode.prototype.connect;

  // Patch AudioNode.prototype.disconnect to mirror destination redirection
  AudioNode.prototype.disconnect = function patchedDisconnect(
    this: AudioNode,
    ...args: unknown[]
  ): void {
    if (args.length > 0 && args[0] === this.context.destination) {
      const tap = taps.get(this.context);
      if (
        tap &&
        this !== tap.monitorGain &&
        this !== tap.silentSink &&
        this !== tap.workletSilentSink
      ) {
        const nextArgs = [tap.inputGain, ...args.slice(1)];
        return (originalDisconnect as (...a: unknown[]) => void).apply(this, nextArgs);
      }
    }
    return (originalDisconnect as (...a: unknown[]) => void).apply(this, args);
  } as typeof AudioNode.prototype.disconnect;

  // Wrap AudioContext / webkitAudioContext constructors to eagerly prepare the tap
  class PatchedAudioContext extends OriginalAudioContext {
    constructor(contextOptions?: AudioContextOptions) {
      super(contextOptions);
      ensureTap(this);
    }
  }

  try {
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: PatchedAudioContext,
    });
  } catch {
    (window as unknown as { AudioContext: typeof AudioContext }).AudioContext = PatchedAudioContext;
  }

  if ('webkitAudioContext' in window) {
    try {
      Object.defineProperty(window, 'webkitAudioContext', {
        configurable: true,
        writable: true,
        value: PatchedAudioContext,
      });
    } catch {
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext =
        PatchedAudioContext;
    }
  }

  // Intercept <audio> / HTMLMediaElement playback
  function hookMediaElement(el: HTMLMediaElement): void {
    if (hookedMediaElements.has(el)) return;
    if (el.tagName !== 'AUDIO' && el.tagName !== 'VIDEO') return;
    hookedMediaElements.add(el);

    try {
      if (!sharedMediaCtx || sharedMediaCtx.state === 'closed') {
        sharedMediaCtx = new PatchedAudioContext();
      }
      const tap = ensureTap(sharedMediaCtx);
      if (!tap) return;
      const source = sharedMediaCtx.createMediaElementSource(el);
      originalConnect.call(source, tap.inputGain);
      if (sharedMediaCtx.state === 'suspended') {
        sharedMediaCtx.resume().catch(() => {});
      }
    } catch {
      // Element may already be connected or cross-origin restricted
    }
  }

  const originalPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function patchedPlay(this: HTMLMediaElement): Promise<void> {
    hookMediaElement(this);
    return originalPlay.call(this);
  };

  // Also catch <audio>/<video> elements started via autoplay or native controls
  const onMediaPlayEvent = (ev: Event) => {
    const target = ev.target;
    if (target instanceof HTMLMediaElement) {
      hookMediaElement(target);
    }
  };
  window.addEventListener('play', onMediaPlayEvent, true);
  window.addEventListener('playing', onMediaPlayEvent, true);

  console.log('[ft8-preload] Audio hook installed on', window.location.href);

  // Auto-resume AudioContext if Chromium or the page suspends it unexpectedly
  window.setInterval(() => {
    for (const tap of activeTaps) {
      const ctx = tap.ctx as AudioContext;
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        ctx.resume().catch(() => {});
      }
    }
  }, 3000);

  // Sync monitoring state with main process
  ipcRenderer.on('audio:set-monitor', (_event, enabled: boolean) => {
    applyMonitorState(Boolean(enabled));
  });

  ipcRenderer
    .invoke('audio:get-monitor-state')
    .then((enabled: unknown) => {
      applyMonitorState(Boolean(enabled));
    })
    .catch(() => {});
})();
