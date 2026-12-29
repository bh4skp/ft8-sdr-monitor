import type { SdrAdapter } from './types';

/**
 * Adapter for classic PA3FWM WebSDR sites (e.g. KFS, Northern Utah, Twente).
 * Calls global setfreq() / setmode('usb') and sets an FT8-friendly 200-3000 Hz USB passband,
 * with DOM fallback if global functions are unavailable.
 */
export const websdrAdapter: SdrAdapter = {
  type: 'websdr',
  displayName: 'WebSDR (PA3FWM)',

  buildTuneScript(freqKhz: number): string {
    return `(() => {
      const targetFreq = ${Number(freqKhz)};
      const actions = [];

      // Attempt to auto-start WebSDR audio if paused behind a start button
      try {
        if (typeof window.audio_start === 'function') {
          window.audio_start();
          actions.push('audio_start()');
        } else {
          const startBtn =
            document.querySelector('#startaudio') ||
            Array.from(document.querySelectorAll('button, input[type="button"]')).find((el) => {
              const txt = (el.textContent || el.value || '').toLowerCase();
              return txt.includes('audio start') || txt.includes('start audio');
            });
          if (startBtn && startBtn.offsetParent !== null) {
            startBtn.click();
            actions.push('click(startaudio)');
          }
        }
      } catch (_) {}

      // 1. Primary path: PA3FWM global JS functions
      let tunedByJs = false;
      try {
        if (typeof window.setmode === 'function') {
          window.setmode('usb');
          actions.push("setmode('usb')");
        }
        if (typeof window.setfreq === 'function') {
          window.setfreq(targetFreq);
          actions.push('setfreq(' + targetFreq + ')');
          tunedByJs = true;
        } else if (typeof window.setfreqif === 'function') {
          window.setfreqif(targetFreq);
          actions.push('setfreqif(' + targetFreq + ')');
          tunedByJs = true;
        }

        // Set FT8-friendly USB passband (~200 Hz to 3000 Hz => 0.2 to 3.0 kHz)
        if (typeof window.setlo === 'function' && typeof window.sethi === 'function') {
          window.setlo(0.2);
          window.sethi(3.0);
          actions.push('setlo(0.2)/sethi(3.0)');
        } else if (typeof window.set_bandwidth === 'function') {
          window.set_bandwidth(2.8);
          actions.push('set_bandwidth(2.8)');
        }
      } catch (e) {
        actions.push('js-err:' + String(e));
      }

      if (tunedByJs) {
        return { ok: true, method: actions.join(' + ') };
      }

      // 2. Fallback path: DOM manipulation
      try {
        const freqInput =
          document.querySelector('input[name="frequency"]') ||
          document.querySelector('input#freq') ||
          document.querySelector('input[type="text"][size="7"]');

        if (freqInput) {
          freqInput.value = String(targetFreq);
          freqInput.dispatchEvent(new Event('input', { bubbles: true }));
          freqInput.dispatchEvent(new Event('change', { bubbles: true }));
          freqInput.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true })
          );
          actions.push('dom-freq(' + targetFreq + ')');
        }

        const usbBtn = Array.from(document.querySelectorAll('button, input[type="button"]')).find(
          (el) => (el.textContent || el.value || '').trim().toUpperCase() === 'USB'
        );
        if (usbBtn) {
          usbBtn.click();
          actions.push('dom-click(USB)');
        }

        if (freqInput) {
          return { ok: true, method: actions.join(' + ') };
        }
      } catch (e) {
        actions.push('dom-err:' + String(e));
      }

      return { ok: false, method: actions.join(' + ') || 'websdr-api-not-found' };
    })();`;
  },
};
