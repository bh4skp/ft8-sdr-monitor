import type { SdrAdapter } from './types';

/**
 * Adapter for KiwiSDR sites.
 * Calls ext_tune() or freqmode_set_dsp_kHz() in-page, updates frequency input + Enter if present,
 * and falls back to URL query (?f=14074usb).
 */
export const kiwisdrAdapter: SdrAdapter = {
  type: 'kiwisdr',
  displayName: 'KiwiSDR',

  buildTuneScript(freqKhz: number): string {
    return `(() => {
      const targetFreq = ${Number(freqKhz)};
      const actions = [];
      let needsEnterKey = false;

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

      const clickUsbMode = () => {
        try {
          const btns = Array.from(document.querySelectorAll('button, .id-mode-btn, input[type="button"]'));
          const usbWide = btns.find((el) => /^usb[\s_-]*wide$|^usbw$/i.test((el.textContent || el.value || '').trim()));
          if (usbWide) {
            usbWide.click();
            actions.push('click(USB-wide)');
            return;
          }
          const usb = btns.find((el) => /^usb$/i.test((el.textContent || el.value || '').trim()));
          if (usb) {
            usb.click();
            actions.push('click(USB)');
          }
        } catch (_) {}
      };

      let tunedByJs = false;
      try {
        if (typeof window.ext_tune === 'function') {
          // ext_tune(freq_kHz, mode, low_cut_Hz, high_cut_Hz) — wide USB passband for FT8
          window.ext_tune(targetFreq, 'usb', 100, 3100);
          actions.push('ext_tune(' + targetFreq + ', usb, 100, 3100)');
          tunedByJs = true;
        } else if (typeof window.freqmode_set_dsp_kHz === 'function') {
          window.freqmode_set_dsp_kHz(targetFreq, 'usb');
          actions.push('freqmode_set_dsp_kHz(' + targetFreq + ', usb)');
          tunedByJs = true;
        }
      } catch (e) {
        actions.push('js-err:' + String(e));
      }

      if (!tunedByJs) {
        try {
          const freqInput =
            document.querySelector('#id-freq-input') ||
            document.querySelector('input.id-freq-input') ||
            document.querySelector('input[name="freq"]');
          if (freqInput) {
            freqInput.focus();
            freqInput.value = String(targetFreq);
            freqInput.dispatchEvent(new Event('input', { bubbles: true }));
            freqInput.dispatchEvent(new Event('change', { bubbles: true }));
            const enterInit = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
            freqInput.dispatchEvent(new KeyboardEvent('keydown', enterInit));
            freqInput.dispatchEvent(new KeyboardEvent('keypress', enterInit));
            freqInput.dispatchEvent(new KeyboardEvent('keyup', enterInit));
            needsEnterKey = true;
            actions.push('dom-freq+enter(' + targetFreq + ')');
            clickUsbMode();
            setTimeout(clickUsbMode, 280);
            return { ok: true, needsEnterKey, method: actions.join(' + ') };
          }
        } catch (e) {
          actions.push('dom-err:' + String(e));
        }
      } else {
        setTimeout(clickUsbMode, 200);
        return { ok: true, needsEnterKey: false, method: actions.join(' + ') };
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
