import type { SdrAdapter } from './types';

/**
 * Adapter for classic PA3FWM WebSDR sites (e.g. KFS, Northern Utah, Twente).
 * Tunes frequency via both JS API and the frequency input box (+ Enter confirmation),
 * and selects USB-wide mode (falling back to USB + 100-3100 Hz passband).
 */
export const websdrAdapter: SdrAdapter = {
  type: 'websdr',
  displayName: 'WebSDR (PA3FWM)',

  buildTuneScript(freqKhz: number): string {
    return `(() => {
      const targetFreq = ${Number(freqKhz)};
      const actions = [];
      let needsEnterKey = false;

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

      const findButton = (matcher) => {
        const els = Array.from(
          document.querySelectorAll('button, input[type="button"], input[type="submit"], a.button')
        );
        return els.find((el) => {
          const txt = (el.textContent || el.value || '').trim();
          return matcher(txt);
        });
      };

      const selectUsbWide = () => {
        try {
          // Prefer explicit "USB-wide" / "USBw" button if the WebSDR provides one
          const usbWideBtn = findButton((t) => /^usb[\s_-]*wide$|^usbw$/i.test(t));
          if (usbWideBtn) {
            usbWideBtn.click();
            actions.push('click(' + (usbWideBtn.textContent || usbWideBtn.value || 'USB-wide').trim() + ')');
            return;
          }

          if (typeof window.setmode === 'function') {
            window.setmode('usb');
            actions.push("setmode('usb')");
          } else {
            const usbBtn = findButton((t) => /^usb$/i.test(t));
            if (usbBtn) {
              usbBtn.click();
              actions.push('click(USB)');
            }
          }

          // Set FT8-friendly wide USB passband (~100 Hz to 3100 Hz => 0.1 to 3.1 kHz)
          if (typeof window.setlo === 'function' && typeof window.sethi === 'function') {
            window.setlo(0.1);
            window.sethi(3.1);
            actions.push('setlo(0.1)/sethi(3.1)');
          } else if (typeof window.set_bandwidth === 'function') {
            window.set_bandwidth(3.0);
            actions.push('set_bandwidth(3.0)');
          }
        } catch (e) {
          actions.push('mode-err:' + String(e));
        }
      };

      // 1. Primary path: PA3FWM global JS functions
      let tunedByJs = false;
      try {
        if (typeof window.setfreq === 'function') {
          window.setfreq(targetFreq);
          actions.push('setfreq(' + targetFreq + ')');
          tunedByJs = true;
        } else if (typeof window.setfreqif === 'function') {
          window.setfreqif(targetFreq);
          actions.push('setfreqif(' + targetFreq + ')');
          tunedByJs = true;
        }
      } catch (e) {
        actions.push('js-err:' + String(e));
      }

      // 2. Also update the frequency <input> and confirm with Enter (needed on multi-band WebSDRs)
      let tunedByDom = false;
      try {
        const freqInput =
          document.querySelector('input[name="frequency"]') ||
          document.querySelector('input#freq') ||
          document.querySelector('input#frequency') ||
          document.querySelector('input[type="text"][size="7"]') ||
          document.querySelector('input[type="text"][size="8"]');

        if (freqInput) {
          freqInput.focus();
          freqInput.value = String(targetFreq);
          freqInput.dispatchEvent(new Event('input', { bubbles: true }));
          freqInput.dispatchEvent(new Event('change', { bubbles: true }));

          const enterInit = {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            which: 13,
            bubbles: true,
            cancelable: true,
          };
          freqInput.dispatchEvent(new KeyboardEvent('keydown', enterInit));
          freqInput.dispatchEvent(new KeyboardEvent('keypress', enterInit));
          freqInput.dispatchEvent(new KeyboardEvent('keyup', enterInit));

          if (typeof freqInput.onchange === 'function') {
            try {
              freqInput.onchange(new Event('change'));
            } catch (_) {}
          }

          needsEnterKey = true;
          tunedByDom = true;
          actions.push('dom-freq+enter(' + targetFreq + ')');
        }
      } catch (e) {
        actions.push('dom-err:' + String(e));
      }

      // 3. Apply USB-wide right away AND retry after band switch settles
      selectUsbWide();
      setTimeout(selectUsbWide, 280);
      setTimeout(selectUsbWide, 650);

      if (tunedByJs || tunedByDom) {
        return { ok: true, needsEnterKey, method: actions.join(' + ') };
      }

      return { ok: false, needsEnterKey: false, method: actions.join(' + ') || 'websdr-api-not-found' };
    })();`;
  },
};
