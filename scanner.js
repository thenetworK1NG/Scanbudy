/* ============================================================
   scanner.js — BudScanner
   Camera-based barcode scanning using html5-qrcode.
   Supports CODE128, EAN-13, EAN-8, UPC-A/E, CODE39.
   ============================================================ */

const BarcodeScanner = (() => {
  'use strict';

  let _scanner    = null;
  let _running    = false;
  let _paused     = false;
  let _triggered  = false;  // only process barcodes when trigger is held
  let _onSuccess  = null;
  let _onError    = null;
  let _lastCode   = '';
  let _lastTime   = 0;
  const DEBOUNCE_MS = 2000; // ignore same code within 2 s

  /* ── Public API ─────────────────────────────────────────── */

  async function start(containerId, onSuccess, onError) {
    if (_running) return;

    _onSuccess = onSuccess;
    _onError   = onError || (() => {});

    try {
      _scanner = new Html5Qrcode(containerId);

      await _scanner.start(
        { facingMode: 'environment' },
        {
          fps: 12,
          qrbox: { width: 260, height: 140 },
          aspectRatio: 1.777778,
          formatsToSupport: [
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E
          ]
        },
        _handleSuccess,
        () => { /* silent per-frame failures */ }
      );

      _running = true;
      _paused  = false;
    } catch (err) {
      _onError(err);
      throw err;
    }
  }

  async function stop() {
    if (!_running || !_scanner) return;
    try {
      await _scanner.stop();
      _scanner.clear();
    } catch (_) { /* ignore */ }
    _scanner = null;
    _running = false;
    _paused  = false;
  }

  function pause()  { _paused = true;  }
  function resume() {
    _paused = false;
    _lastCode = '';  // reset debounce so same item can be re-scanned
    _lastTime = 0;
  }

  function press() {
    _triggered = true;
    _lastCode = '';
    _lastTime = 0;
  }
  function release() { _triggered = false; }

  function isRunning() { return _running; }
  function isPaused()  { return _paused;  }
  function isTriggered() { return _triggered; }

  /* Check whether a camera is accessible */
  async function cameraAvailable() {
    try {
      const list = await Html5Qrcode.getCameras();
      return list && list.length > 0;
    } catch (_) { return false; }
  }

  /* ── Internal ───────────────────────────────────────────── */

  function _handleSuccess(text) {
    if (_paused) return;
    if (!_triggered) return;

    const now = Date.now();
    if (text === _lastCode && (now - _lastTime) < DEBOUNCE_MS) return;

    _lastCode = text;
    _lastTime = now;

    // Auto-pause so the same barcode isn't fired repeatedly while UI handles it
    _paused = true;

    if (_onSuccess) _onSuccess(text.trim());
  }

  return { start, stop, pause, resume, press, release, isRunning, isPaused, isTriggered, cameraAvailable };
})();
