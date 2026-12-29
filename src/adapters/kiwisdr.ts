import type { SdrAdapter } from './types';

/**
 * Adapter for KiwiSDR sites.
 * Calls ext_tune() or freqmode_set_dsp_kHz() in-page, with URL query fallback (?f=14074usb).
 */
export const kiwisdrAdapter: SdrAdapter = {
  type: 'kiwisdr',
  displayName: 'KiwiSDR',

  buildTuneScript(freqKhz: number): string {
    return `(() => {
      const targetFreq = ${Number(freqKhz)};
      const actions = [];

      // Try to dismiss KiwiSDR audio start overlay if present
      try {
        const audioBtn =
          document.querySelector('#id-audio-start') ||
          document.querySelector('.id-audio-start') ||
          Array.from(document.querySelectorAll('button')).find((el) =>
            (el.textContent || '').toLowerCase().includes('click to start audio')
          );
        if (audioBtn && audioBtn.offsetParent !== null) {
          audioBtn.click();
          actions.push('click(audio-start)');
        }
      } catch (_) {}

      try {
        if (typeof window.ext_tune === 'function') {
          // ext_tune(freq_kHz, mode, low_cut_Hz, high_cut_Hz)
          window.ext_tune(targetFreq, 'usb', 200, 3000);
          actions.push('ext_tune(' + targetFreq + ', usb, 200, 3000)');
          return { ok: true, method: actions.join(' + ') };
        }

        if (typeof window.freqmode_set_dsp_kHz === 'function') {
          window.freqmode_set_dsp_kHz(targetFreq, 'usb');
          actions.push('freqmode_set_dsp_kHz(' + targetFreq + ', usb)');
          return { ok: true, method: actions.join(' + ') };
        }
      } catch (e) {
        actions.push('js-err:' + String(e));
      }

      return {
        ok: false,
        needsUrlFallback: true,
        method: actions.join(' + ') || 'kiwisdr-js-unavailable',
      };
    })();`;
  },

  buildFallbackUrl(currentUrl: string, freqKhz: number): string | null {
    try {
      const url = new URL(currentUrl);
      url.searchParams.set('f', `${freqKhz}usb`);
      return url.toString();
    } catch {
      return null;
    }
  },
};
