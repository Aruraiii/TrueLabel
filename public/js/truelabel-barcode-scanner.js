/**
 * TrueLabel Public Camera & Photo Barcode Scanner
 * Combines:
 *  1) Hardware-accelerated native BarcodeDetector when supported
 *  2) Zero-dependency local 1D scanline decoder (TrueLabelBarcodeDecoder: EAN-13/UPC-A/EAN-8/Code-128)
 *  3) Lazy, serialized Tesseract.js OCR printed-digit fallback (digit strip + adaptive full frame)
 *  4) Multi-frame temporal consensus & adaptive device scaling (smooth on low-config devices)
 * Locks and persists each completed scan so results remain visible without overwriting.
 */
(function () {
  'use strict';

  var TESSERACT_CDN =
    'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
  var RECENT_SCANS_KEY = 'truelabel_recent_scans_v1';
  var ACTIVE_SCAN_KEY = 'truelabel_active_scan_v1';
  var COOLDOWN_MS = 3000;
  var OCR_AUTO_WARMUP_DELAY_MS = 2800;

  var els = {
    statusDot: document.getElementById('scanner-status-dot'),
    statusText: document.getElementById('scanner-status-text'),
    engineMode: document.getElementById('scanner-engine-mode'),
    cameraSelect: document.getElementById('scanner-camera-select'),
    chamber: document.getElementById('scanner-chamber'),
    video: document.getElementById('scanner-video'),
    uploadPreview: document.getElementById('scanner-upload-preview'),
    standby: document.getElementById('scanner-standby'),
    reticle: document.getElementById('scanner-reticle'),
    reticleBox: document.getElementById('scanner-reticle-box'),
    reticleHint: document.getElementById('scanner-reticle-hint'),
    liveHudDot: document.getElementById('scanner-live-hud-dot'),
    liveHudText: document.getElementById('scanner-live-hud-text'),
    startBtn: document.getElementById('scanner-start-btn'),
    rescanBtn: document.getElementById('scanner-rescan-btn'),
    captureBtn: document.getElementById('scanner-capture-btn'),
    torchBtn: document.getElementById('scanner-torch-btn'),
    stopBtn: document.getElementById('scanner-stop-btn'),
    fileInput: document.getElementById('scanner-file-input'),
    cameraAlert: document.getElementById('scanner-camera-alert'),
    ocrEngineBadge: document.getElementById('ocr-engine-badge'),
    ocrConfidenceBadge: document.getElementById('ocr-confidence-badge'),
    ocrRawOutput: document.getElementById('ocr-raw-output'),
    ocrParsedOutput: document.getElementById('ocr-parsed-output'),
    candidatesWrap: document.getElementById('ocr-candidates-wrap'),
    candidatesList: document.getElementById('ocr-candidates-list'),
    roiCanvas: document.getElementById('scanner-roi-canvas'),
    fullCanvas: document.getElementById('scanner-full-canvas'),
    manualForm: document.getElementById('scanner-manual-form'),
    barcodeInput: document.getElementById('scanner-barcode-input'),
    autoRedirect: document.getElementById('scanner-auto-redirect'),
    resultPanel: document.getElementById('scanner-result-panel'),
    resultEmpty: document.getElementById('scanner-result-empty'),
    resultLoading: document.getElementById('scanner-result-loading'),
    resultContent: document.getElementById('scanner-result-content'),
    recentWrap: document.getElementById('scanner-recent-wrap'),
    recentList: document.getElementById('scanner-recent-list'),
    clearRecentBtn: document.getElementById('scanner-clear-recent'),
  };

  if (!els.video || !els.barcodeInput) return;

  var decoderLib = window.TrueLabelBarcodeDecoder || null;

  var state = {
    stream: null,
    isScanning: false,
    scanLocked: false,
    lastSource: '',
    frameTick: 0,
    scanStartedAt: 0,
    torchOn: false,
    ocrWorker: null,
    ocrLoadingPromise: null,
    ocrQueue: Promise.resolve(),
    ocrLastParamsKey: '',
    ocrBusy: false,
    ocrFailed: false,
    barcodeDetector: null,
    barcodeDetectorChecked: false,
    ocrTimer: null,
    barcodeTimer: null,
    lastLookupCode: '',
    lastLookupAt: 0,
    redirectTimer: null,
    currentEngineLabel: '',
    adaptiveLowEnd: false,
    slowFrameStreak: 0,
    activeObjectUrl: '',
    pausedByVisibility: false,
    consensus:
      decoderLib && typeof decoderLib.createConsensusTracker === 'function'
        ? decoderLib.createConsensusTracker()
        : null,
  };

  function getDeviceProfile() {
    var mem = typeof navigator.deviceMemory === 'number' ? navigator.deviceMemory : 4;
    var cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 4;
    var lowEnd = state.adaptiveLowEnd || mem <= 2 || cores <= 4;
    return {
      lowEnd: lowEnd,
      cameraMaxW: lowEnd ? 1280 : 1920,
      cameraMaxH: lowEnd ? 720 : 1080,
      roiMaxW: lowEnd ? 640 : 880,
      wideMaxW: lowEnd ? 640 : 960,
      photoMaxDim: lowEnd ? 1200 : 1600,
      barBaseIntervalMs: lowEnd ? 240 : 160,
      ocrIntervalMs: lowEnd ? 1600 : 1050,
    };
  }

  function getEngineMode() {
    return els.engineMode ? els.engineMode.value || 'auto' : 'auto';
  }

  function shouldUseBarcodeBars() {
    return getEngineMode() !== 'ocr';
  }

  function shouldUseOcr() {
    return getEngineMode() !== 'barcode';
  }

  // --- Shared Normalization, GS1 Validation & Candidate Parsing ---

  function normalizeBarcode(raw) {
    if (decoderLib && typeof decoderLib.normalizeBarcode === 'function') {
      return decoderLib.normalizeBarcode(raw);
    }
    if (!raw || typeof raw !== 'string') return '';
    return raw.trim().replace(/[\s\-_().\u200B-\u200D\uFEFF]+/g, '');
  }

  function isValidGs1CheckDigit(digits) {
    if (decoderLib && typeof decoderLib.isValidGs1CheckDigit === 'function') {
      return decoderLib.isValidGs1CheckDigit(digits);
    }
    if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(digits)) return false;
    var checkDigit = Number(digits.charAt(digits.length - 1));
    var sum = 0;
    for (var i = digits.length - 2, pos = 0; i >= 0; i--, pos++) {
      sum += Number(digits.charAt(i)) * (pos % 2 === 0 ? 3 : 1);
    }
    return (10 - (sum % 10)) % 10 === checkDigit;
  }

  function detectFormat(digits) {
    if (decoderLib && typeof decoderLib.detectFormat === 'function') {
      return decoderLib.detectFormat(digits);
    }
    if (!digits) return 'NUMERIC';
    if (!/^\d+$/.test(digits)) return 'CODE-128';
    if (digits.length === 13) return 'EAN-13';
    if (digits.length === 12) return 'UPC-A';
    if (digits.length === 8) return 'EAN-8';
    if (digits.length === 14) return 'GTIN-14';
    return 'NUMERIC';
  }

  function formatSymbologyLabel(rawFmt, code) {
    var f = (rawFmt || '').toLowerCase();
    if (f === 'ean_13' || f === 'ean-13') return 'EAN-13';
    if (f === 'ean_8' || f === 'ean-8') return 'EAN-8';
    if (f === 'upc_a' || f === 'upc-a') return 'UPC-A';
    if (f === 'upc_e' || f === 'upc-e') return 'UPC-E';
    if (f === 'code_128' || f === 'code-128') return 'CODE-128';
    if (f === 'code_39' || f === 'code-39') return 'CODE-39';
    if (f === 'itf') return 'ITF';
    return detectFormat(code);
  }

  function extractBarcodeCandidates(ocrText) {
    if (decoderLib && typeof decoderLib.extractBarcodeCandidates === 'function') {
      return decoderLib.extractBarcodeCandidates(ocrText);
    }
    return [];
  }

  function revokeActiveObjectUrl() {
    if (state.activeObjectUrl) {
      try {
        URL.revokeObjectURL(state.activeObjectUrl);
      } catch (e) {}
      state.activeObjectUrl = '';
    }
  }

  // --- UI Helpers ---

  function setStatus(label, tone) {
    if (els.statusText) els.statusText.textContent = label;
    if (els.statusDot) {
      var colorClass = 'bg-slate-400';
      if (tone === 'active') colorClass = 'bg-emerald-500 animate-pulse';
      else if (tone === 'locked') colorClass = 'bg-emerald-600';
      else if (tone === 'busy') colorClass = 'bg-amber-500 animate-pulse';
      else if (tone === 'error') colorClass = 'bg-rose-500';
      els.statusDot.className = 'w-2.5 h-2.5 rounded-full ' + colorClass;
    }
  }

  function activeScanHudLabel() {
    var mode = getEngineMode();
    if (mode === 'barcode') return 'Barcode bar scan';
    if (mode === 'ocr') return 'OCR digit scan';
    return 'Barcode + OCR scan';
  }

  function setReticleState(mode, hudLabel, hintText) {
    if (!els.reticleBox) return;
    els.reticleBox.classList.remove('is-scanning', 'is-locked', 'is-ocr-pulse');

    if (mode === 'scanning') {
      els.reticleBox.classList.add('is-scanning');
      if (els.liveHudDot) {
        els.liveHudDot.className = 'w-2 h-2 rounded-full bg-emerald-400 animate-ping';
      }
      if (els.liveHudText) {
        els.liveHudText.textContent = hudLabel || activeScanHudLabel();
      }
      if (els.reticleHint) {
        els.reticleHint.textContent =
          hintText || 'Hold barcode steady inside the frame';
      }
    } else if (mode === 'locked') {
      els.reticleBox.classList.add('is-locked');
      if (els.liveHudDot) {
        els.liveHudDot.className = 'w-2 h-2 rounded-full bg-emerald-400';
      }
      if (els.liveHudText) {
        els.liveHudText.textContent = hudLabel || 'Scan locked';
      }
      if (els.reticleHint) {
        els.reticleHint.textContent =
          hintText || 'Result held. Click "Scan next barcode" for another item.';
      }
    } else {
      if (els.liveHudDot) {
        els.liveHudDot.className = 'w-2 h-2 rounded-full bg-slate-400';
      }
      if (els.liveHudText) {
        els.liveHudText.textContent = hudLabel || 'Standby';
      }
    }
  }

  function pulseOcrReticle() {
    if (!els.reticleBox || state.scanLocked) return;
    els.reticleBox.classList.remove('is-ocr-pulse');
    void els.reticleBox.offsetWidth;
    els.reticleBox.classList.add('is-ocr-pulse');
  }

  function showCameraAlert(message) {
    if (!els.cameraAlert) return;
    if (!message) {
      els.cameraAlert.classList.add('hidden');
      els.cameraAlert.textContent = '';
      return;
    }
    els.cameraAlert.textContent = message;
    els.cameraAlert.classList.remove('hidden');
  }

  function updateTorchButtonUi() {
    if (!els.torchBtn) return;
    var span = els.torchBtn.querySelector('span');
    if (span) span.textContent = state.torchOn ? 'Torch on' : 'Torch';
    if (state.torchOn) {
      els.torchBtn.classList.add(
        'border-amber-500',
        'bg-amber-50',
        'dark:bg-amber-950/50',
        'text-amber-800',
        'dark:text-amber-200',
      );
    } else {
      els.torchBtn.classList.remove(
        'border-amber-500',
        'bg-amber-50',
        'dark:bg-amber-950/50',
        'text-amber-800',
        'dark:text-amber-200',
      );
    }
  }

  function setPrimaryScanButtonMode(mode) {
    if (mode === 'live') {
      if (els.startBtn) els.startBtn.classList.add('hidden');
      if (els.rescanBtn) els.rescanBtn.classList.add('hidden');
      if (els.captureBtn) {
        els.captureBtn.classList.remove('hidden');
        els.captureBtn.disabled = false;
      }
      if (els.stopBtn) els.stopBtn.classList.remove('hidden');
    } else if (mode === 'locked') {
      if (els.startBtn) els.startBtn.classList.add('hidden');
      if (els.rescanBtn) els.rescanBtn.classList.remove('hidden');
      if (els.captureBtn) {
        els.captureBtn.classList.add('hidden');
        els.captureBtn.disabled = true;
      }
      if (els.stopBtn) els.stopBtn.classList.add('hidden');
      if (els.torchBtn) els.torchBtn.classList.add('hidden');
    } else {
      if (els.startBtn) els.startBtn.classList.remove('hidden');
      if (els.rescanBtn) els.rescanBtn.classList.add('hidden');
      if (els.captureBtn) {
        els.captureBtn.classList.add('hidden');
        els.captureBtn.disabled = true;
      }
      if (els.stopBtn) els.stopBtn.classList.add('hidden');
      if (els.torchBtn) els.torchBtn.classList.add('hidden');
    }
  }

  function updateTelemetry(engineLabel, confidence, rawText, parsedBarcode, candidates) {
    state.currentEngineLabel = engineLabel || state.currentEngineLabel;
    if (els.ocrEngineBadge) els.ocrEngineBadge.textContent = engineLabel || 'Idle';
    if (els.ocrConfidenceBadge) {
      els.ocrConfidenceBadge.textContent =
        typeof confidence === 'number' && !isNaN(confidence)
          ? 'Confidence: ' + Math.round(confidence) + '%'
          : 'Confidence: --';
    }
    if (els.ocrRawOutput) {
      var cleanRaw = (rawText || '').replace(/\s+/g, ' ').trim();
      els.ocrRawOutput.textContent = cleanRaw || 'No digits read yet';
    }
    if (els.ocrParsedOutput) {
      if (parsedBarcode) {
        var gs1 = isValidGs1CheckDigit(parsedBarcode) ? ' (GS1 valid)' : '';
        els.ocrParsedOutput.textContent = parsedBarcode + gs1;
      } else {
        els.ocrParsedOutput.textContent = '--';
      }
    }

    if (els.candidatesWrap && els.candidatesList) {
      els.candidatesList.innerHTML = '';
      if (candidates && candidates.length > 0) {
        els.candidatesWrap.classList.remove('hidden');
        candidates.slice(0, 5).forEach(function (cand) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className =
            'tl-btn tl-btn-xs font-mono ' +
            (cand.gs1Valid ? 'tl-btn-emerald-soft' : 'tl-btn-secondary');
          btn.textContent =
            cand.barcode +
            ' (' +
            cand.format +
            (cand.gs1Valid ? ', valid' : '') +
            ')';
          btn.addEventListener('click', function () {
            els.barcodeInput.value = cand.barcode;
            lookupBarcode(cand.barcode, { force: true, source: state.lastSource || 'manual' });
          });
          els.candidatesList.appendChild(btn);
        });
      } else {
        els.candidatesWrap.classList.add('hidden');
      }
    }
  }

  function triggerHapticFeedback() {
    if (navigator && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(35);
      } catch (e) {}
    }
  }

  function syncUrlBarcode(barcode) {
    if (!window.history || typeof window.history.replaceState !== 'function') return;
    try {
      var url = new URL(window.location.href);
      if (barcode) {
        url.searchParams.set('barcode', barcode);
      } else {
        url.searchParams.delete('barcode');
      }
      url.searchParams.delete('error');
      window.history.replaceState(null, '', url.pathname + url.search);
    } catch (e) {}
  }

  // --- Canvas Drawing (White Quiet Zone) & Adaptive Contrast Preprocessing ---

  function drawPaddedWhiteCanvas(source, sx, sy, sw, sh, targetCanvas, dw, dh, pad) {
    var margin = typeof pad === 'number' ? pad : 20;
    var w = dw + margin * 2;
    var h = dh + margin * 2;
    if (targetCanvas.width !== w) targetCanvas.width = w;
    if (targetCanvas.height !== h) targetCanvas.height = h;
    var ctx = targetCanvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(source, sx, sy, sw, sh, margin, margin, dw, dh);
    return { canvas: targetCanvas, ctx: ctx, width: w, height: h };
  }

  /**
   * Adaptive histogram percentile contrast stretch (2%..98%) so dim grocery aisles
   * don't crush to black and sunlit/glossy wrappers don't blow out to white.
   */
  function applyAdaptiveContrastPreprocess(ctx, width, height) {
    var imgData = ctx.getImageData(0, 0, width, height);
    var data = imgData.data;
    var totalPixels = width * height;
    if (totalPixels === 0) return;

    var hist = new Uint32Array(256);
    var lumBuf = new Uint8Array(totalPixels);

    for (var i = 0, p = 0; i < data.length; i += 4, p++) {
      var a = data[i + 3];
      var lum;
      if (a === 255) {
        lum = (data[i] * 54 + data[i + 1] * 183 + data[i + 2] * 19) >> 8;
      } else if (a === 0) {
        lum = 255;
      } else {
        var alpha = a / 255;
        var r = data[i] * alpha + 255 * (1 - alpha);
        var g = data[i + 1] * alpha + 255 * (1 - alpha);
        var b = data[i + 2] * alpha + 255 * (1 - alpha);
        lum = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
      }
      lumBuf[p] = lum;
      hist[lum]++;
    }

    var lowCut = Math.floor(totalPixels * 0.02);
    var highCut = Math.floor(totalPixels * 0.98);
    var acc = 0;
    var lowVal = 0;
    var highVal = 255;
    var foundLow = false;

    for (var bin = 0; bin < 256; bin++) {
      acc += hist[bin];
      if (!foundLow && acc >= lowCut) {
        lowVal = bin;
        foundLow = true;
      }
      if (acc >= highCut) {
        highVal = bin;
        break;
      }
    }

    var span = highVal - lowVal;
    if (span < 20) {
      // Very flat contrast: fall back to gentle stretch around mean
      lowVal = Math.max(0, lowVal - 18);
      highVal = Math.min(255, highVal + 18);
      span = Math.max(1, highVal - lowVal);
    }

    var lut = new Uint8ClampedArray(256);
    for (var k = 0; k < 256; k++) {
      var norm = (k - lowVal) / span;
      if (norm <= 0) lut[k] = 0;
      else if (norm >= 1) lut[k] = 255;
      else lut[k] = Math.round(norm * 255);
    }

    for (var j = 0, q = 0; j < data.length; j += 4, q++) {
      var v = lut[lumBuf[q]];
      data[j] = v;
      data[j + 1] = v;
      data[j + 2] = v;
      data[j + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
  }

  /**
   * Map the visible #scanner-reticle-box DOM rectangle back into native video coordinates,
   * accounting for CSS `object-fit: cover` cropping across mobile and desktop viewports.
   */
  function computeReticleVideoRect(video, reticleBox) {
    var vw = video.videoWidth;
    var vh = video.videoHeight;
    var vRect = video.getBoundingClientRect ? video.getBoundingClientRect() : null;
    var rRect =
      reticleBox && reticleBox.getBoundingClientRect
        ? reticleBox.getBoundingClientRect()
        : null;

    if (
      vRect &&
      rRect &&
      vRect.width > 10 &&
      vRect.height > 10 &&
      rRect.width > 10 &&
      rRect.height > 10
    ) {
      var cw = vRect.width;
      var ch = vRect.height;
      var coverScale = Math.max(cw / vw, ch / vh);
      var offsetX = (vw * coverScale - cw) * 0.5;
      var offsetY = (vh * coverScale - ch) * 0.5;

      var rx0 = rRect.left - vRect.left;
      var ry0 = rRect.top - vRect.top;
      var sx = Math.max(0, Math.floor((rx0 + offsetX) / coverScale));
      var sy = Math.max(0, Math.floor((ry0 + offsetY) / coverScale));
      var sw = Math.min(vw - sx, Math.ceil(rRect.width / coverScale));
      var sh = Math.min(vh - sy, Math.ceil(rRect.height / coverScale));

      if (sw >= 24 && sh >= 24) {
        return { sx: sx, sy: sy, sw: sw, sh: sh };
      }
    }

    return {
      sx: Math.floor(vw * 0.07),
      sy: Math.floor(vh * 0.26),
      sw: Math.floor(vw * 0.86),
      sh: Math.floor(vh * 0.48),
    };
  }

  function captureVideoRoiFrame(padOverride) {
    var video = els.video;
    if (!video || !video.videoWidth || !video.videoHeight || !els.roiCanvas) return null;

    var profile = getDeviceProfile();
    var roi = computeReticleVideoRect(video, els.reticleBox);
    var maxTargetW = profile.lowEnd ? Math.min(960, profile.roiMaxW + 240) : 1440;
    var scale = roi.sw < 540 ? 2 : roi.sw < 840 ? 1.35 : 1;
    var dw = Math.max(280, Math.min(maxTargetW, Math.round(roi.sw * scale)));
    var dh = Math.max(120, Math.round(roi.sh * (dw / roi.sw)));
    // Live camera barcode scans use pad = 0 so clipped bars never receive fake white quiet zones
    var pad = typeof padOverride === 'number' ? padOverride : 0;

    return drawPaddedWhiteCanvas(
      video,
      roi.sx,
      roi.sy,
      roi.sw,
      roi.sh,
      els.roiCanvas,
      dw,
      dh,
      pad,
    );
  }

  function captureSnapshotDataUrlFromVideo() {
    var video = els.video;
    if (!video || !video.videoWidth || !video.videoHeight) return '';
    try {
      var snapCanvas = document.createElement('canvas');
      var maxW = 1280;
      var scale = Math.min(1, maxW / video.videoWidth);
      snapCanvas.width = Math.round(video.videoWidth * scale);
      snapCanvas.height = Math.round(video.videoHeight * scale);
      var ctx = snapCanvas.getContext('2d');
      ctx.drawImage(video, 0, 0, snapCanvas.width, snapCanvas.height);
      return snapCanvas.toDataURL('image/jpeg', 0.86);
    } catch (e) {
      return '';
    }
  }

  /**
   * Crop the printed-digit band underneath standard 1D barcodes (lower ~44% of ROI),
   * upscale slightly if small for Tesseract LSTM, and apply adaptive contrast normalization.
   */
  function createLowerDigitBandCanvas(sourceCanvas) {
    if (!sourceCanvas || sourceCanvas.width < 40 || sourceCanvas.height < 40) return null;
    var crop = document.createElement('canvas');
    var sy = Math.floor(sourceCanvas.height * 0.56);
    var sh = Math.max(24, sourceCanvas.height - sy);
    var upscale = sh < 84 ? Math.min(2, 96 / sh) : 1;
    var dw = Math.min(1100, Math.round(sourceCanvas.width * upscale));
    var dh = Math.round(sh * (dw / sourceCanvas.width));
    var pad = 16;

    crop.width = dw + pad * 2;
    crop.height = dh + pad * 2;
    var ctx = crop.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, crop.width, crop.height);
    ctx.drawImage(sourceCanvas, 0, sy, sourceCanvas.width, sh, pad, pad, dw, dh);
    applyAdaptiveContrastPreprocess(ctx, crop.width, crop.height);
    return crop;
  }

  function createOcrPaddedCopy(sourceCanvas) {
    var copy = document.createElement('canvas');
    var pad = 16;
    copy.width = sourceCanvas.width + pad * 2;
    copy.height = sourceCanvas.height + pad * 2;
    var ctx = copy.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, copy.width, copy.height);
    ctx.drawImage(sourceCanvas, pad, pad);
    applyAdaptiveContrastPreprocess(ctx, copy.width, copy.height);
    return copy;
  }

  // --- Tesseract.js Lazy, Serialized Worker ---

  function loadScriptOnce(src) {
    return new Promise(function (resolve, reject) {
      if (window.Tesseract) {
        resolve(window.Tesseract);
        return;
      }
      var existing = document.querySelector('script[data-truelabel-tesseract]');
      if (existing) {
        existing.addEventListener('load', function () {
          resolve(window.Tesseract);
        });
        existing.addEventListener('error', reject);
        return;
      }
      var script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.setAttribute('data-truelabel-tesseract', 'true');
      script.onload = function () {
        resolve(window.Tesseract);
      };
      script.onerror = function () {
        reject(new Error('Could not load Tesseract OCR library. Local barcode bar scanning remains active.'));
      };
      document.head.appendChild(script);
    });
  }

  function ensureOcrWorker() {
    if (state.ocrWorker) {
      return Promise.resolve(state.ocrWorker);
    }
    if (state.ocrLoadingPromise) {
      return state.ocrLoadingPromise;
    }

    if (els.ocrEngineBadge && !state.scanLocked) {
      els.ocrEngineBadge.textContent = 'Loading Tesseract OCR...';
    }

    state.ocrLoadingPromise = loadScriptOnce(TESSERACT_CDN)
      .then(function (Tesseract) {
        if (!Tesseract || typeof Tesseract.createWorker !== 'function') {
          throw new Error('OCR engine failed to initialize.');
        }
        return Tesseract.createWorker('eng', 1, {
          logger: function (m) {
            if (m && m.status && els.ocrEngineBadge && state.ocrLoadingPromise && !state.scanLocked) {
              var pct = typeof m.progress === 'number' ? ' ' + Math.round(m.progress * 100) + '%' : '';
              els.ocrEngineBadge.textContent = m.status + pct;
            }
          },
        });
      })
      .then(function (worker) {
        state.ocrWorker = worker;
        state.ocrLastParamsKey = '';
        state.ocrLoadingPromise = null;
        state.ocrFailed = false;
        return worker;
      })
      .catch(function (err) {
        state.ocrLoadingPromise = null;
        state.ocrFailed = true;
        throw err;
      });

    return state.ocrLoadingPromise;
  }

  /**
   * Run Tesseract OCR serialized through state.ocrQueue so concurrent callers never
   * clobber worker.setParameters() or cause parallel WASM contention on low-end devices.
   */
  function runOcrOnCanvas(canvas, psmMode, whitelist) {
    var mode = psmMode || '7';
    var wl = typeof whitelist === 'string' ? whitelist : '0123456789 ';
    var paramsKey = mode + '|' + wl;

    var job = state.ocrQueue.then(function () {
      return ensureOcrWorker().then(function (worker) {
        var prep =
          state.ocrLastParamsKey === paramsKey
            ? Promise.resolve()
            : worker
                .setParameters({
                  tessedit_char_whitelist: wl,
                  tessedit_pageseg_mode: mode,
                })
                .then(function () {
                  state.ocrLastParamsKey = paramsKey;
                });
        return prep.then(function () {
          return worker.recognize(canvas);
        });
      });
    });

    // Keep queue alive even if a single OCR call fails
    state.ocrQueue = job.catch(function () {});
    return job;
  }

  // --- Barcode Bar Decoders (Native BarcodeDetector First + Pure-JS Scanline Fallback) ---

  function initBarcodeDetector() {
    if (state.barcodeDetectorChecked) {
      return Promise.resolve(state.barcodeDetector);
    }
    state.barcodeDetectorChecked = true;
    if (!('BarcodeDetector' in window)) {
      return Promise.resolve(null);
    }
    var desired = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];
    if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
      return window.BarcodeDetector.getSupportedFormats()
        .then(function (supported) {
          var filtered = desired.filter(function (f) {
            return supported.indexOf(f) !== -1;
          });
          if (filtered.length === 0) return null;
          state.barcodeDetector = new window.BarcodeDetector({ formats: filtered });
          return state.barcodeDetector;
        })
        .catch(function () {
          try {
            state.barcodeDetector = new window.BarcodeDetector({ formats: desired });
          } catch (e) {
            state.barcodeDetector = null;
          }
          return state.barcodeDetector;
        });
    }
    try {
      state.barcodeDetector = new window.BarcodeDetector({ formats: desired });
    } catch (e) {
      state.barcodeDetector = null;
    }
    return Promise.resolve(state.barcodeDetector);
  }

  function runLocalBarcodeDecoder(ctx, width, height, decodeOptions) {
    if (!shouldUseBarcodeBars()) return null;
    if (!decoderLib) return null;
    try {
      var imgData = ctx.getImageData(0, 0, width, height);
      var hit =
        typeof decoderLib.decodeWithMeta === 'function'
          ? decoderLib.decodeWithMeta(imgData, decodeOptions)
          : decoderLib.decodeFromImageData(imgData, decodeOptions);
      if (hit && hit.barcode) {
        return {
          barcode: hit.barcode,
          format: hit.format || detectFormat(hit.barcode),
          gs1Valid: Boolean(hit.gs1Valid),
          votes: typeof hit.votes === 'number' ? hit.votes : 2,
          avgErr: typeof hit.avgErr === 'number' ? hit.avgErr : 0.12,
          sourceEngine: 'local',
          engine: 'Local Barcode (' + (hit.format || '1D') + ')',
        };
      }
    } catch (e) {}
    return null;
  }

  function runNativeBarcodeDetect(source) {
    if (!shouldUseBarcodeBars()) {
      return Promise.resolve(null);
    }
    return initBarcodeDetector().then(function (detector) {
      if (!detector) return null;
      return detector
        .detect(source)
        .then(function (codes) {
          if (!codes || codes.length === 0) return null;
          for (var i = 0; i < codes.length; i++) {
            var norm = normalizeBarcode(codes[i].rawValue || '');
            if (norm.length < 4 || norm.length > 48) continue;
            var fmt = formatSymbologyLabel(codes[i].format, norm);
            var isEanUpc = fmt === 'EAN-13' || fmt === 'EAN-8' || fmt === 'UPC-A';
            var gs1 = isValidGs1CheckDigit(norm);
            if (isEanUpc && !gs1) continue;
            return {
              barcode: norm,
              format: fmt,
              gs1Valid: gs1,
              votes: 3,
              avgErr: 0.05,
              sourceEngine: 'native',
              engine: 'Native BarcodeDetector (' + fmt + ')',
            };
          }
          return null;
        })
        .catch(function () {
          return null;
        });
    });
  }

  /**
   * Browser-independent pure-JS scanline decoder runs first for deterministic cross-browser
   * reticle accuracy, with native BarcodeDetector as an additive fallback when supported.
   */
  function detectBarcodeBarsFromCanvas(frame, decodeOptions) {
    if (!shouldUseBarcodeBars() || !frame) {
      return Promise.resolve(null);
    }
    var localHit = runLocalBarcodeDecoder(frame.ctx, frame.width, frame.height, decodeOptions);
    if (localHit) {
      return Promise.resolve(localHit);
    }
    return runNativeBarcodeDetect(frame.canvas);
  }

  // --- Camera Lifecycle & Scan Lock ---

  function pickPreferredRearCamera(videoInputs) {
    for (var i = 0; i < videoInputs.length; i++) {
      var lbl = (videoInputs[i].label || '').toLowerCase();
      if (
        lbl.indexOf('back') !== -1 ||
        lbl.indexOf('rear') !== -1 ||
        lbl.indexOf('environment') !== -1
      ) {
        return videoInputs[i].deviceId;
      }
    }
    return '';
  }

  function populateCameraList() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      return Promise.resolve();
    }
    return navigator.mediaDevices
      .enumerateDevices()
      .then(function (devices) {
        var videoInputs = devices.filter(function (d) {
          return d.kind === 'videoinput';
        });
        if (!els.cameraSelect || videoInputs.length <= 1) return;

        var currentVal = els.cameraSelect.value;
        els.cameraSelect.innerHTML = '';
        videoInputs.forEach(function (dev, idx) {
          var opt = document.createElement('option');
          opt.value = dev.deviceId;
          opt.textContent = dev.label || 'Camera ' + (idx + 1);
          els.cameraSelect.appendChild(opt);
        });
        if (currentVal) {
          els.cameraSelect.value = currentVal;
        } else {
          var rearId = pickPreferredRearCamera(videoInputs);
          if (rearId) els.cameraSelect.value = rearId;
        }
        els.cameraSelect.classList.remove('hidden');
      })
      .catch(function () {});
  }

  function tryGetUserMediaWithFallback(deviceId, profile) {
    var maxW = profile && profile.cameraMaxW ? profile.cameraMaxW : 1280;
    var maxH = profile && profile.cameraMaxH ? profile.cameraMaxH : 720;
    var attempts = [];
    if (deviceId) {
      attempts.push({
        audio: false,
        video: { deviceId: { exact: deviceId }, width: { ideal: maxW }, height: { ideal: maxH } },
      });
      attempts.push({
        audio: false,
        video: { deviceId: { exact: deviceId } },
      });
    }
    attempts.push({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: maxW }, height: { ideal: maxH } },
    });
    attempts.push({
      audio: false,
      video: { facingMode: 'environment' },
    });
    attempts.push({ audio: false, video: true });

    var idx = 0;
    function next(lastErr) {
      if (idx >= attempts.length) {
        return Promise.reject(lastErr || new Error('No accessible camera stream'));
      }
      var constraint = attempts[idx++];
      return navigator.mediaDevices.getUserMedia(constraint).catch(function (err) {
        var name = err && err.name ? err.name : '';
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          return Promise.reject(err);
        }
        return next(err);
      });
    }

    return next(null);
  }

  function waitForVideoMetadata(video) {
    if (video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 1) {
      return Promise.resolve();
    }
    return new Promise(function (resolve) {
      var settled = false;
      function done() {
        if (settled) return;
        settled = true;
        video.removeEventListener('loadedmetadata', done);
        video.removeEventListener('canplay', done);
        resolve();
      }
      video.addEventListener('loadedmetadata', done);
      video.addEventListener('canplay', done);
      window.setTimeout(done, 2500);
    });
  }

  function stopCamera(options) {
    var preserveSnapshot = Boolean(options && options.preserveSnapshot);
    var lockedBarcode = options && options.lockedBarcode ? options.lockedBarcode : '';

    state.isScanning = false;
    state.torchOn = false;
    updateTorchButtonUi();

    if (state.ocrTimer) {
      window.clearTimeout(state.ocrTimer);
      state.ocrTimer = null;
    }
    if (state.barcodeTimer) {
      window.clearTimeout(state.barcodeTimer);
      state.barcodeTimer = null;
    }

    if (state.stream) {
      state.stream.getTracks().forEach(function (track) {
        try {
          track.stop();
        } catch (e) {}
      });
      state.stream = null;
    }

    if (els.video) {
      els.video.srcObject = null;
      els.video.classList.add('hidden');
    }

    if (preserveSnapshot) {
      if (els.reticle) els.reticle.classList.remove('hidden');
      setReticleState(
        'locked',
        lockedBarcode ? 'Locked: ' + lockedBarcode : 'Scan locked',
        'Scan held. Inspect the result or scan another barcode.',
      );
      setPrimaryScanButtonMode('locked');
      setStatus(
        lockedBarcode ? 'Barcode locked: ' + lockedBarcode : 'Barcode locked',
        'locked',
      );
    } else {
      if (els.reticle) els.reticle.classList.add('hidden');
      setReticleState('idle');
      if (els.standby && els.uploadPreview && els.uploadPreview.classList.contains('hidden')) {
        els.standby.classList.remove('hidden');
      }
      setPrimaryScanButtonMode(state.scanLocked ? 'locked' : 'standby');
      if (!state.scanLocked) {
        setStatus('Camera standby', 'idle');
      }
    }
  }

  function evaluateConsensusAndMaybeLock(detection, confidence, rawText, candidates) {
    if (!detection || !detection.barcode || state.scanLocked) return false;
    if (!state.consensus) {
      handleDetectedBarcode(detection.barcode, detection.engine, confidence, rawText, candidates);
      return true;
    }

    var verdict = state.consensus.push({
      barcode: detection.barcode,
      format: detection.format,
      gs1Valid: detection.gs1Valid,
      isOcr: Boolean(detection.isOcr),
      votes: detection.votes,
      avgErr: detection.avgErr,
      confidence: confidence,
    });

    if (verdict.shouldLock) {
      handleDetectedBarcode(verdict.barcode, detection.engine, confidence, rawText, candidates);
      return true;
    }

    // Visual confirming feedback while accumulating 2nd frame
    if (verdict.required > 0 && verdict.count > 0 && state.isScanning && !state.scanLocked) {
      setReticleState(
        'scanning',
        'Confirming ' + verdict.barcode + ' (' + verdict.count + '/' + verdict.required + ')',
        'Hold steady to verify barcode digits...',
      );
    }
    return false;
  }

  function scheduleBarcodeLoop(delayOverride) {
    if (!state.isScanning || state.scanLocked || document.hidden) return;
    var profile = getDeviceProfile();
    var waitMs = typeof delayOverride === 'number' ? delayOverride : profile.barBaseIntervalMs;

    state.barcodeTimer = window.setTimeout(function () {
      if (!state.isScanning || state.scanLocked || document.hidden) return;
      if (els.video.readyState < 2 || !els.video.videoWidth || !shouldUseBarcodeBars()) {
        scheduleBarcodeLoop();
        return;
      }

      state.frameTick += 1;
      var t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      var currentProfile = getDeviceProfile();
      var roiFrame = captureVideoRoiFrame(0);
      var liveOpts = {
        fastMode: currentProfile.lowEnd,
        includeTilt: state.frameTick % 2 === 0,
        checkVertical: state.frameTick % 3 === 0,
        includeMeta: true,
      };

      detectBarcodeBarsFromCanvas(roiFrame, liveOpts)
        .then(function (hit) {
          if (hit && state.isScanning && !state.scanLocked) {
            var cands = [
              {
                barcode: hit.barcode,
                format: hit.format,
                gs1Valid: hit.gs1Valid,
                score: hit.gs1Valid ? 140 : 110,
              },
            ];
            evaluateConsensusAndMaybeLock(hit, 99, hit.barcode, cands);
          }
        })
        .finally(function () {
          if (state.isScanning && !state.scanLocked && !document.hidden) {
            var t1 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
            var dt = t1 - t0;
            if (dt > 70) {
              state.slowFrameStreak += 1;
              if (state.slowFrameStreak >= 3) {
                state.adaptiveLowEnd = true;
              }
            } else if (dt < 35) {
              state.slowFrameStreak = 0;
            }
            var nextDelay = Math.max(
              currentProfile.barBaseIntervalMs,
              Math.min(850, Math.round(dt * 1.8)),
            );
            scheduleBarcodeLoop(nextDelay);
          }
        });
    }, waitMs);
  }

  function scheduleOcrLoop(delayOverride) {
    if (!state.isScanning || state.scanLocked || document.hidden) return;
    var profile = getDeviceProfile();
    var waitMs = typeof delayOverride === 'number' ? delayOverride : profile.ocrIntervalMs;

    state.ocrTimer = window.setTimeout(function () {
      if (!state.isScanning || state.scanLocked || document.hidden) return;
      if (state.ocrBusy || els.video.readyState < 2 || !els.video.videoWidth || !shouldUseOcr()) {
        scheduleOcrLoop();
        return;
      }

      // In Auto mode, defer heavy Tesseract WASM load until optical bar scanning has had a fair chance
      if (
        getEngineMode() === 'auto' &&
        !state.ocrWorker &&
        Date.now() - state.scanStartedAt < OCR_AUTO_WARMUP_DELAY_MS
      ) {
        scheduleOcrLoop(700);
        return;
      }

      var frame = captureVideoRoiFrame(0);
      if (!frame) {
        scheduleOcrLoop();
        return;
      }

      var digitBand = createLowerDigitBandCanvas(frame.canvas);
      state.ocrBusy = true;
      pulseOcrReticle();

      // Step 1: Read the lower digit strip with digit+space whitelist (PSM 7 single line)
      runOcrOnCanvas(digitBand || frame.canvas, '7', '0123456789 ')
        .then(function (result) {
          if (!state.isScanning || state.scanLocked) return null;
          var text = result && result.data ? result.data.text : '';
          var conf = result && result.data ? result.data.confidence : null;
          var candidates = extractBarcodeCandidates(text);
          var hasGs1Long = candidates.some(function (c) {
            return c.gs1Valid && c.barcode.length >= 12;
          });

          if (hasGs1Long || candidates.length > 0) {
            return { data: { text: text, confidence: conf }, candidates: candidates };
          }

          // Step 2: Adaptive full-ROI fallback WITH quiet margin padding & without digit-only whitelist
          var ocrCopy = createOcrPaddedCopy(frame.canvas);
          return runOcrOnCanvas(ocrCopy, '6', '').then(function (fullRes) {
            var fullText = fullRes && fullRes.data ? fullRes.data.text : '';
            var fullConf = fullRes && fullRes.data ? fullRes.data.confidence : conf;
            return {
              data: { text: fullText, confidence: fullConf },
              candidates: extractBarcodeCandidates(fullText),
            };
          });
        })
        .then(function (res) {
          if (!state.isScanning || state.scanLocked || !res) return;
          var text = res.data ? res.data.text : '';
          var conf = res.data ? res.data.confidence : null;
          var candidates = res.candidates || extractBarcodeCandidates(text);
          var best = candidates.length > 0 ? candidates[0] : null;

          updateTelemetry(
            'Tesseract OCR (Live)',
            conf,
            text,
            best ? best.barcode : '',
            candidates,
          );

          if (best && best.gs1Valid && (conf === null || conf >= 52)) {
            evaluateConsensusAndMaybeLock(
              {
                barcode: best.barcode,
                format: best.format,
                gs1Valid: best.gs1Valid,
                isOcr: true,
                engine: 'Tesseract OCR (Live)',
              },
              conf,
              text,
              candidates,
            );
          }
        })
        .catch(function (err) {
          if (!shouldUseBarcodeBars()) {
            showCameraAlert(err && err.message ? err.message : 'OCR processing paused.');
          } else if (els.ocrEngineBadge && !state.scanLocked) {
            els.ocrEngineBadge.textContent = 'Local Barcode Active (OCR offline)';
          }
        })
        .finally(function () {
          state.ocrBusy = false;
          if (state.isScanning && !state.scanLocked && !document.hidden) {
            scheduleOcrLoop();
          }
        });
    }, waitMs);
  }

  function startCamera(deviceId) {
    showCameraAlert('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showCameraAlert(
        'Live camera access is unavailable in this browser context (HTTPS or localhost is required). Drop, paste, or upload a barcode photo, or enter digits manually.',
      );
      setStatus('Camera unavailable', 'error');
      return;
    }

    var profile = getDeviceProfile();
    state.scanLocked = false;
    state.frameTick = 0;
    state.scanStartedAt = Date.now();
    state.slowFrameStreak = 0;
    if (state.consensus) state.consensus.reset();
    revokeActiveObjectUrl();
    stopCamera();

    if (els.uploadPreview) {
      els.uploadPreview.removeAttribute('src');
      els.uploadPreview.classList.add('hidden');
    }
    if (els.standby) els.standby.classList.add('hidden');
    setStatus('Requesting camera permission...', 'busy');

    els.video.setAttribute('playsinline', '');
    els.video.setAttribute('webkit-playsinline', '');
    els.video.muted = true;

    tryGetUserMediaWithFallback(deviceId, profile)
      .then(function (stream) {
        state.stream = stream;
        state.isScanning = true;
        state.lastSource = 'camera';
        els.video.srcObject = stream;
        els.video.classList.remove('hidden');
        if (els.reticle) els.reticle.classList.remove('hidden');
        setReticleState('scanning', activeScanHudLabel());
        setPrimaryScanButtonMode('live');

        var track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === 'function') {
          try {
            var caps = track.getCapabilities();
            if (caps && caps.torch && els.torchBtn) {
              els.torchBtn.classList.remove('hidden');
            }
            if (
              caps &&
              Array.isArray(caps.focusMode) &&
              caps.focusMode.indexOf('continuous') !== -1 &&
              typeof track.applyConstraints === 'function'
            ) {
              track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(function () {});
            }
          } catch (e) {}
        }

        populateCameraList();
        var playPromise = els.video.play();
        var playReady =
          playPromise && typeof playPromise.then === 'function'
            ? playPromise.catch(function () {})
            : Promise.resolve();
        return Promise.all([playReady, waitForVideoMetadata(els.video)]);
      })
      .then(function () {
        if (!state.isScanning) return;
        setStatus(
          getEngineMode() === 'barcode'
            ? 'Scanning inside frame...'
            : 'Scanning barcode + OCR inside frame...',
          'active',
        );

        // Only eagerly load Tesseract when explicitly in OCR-only mode; Auto mode warms lazily if bars don't match
        if (getEngineMode() === 'ocr') {
          ensureOcrWorker().catch(function (err) {
            showCameraAlert(
              err && err.message
                ? err.message
                : 'Could not start OCR engine. Enter barcode digits manually.',
            );
          });
        } else if (els.ocrEngineBadge) {
          els.ocrEngineBadge.textContent =
            getEngineMode() === 'barcode'
              ? 'Local Barcode (Instant)'
              : 'Barcode + Lazy OCR';
        }

        scheduleBarcodeLoop(80);
        if (shouldUseOcr()) {
          scheduleOcrLoop(getEngineMode() === 'ocr' ? 650 : OCR_AUTO_WARMUP_DELAY_MS);
        }
      })
      .catch(function (err) {
        stopCamera();
        var msg =
          err && err.name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow camera access in your browser settings, upload a barcode photo, or enter the digits manually.'
            : 'Could not access your camera (' +
              (err && err.message ? err.message : 'unavailable') +
              '). You can still upload a barcode photo or enter digits manually.';
        showCameraAlert(msg);
        setStatus('Camera blocked', 'error');
      });
  }

  function runSequentialStaticOcr(frame) {
    var digitBand = createLowerDigitBandCanvas(frame.canvas);
    var ocrFullCanvas = createOcrPaddedCopy(frame.canvas);

    var combinedParts = [];
    var bestConf = null;

    function mergeRes(r) {
      if (r && r.data) {
        if (r.data.text) combinedParts.push(r.data.text);
        if (typeof r.data.confidence === 'number') {
          bestConf = bestConf === null ? r.data.confidence : Math.max(bestConf, r.data.confidence);
        }
      }
    }

    var p = digitBand
      ? runOcrOnCanvas(digitBand, '7', '0123456789 ').then(mergeRes)
      : Promise.resolve();

    return p
      .then(function () {
        var curCandidates = extractBarcodeCandidates(combinedParts.join('\n'));
        var hasStrong = curCandidates.some(function (c) {
          return c.gs1Valid && c.barcode.length >= 12;
        });
        if (hasStrong) return null;
        return runOcrOnCanvas(ocrFullCanvas, '6', '').then(mergeRes);
      })
      .then(function () {
        var curCandidates = extractBarcodeCandidates(combinedParts.join('\n'));
        if (curCandidates.length > 0) {
          return {
            text: combinedParts.join('\n'),
            conf: bestConf,
            candidates: curCandidates,
          };
        }
        return runOcrOnCanvas(ocrFullCanvas, '11', '').then(function (sparseRes) {
          mergeRes(sparseRes);
          var finalText = combinedParts.join('\n');
          return {
            text: finalText,
            conf: bestConf,
            candidates: extractBarcodeCandidates(finalText),
          };
        });
      });
  }

  function captureSingleOcrFrame() {
    if (!state.isScanning || els.video.readyState < 2 || !els.video.videoWidth) return;
    var frame = captureVideoRoiFrame(0);
    if (!frame) return;

    setStatus('Analyzing frame...', 'busy');
    pulseOcrReticle();
    els.captureBtn.disabled = true;

    var snapOpts = { fastMode: false, includeTilt: true, checkVertical: true, includeMeta: true };
    detectBarcodeBarsFromCanvas(frame, snapOpts)
      .then(function (barHit) {
        if (barHit) {
          handleDetectedBarcode(barHit.barcode, barHit.engine + ' (Snap)', 99, barHit.barcode, [
            {
              barcode: barHit.barcode,
              format: barHit.format,
              gs1Valid: barHit.gs1Valid,
              score: barHit.gs1Valid ? 140 : 110,
            },
          ]);
          return;
        }

        if (!shouldUseOcr()) {
          showCameraAlert(
            'Could not read barcode bars inside the green frame. Ensure the entire barcode and margins fit inside the frame or switch to Auto: Barcode + OCR.',
          );
          return;
        }

        return runSequentialStaticOcr(frame).then(function (ocrOut) {
          var candidates = ocrOut.candidates;
          var best = candidates.length > 0 ? candidates[0] : null;
          var confidentGs1 =
            best &&
            best.gs1Valid &&
            ((best.barcode.length >= 12 && (ocrOut.conf === null || ocrOut.conf >= 55)) ||
              (best.barcode.length === 8 && typeof ocrOut.conf === 'number' && ocrOut.conf >= 75));

          if (confidentGs1) {
            handleDetectedBarcode(
              best.barcode,
              'Tesseract OCR (Snap)',
              ocrOut.conf,
              ocrOut.text,
              candidates,
            );
          } else if (best) {
            updateTelemetry('Tesseract OCR (Snap)', ocrOut.conf, ocrOut.text, best.barcode, candidates);
            els.barcodeInput.value = best.barcode;
            showCameraAlert(
              'Detected unverified digits (' +
                best.barcode +
                '). Tap a candidate chip or verify before checking catalog.',
            );
          } else {
            updateTelemetry('Tesseract OCR (Snap)', ocrOut.conf, ocrOut.text, '', candidates);
            showCameraAlert('No 8–14 digit barcode was detected in that frame. Move closer or adjust lighting and try again.');
          }
        });
      })
      .catch(function (err) {
        showCameraAlert(err && err.message ? err.message : 'Frame capture failed.');
      })
      .finally(function () {
        if (state.isScanning && !state.scanLocked) {
          setStatus('Scanning barcode + OCR...', 'active');
          if (els.captureBtn) els.captureBtn.disabled = false;
        }
      });
  }

  // --- Uploaded / Dropped / Pasted Photo Barcode + OCR ---

  function handleUploadedImage(file) {
    if (!file) return;
    state.scanLocked = false;
    state.lastSource = 'photo';
    if (state.consensus) state.consensus.reset();
    stopCamera();
    showCameraAlert('');
    setStatus('Reading barcode from photo...', 'busy');

    revokeActiveObjectUrl();
    var objectUrl = URL.createObjectURL(file);
    state.activeObjectUrl = objectUrl;
    var img = new Image();
    img.onload = function () {
      if (els.standby) els.standby.classList.add('hidden');
      if (els.uploadPreview) {
        els.uploadPreview.src = objectUrl;
        els.uploadPreview.classList.remove('hidden');
      }
      if (els.reticle) els.reticle.classList.remove('hidden');
      setReticleState('scanning', 'Decoding photo...', 'Analyzing barcode bars and digits...');

      var profile = getDeviceProfile();
      var maxDim = profile.photoMaxDim;
      var srcW = img.naturalWidth || img.width || 640;
      var srcH = img.naturalHeight || img.height || 360;
      var scale = Math.min(2, maxDim / Math.max(srcW, srcH));
      var dw = Math.max(360, Math.round(srcW * scale));
      var dh = Math.max(200, Math.round(srcH * scale));

      var frame = drawPaddedWhiteCanvas(
        img,
        0,
        0,
        srcW,
        srcH,
        els.fullCanvas,
        dw,
        dh,
        24,
      );

      var photoOpts = { fastMode: false, includeTilt: true, checkVertical: true, includeMeta: true };

      // Step 1: Full image bar decoding; if missed on a wide phone photo, retry zoomed center crop
      detectBarcodeBarsFromCanvas(frame, photoOpts)
        .then(function (barHit) {
          if (barHit) return barHit;
          if (srcW >= 720 && srcH >= 520) {
            var cropW = Math.floor(srcW * 0.62);
            var cropH = Math.floor(srcH * 0.56);
            var cropX = Math.floor((srcW - cropW) * 0.5);
            var cropY = Math.floor((srcH - cropH) * 0.5);
            var zScale = Math.min(2, maxDim / Math.max(cropW, cropH));
            var zoomFrame = drawPaddedWhiteCanvas(
              img,
              cropX,
              cropY,
              cropW,
              cropH,
              els.roiCanvas,
              Math.round(cropW * zScale),
              Math.round(cropH * zScale),
              24,
            );
            return detectBarcodeBarsFromCanvas(zoomFrame, photoOpts);
          }
          return null;
        })
        .then(function (barHit) {
          if (barHit) {
            var cand = [
              {
                barcode: barHit.barcode,
                format: barHit.format,
                gs1Valid: barHit.gs1Valid,
                score: barHit.gs1Valid ? 140 : 110,
              },
            ];
            state.scanLocked = true;
            updateTelemetry(barHit.engine + ' (Photo)', 99, barHit.barcode, barHit.barcode, cand);
            setStatus('Barcode locked: ' + barHit.barcode, 'locked');
            setReticleState(
              'locked',
              'Locked: ' + barHit.barcode,
              'Photo scan held. Inspect the result or scan another barcode.',
            );
            setPrimaryScanButtonMode('locked');
            els.barcodeInput.value = barHit.barcode;
            triggerHapticFeedback();
            lookupBarcode(barHit.barcode, {
              force: true,
              source: 'photo',
              engineLabel: barHit.engine + ' (Photo)',
            });
            return;
          }

          if (!shouldUseOcr()) {
            setStatus('No barcode bars decoded in photo', 'error');
            if (els.reticle) els.reticle.classList.add('hidden');
            setReticleState('idle');
            showCameraAlert(
              'Could not decode barcode stripes in this photo. Switch mode to "Auto: Barcode + OCR" or enter the digits manually.',
            );
            return;
          }

          // Step 2: Serialized OCR fallback (digit strip -> adaptive full frame -> sparse)
          setStatus('Running OCR fallback on photo...', 'busy');
          return runSequentialStaticOcr(frame).then(function (ocrOut) {
            var candidates = ocrOut.candidates;
            var best = candidates.length > 0 ? candidates[0] : null;
            updateTelemetry(
              'Tesseract OCR (Photo)',
              ocrOut.conf,
              ocrOut.text,
              best ? best.barcode : '',
              candidates,
            );

            var confidentGs1 =
              best &&
              best.gs1Valid &&
              ((best.barcode.length >= 12 && (ocrOut.conf === null || ocrOut.conf >= 55)) ||
                (best.barcode.length === 8 && typeof ocrOut.conf === 'number' && ocrOut.conf >= 75));

            if (confidentGs1) {
              state.scanLocked = true;
              setStatus('Barcode locked: ' + best.barcode, 'locked');
              setReticleState(
                'locked',
                'Locked: ' + best.barcode,
                'Photo scan held. Inspect the result or scan another barcode.',
              );
              setPrimaryScanButtonMode('locked');
              els.barcodeInput.value = best.barcode;
              triggerHapticFeedback();
              lookupBarcode(best.barcode, {
                force: true,
                source: 'photo',
                engineLabel: 'Tesseract OCR (Photo)',
              });
            } else if (best) {
              setStatus('Verify detected digits', 'busy');
              if (els.reticle) els.reticle.classList.add('hidden');
              setReticleState('idle');
              els.barcodeInput.value = best.barcode;
              showCameraAlert(
                'Barcode bars were not readable and OCR digits (' +
                  best.barcode +
                  ') could not be GS1-verified. Tap a detected candidate chip below or edit the code and click "Check code".',
              );
            } else {
              setStatus('No barcode digits found in photo', 'error');
              if (els.reticle) els.reticle.classList.add('hidden');
              setReticleState('idle');
              showCameraAlert(
                'Could not isolate a barcode or 8–14 digit number in this photo. Try cropping closer to the barcode or type the digits manually.',
              );
            }
          });
        })
        .catch(function (err) {
          setStatus('Photo scan error', 'error');
          showCameraAlert(err && err.message ? err.message : 'Failed to process uploaded photo.');
        })
        .finally(function () {
          if (els.fileInput) els.fileInput.value = '';
        });
    };
    img.onerror = function () {
      revokeActiveObjectUrl();
      if (els.fileInput) els.fileInput.value = '';
      setStatus('Invalid image file', 'error');
      showCameraAlert('Could not read the selected image file.');
    };
    img.src = objectUrl;
  }

  // --- Detection Handling & Catalog API Lookup ---

  function handleDetectedBarcode(barcode, engineLabel, confidence, rawText, candidates) {
    if (state.scanLocked) return;

    var snapshotUrl = captureSnapshotDataUrlFromVideo();
    state.scanLocked = true;
    state.lastSource = 'camera';

    if (snapshotUrl && els.uploadPreview) {
      revokeActiveObjectUrl();
      els.uploadPreview.src = snapshotUrl;
      els.uploadPreview.classList.remove('hidden');
    }

    updateTelemetry(engineLabel, confidence, rawText, barcode, candidates);
    stopCamera({ preserveSnapshot: true, lockedBarcode: barcode });
    els.barcodeInput.value = barcode;
    triggerHapticFeedback();
    lookupBarcode(barcode, {
      force: true,
      source: 'camera',
      engineLabel: engineLabel,
    });
  }

  function lookupBarcode(rawCode, opts) {
    var clean = normalizeBarcode(rawCode);
    if (!clean) return;

    var now = Date.now();
    if (
      (!opts || !opts.force) &&
      clean === state.lastLookupCode &&
      now - state.lastLookupAt < COOLDOWN_MS
    ) {
      return;
    }

    var engineLabel =
      (opts && opts.engineLabel) || state.currentEngineLabel || 'Manual lookup';
    state.lastLookupCode = clean;
    state.lastLookupAt = now;
    if (opts && opts.source) {
      state.lastSource = opts.source;
    }

    if (state.redirectTimer) {
      window.clearTimeout(state.redirectTimer);
      state.redirectTimer = null;
    }

    if (els.resultEmpty) els.resultEmpty.classList.add('hidden');
    if (els.resultContent) els.resultContent.classList.add('hidden');
    if (els.resultLoading) els.resultLoading.classList.remove('hidden');

    var shouldRecord = !opts || opts.record !== false;
    var apiUrl =
      '/catalog/api/barcode/' +
      encodeURIComponent(clean) +
      (shouldRecord ? '?record=1' : '');

    fetch(apiUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    })
      .then(function (res) {
        if (!res.ok) throw new Error('Catalog lookup failed');
        return res.json();
      })
      .then(function (data) {
        state.scanLocked = true;
        syncUrlBarcode(data.barcode || clean);
        saveActiveScan(data, engineLabel);
        renderLookupResult(data, engineLabel);
        saveRecentScan(data);

        var redirectTarget = data.detailUrl || data.lookupUrl;
        if (data.found && els.autoRedirect && els.autoRedirect.checked && redirectTarget) {
          state.redirectTimer = window.setTimeout(function () {
            window.location.href = redirectTarget;
          }, 900);
        }
      })
      .catch(function () {
        if (els.resultLoading) els.resultLoading.classList.add('hidden');
        if (els.resultContent) {
          els.resultContent.innerHTML = '';
          var errBox = document.createElement('div');
          errBox.className =
            'p-4 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 space-y-2';
          var errTitle = document.createElement('div');
          errTitle.className = 'font-bold';
          errTitle.textContent = 'Lookup service unavailable';
          var errMsg = document.createElement('p');
          errMsg.textContent =
            'Could not reach the catalog lookup API for barcode ' +
            clean +
            '. Use "Check code" to open the direct lookup route.';
          errBox.appendChild(errTitle);
          errBox.appendChild(errMsg);
          els.resultContent.appendChild(errBox);
          els.resultContent.classList.remove('hidden');
        }
      });
  }

  function clearActiveScan(options) {
    var restartCamera = Boolean(options && options.restartCamera);
    state.scanLocked = false;
    state.lastLookupCode = '';
    state.lastLookupAt = 0;
    state.currentEngineLabel = '';
    if (state.consensus) state.consensus.reset();

    if (state.redirectTimer) {
      window.clearTimeout(state.redirectTimer);
      state.redirectTimer = null;
    }

    try {
      window.sessionStorage.removeItem(ACTIVE_SCAN_KEY);
    } catch (e) {}

    syncUrlBarcode('');
    showCameraAlert('');
    revokeActiveObjectUrl();

    if (els.barcodeInput) els.barcodeInput.value = '';
    if (els.uploadPreview) {
      els.uploadPreview.removeAttribute('src');
      els.uploadPreview.classList.add('hidden');
    }

    updateTelemetry('Idle', null, 'Waiting for frame or photo', '', []);

    if (els.resultContent) {
      els.resultContent.innerHTML = '';
      els.resultContent.classList.add('hidden');
    }
    if (els.resultLoading) els.resultLoading.classList.add('hidden');
    if (els.resultEmpty) els.resultEmpty.classList.remove('hidden');

    if (restartCamera) {
      startCamera(els.cameraSelect ? els.cameraSelect.value : '');
    } else {
      stopCamera();
      if (els.standby) els.standby.classList.remove('hidden');
      setPrimaryScanButtonMode('standby');
      setStatus('Camera standby', 'idle');
    }
  }

  function buildResultFooterControls() {
    var utilityRow = document.createElement('div');
    utilityRow.className =
      'flex items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800';

    var scanNextBtn = document.createElement('button');
    scanNextBtn.type = 'button';
    scanNextBtn.className = 'tl-btn tl-btn-sm tl-btn-subtle';
    scanNextBtn.textContent = 'Scan next barcode';
    scanNextBtn.addEventListener('click', function () {
      clearActiveScan({ restartCamera: state.lastSource === 'camera' });
    });

    var clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'tl-btn tl-btn-sm tl-btn-secondary';
    clearBtn.textContent = 'Clear result';
    clearBtn.addEventListener('click', function () {
      clearActiveScan({ restartCamera: false });
    });

    utilityRow.appendChild(scanNextBtn);
    utilityRow.appendChild(clearBtn);
    return utilityRow;
  }

  function renderLookupResult(data, engineLabel) {
    if (els.resultLoading) els.resultLoading.classList.add('hidden');
    if (els.resultEmpty) els.resultEmpty.classList.add('hidden');
    if (!els.resultContent) return;
    els.resultContent.innerHTML = '';

    var scannedCode = (data && (data.barcode || data.scannedBarcode)) || '';
    var formatLabel = (data && data.format) || detectFormat(scannedCode);
    var gs1Valid = Boolean(data && data.gs1Valid);

    if (data && data.found && data.product) {
      var prod = data.product;
      var score = Math.round(Number(prod.qualityScore || 0));
      var scoreTierClass =
        score >= 80
          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
          : score >= 60
            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
            : 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800';

      var topRow = document.createElement('div');
      topRow.className = 'flex items-start justify-between gap-3';

      var titleWrap = document.createElement('div');
      titleWrap.className = 'min-w-0';

      var badgeRow = document.createElement('div');
      badgeRow.className = 'flex flex-wrap items-center gap-2 mb-1.5';

      var matchBadge = document.createElement('span');
      matchBadge.className =
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold text-emerald-800 dark:text-emerald-300';
      var dot = document.createElement('span');
      dot.className = 'w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400';
      var matchText = document.createElement('span');
      matchText.textContent = 'Matched catalog record';
      matchBadge.appendChild(dot);
      matchBadge.appendChild(matchText);
      badgeRow.appendChild(matchBadge);

      if (engineLabel) {
        var sourceChip = document.createElement('span');
        sourceChip.className =
          'px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300';
        sourceChip.textContent = engineLabel;
        badgeRow.appendChild(sourceChip);
      }

      var h3 = document.createElement('h3');
      h3.className = 'text-lg font-black text-slate-950 dark:text-white leading-tight';
      h3.textContent = prod.name;

      var brandLine = document.createElement('p');
      brandLine.className = 'text-xs text-slate-600 dark:text-slate-300 mt-0.5';
      brandLine.textContent = prod.brand + ' (' + prod.category + ')';

      titleWrap.appendChild(badgeRow);
      titleWrap.appendChild(h3);
      titleWrap.appendChild(brandLine);

      var scoreSeal = document.createElement('div');
      scoreSeal.className =
        'shrink-0 px-3 py-2 rounded-lg border text-center ' + scoreTierClass;
      var scoreNum = document.createElement('div');
      scoreNum.className = 'font-mono text-xl font-black leading-none tabular-nums';
      scoreNum.textContent = String(score);
      var scoreSub = document.createElement('div');
      scoreSub.className = 'font-mono text-[10px] font-bold mt-0.5';
      scoreSub.textContent = '/100';
      scoreSeal.appendChild(scoreNum);
      scoreSeal.appendChild(scoreSub);

      topRow.appendChild(titleWrap);
      topRow.appendChild(scoreSeal);
      els.resultContent.appendChild(topRow);

      if (Array.isArray(prod.dietaryTags) && prod.dietaryTags.length > 0) {
        var tagsWrap = document.createElement('div');
        tagsWrap.className = 'flex flex-wrap gap-1.5';
        prod.dietaryTags.slice(0, 4).forEach(function (tag) {
          var tagEl = document.createElement('span');
          tagEl.className =
            'px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300';
          tagEl.textContent = tag;
          tagsWrap.appendChild(tagEl);
        });
        els.resultContent.appendChild(tagsWrap);
      }

      if (prod.status === 'banned') {
        var banAlert = document.createElement('div');
        banAlert.className =
          'p-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-xs font-semibold text-rose-900 dark:text-rose-200';
        banAlert.textContent =
          'Regulatory ban active: ' + (prod.banReason || 'Do not consume.');
        els.resultContent.appendChild(banAlert);
      }

      if (data.userConflict && data.userConflict.hasConflicts) {
        var conflictBox = document.createElement('div');
        conflictBox.className =
          'p-3 rounded-lg border text-xs font-semibold ' +
          (data.userConflict.hasAllergenConflict
            ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200'
            : 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200');
        var matched = (data.userConflict.matchedAllergies || []).join(', ');
        conflictBox.textContent = data.userConflict.hasAllergenConflict
          ? 'Allergen conflict for your profile: ' + matched
          : 'Dietary or nutrition warning against your saved profile.';
        els.resultContent.appendChild(conflictBox);
      }

      var meta = document.createElement('div');
      meta.className =
        'grid grid-cols-2 gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs';

      var codeCell = document.createElement('div');
      var codeLabel = document.createElement('div');
      codeLabel.className = 'text-[11px] text-slate-500 dark:text-slate-400';
      codeLabel.textContent = 'Barcode (' + formatLabel + ')';
      var codeVal = document.createElement('div');
      codeVal.className = 'font-mono font-bold text-slate-900 dark:text-slate-100';
      codeVal.textContent = prod.barcode;
      codeCell.appendChild(codeLabel);
      codeCell.appendChild(codeVal);

      var servingCell = document.createElement('div');
      var servingLabel = document.createElement('div');
      servingLabel.className = 'text-[11px] text-slate-500 dark:text-slate-400';
      servingLabel.textContent = 'Serving & ingredients';
      var servingVal = document.createElement('div');
      servingVal.className = 'font-semibold text-slate-900 dark:text-slate-100';
      servingVal.textContent =
        prod.servingSize + ' ' + prod.servingUnit + ' (' + prod.ingredientCount + ' listed)';
      servingCell.appendChild(servingLabel);
      servingCell.appendChild(servingVal);

      meta.appendChild(codeCell);
      meta.appendChild(servingCell);
      els.resultContent.appendChild(meta);

      var actions = document.createElement('div');
      actions.className = 'flex flex-col gap-2 pt-1';

      var primaryLink = document.createElement('a');
      primaryLink.href = data.detailUrl || data.lookupUrl;
      primaryLink.className = 'tl-btn w-full tl-btn-primary';
      primaryLink.textContent = 'Open food catalog dossier';

      var secondaryLink = document.createElement('a');
      secondaryLink.href = data.catalogSearchUrl || '/catalog';
      secondaryLink.className = 'tl-btn w-full tl-btn-secondary';
      secondaryLink.textContent = 'View in food catalog search';

      actions.appendChild(primaryLink);
      actions.appendChild(secondaryLink);
      els.resultContent.appendChild(actions);

      if (els.autoRedirect && els.autoRedirect.checked) {
        var autoNotice = document.createElement('p');
        autoNotice.className =
          'text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 text-center';
        autoNotice.textContent = 'Opening food catalog dossier...';
        els.resultContent.appendChild(autoNotice);
      }

      els.resultContent.appendChild(buildResultFooterControls());
    } else {
      var missHeader = document.createElement('div');
      missHeader.className = 'flex items-start justify-between gap-3';

      var missHeadingWrap = document.createElement('div');
      missHeadingWrap.className = 'space-y-1';

      var missPill = document.createElement('div');
      missPill.className =
        'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-[11px] font-bold text-amber-800 dark:text-amber-300';
      var missDot = document.createElement('span');
      missDot.className = 'w-1.5 h-1.5 rounded-full bg-amber-600 dark:bg-amber-400';
      var missPillText = document.createElement('span');
      missPillText.textContent = 'No product matched';
      missPill.appendChild(missDot);
      missPill.appendChild(missPillText);

      var missTitle = document.createElement('h3');
      missTitle.className = 'text-lg font-black text-slate-950 dark:text-white leading-tight';
      missTitle.textContent = 'No matching food in catalog';

      missHeadingWrap.appendChild(missPill);
      missHeadingWrap.appendChild(missTitle);
      missHeader.appendChild(missHeadingWrap);
      els.resultContent.appendChild(missHeader);

      var missBody = document.createElement('p');
      missBody.className = 'text-xs text-slate-600 dark:text-slate-300 leading-relaxed';
      missBody.textContent =
        'No food product matched barcode ' +
        (scannedCode || '--') +
        ' in the TrueLabel catalog. Review the captured code below or search by brand and product name.';
      els.resultContent.appendChild(missBody);

      var verifyBox = document.createElement('div');
      verifyBox.className =
        'grid grid-cols-2 gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs';

      var scannedCell = document.createElement('div');
      var scannedLbl = document.createElement('div');
      scannedLbl.className = 'text-[11px] text-slate-500 dark:text-slate-400';
      scannedLbl.textContent = 'Scanned barcode';
      var scannedVal = document.createElement('div');
      scannedVal.className = 'font-mono font-bold text-slate-900 dark:text-slate-100 break-all';
      scannedVal.textContent = scannedCode || '--';
      scannedCell.appendChild(scannedLbl);
      scannedCell.appendChild(scannedVal);

      var checkCell = document.createElement('div');
      var checkLbl = document.createElement('div');
      checkLbl.className = 'text-[11px] text-slate-500 dark:text-slate-400';
      checkLbl.textContent = 'Verification (' + formatLabel + ')';
      var checkVal = document.createElement('div');
      checkVal.className =
        'font-semibold ' +
        (gs1Valid
          ? 'text-emerald-700 dark:text-emerald-400'
          : 'text-amber-700 dark:text-amber-300');
      checkVal.textContent = gs1Valid
        ? 'Valid check digit (not yet indexed)'
        : 'Check digit unverified (verify digits)';
      checkCell.appendChild(checkLbl);
      checkCell.appendChild(checkVal);

      verifyBox.appendChild(scannedCell);
      verifyBox.appendChild(checkCell);
      els.resultContent.appendChild(verifyBox);

      var missActions = document.createElement('div');
      missActions.className = 'flex flex-col gap-2 pt-1';

      var editDigitsBtn = document.createElement('button');
      editDigitsBtn.type = 'button';
      editDigitsBtn.className = 'tl-btn w-full tl-btn-dark';
      editDigitsBtn.textContent = 'Edit barcode digits in lookup';
      editDigitsBtn.addEventListener('click', function () {
        if (els.barcodeInput) {
          els.barcodeInput.focus();
          els.barcodeInput.select();
        }
      });

      var notFoundLink = document.createElement('a');
      notFoundLink.href = (data && data.lookupUrl) || '/catalog';
      notFoundLink.className = 'tl-btn w-full tl-btn-secondary';
      notFoundLink.textContent = 'Open barcode lookup page';

      var browseLink = document.createElement('a');
      browseLink.href = '/catalog';
      browseLink.className = 'tl-btn w-full tl-btn-secondary';
      browseLink.textContent = 'Search catalog by name';

      missActions.appendChild(editDigitsBtn);
      missActions.appendChild(notFoundLink);
      missActions.appendChild(browseLink);
      els.resultContent.appendChild(missActions);

      els.resultContent.appendChild(buildResultFooterControls());
    }

    els.resultContent.classList.remove('hidden');
  }

  // --- Session Active Scan Persistence & History ---

  function saveActiveScan(data, engineLabel) {
    if (!data || !data.barcode) return;
    try {
      window.sessionStorage.setItem(
        ACTIVE_SCAN_KEY,
        JSON.stringify({
          barcode: data.barcode,
          engineLabel: engineLabel || '',
          data: data,
          savedAt: Date.now(),
        }),
      );
    } catch (e) {}
  }

  function loadActiveScan() {
    try {
      var raw = window.sessionStorage.getItem(ACTIVE_SCAN_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && parsed.barcode && parsed.data ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function loadRecentScans() {
    try {
      var raw = window.sessionStorage.getItem(RECENT_SCANS_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function renderRecentScans() {
    if (!els.recentWrap || !els.recentList) return;
    var list = loadRecentScans();
    els.recentList.innerHTML = '';
    if (list.length === 0) {
      els.recentWrap.classList.add('hidden');
      return;
    }
    els.recentWrap.classList.remove('hidden');
    list.forEach(function (item) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className =
        'w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 hover:border-emerald-600 dark:hover:border-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer';
      row.addEventListener('click', function () {
        els.barcodeInput.value = item.barcode;
        lookupBarcode(item.barcode, { force: true, source: 'manual', engineLabel: 'Recent scan' });
      });

      var left = document.createElement('div');
      left.className = 'min-w-0';
      var title = document.createElement('div');
      title.className = 'font-bold text-slate-900 dark:text-slate-100 truncate';
      title.textContent = item.label;
      var code = document.createElement('div');
      code.className = 'font-mono text-[11px] text-slate-500 dark:text-slate-400';
      code.textContent = item.barcode;
      left.appendChild(title);
      left.appendChild(code);

      var badge = document.createElement('span');
      badge.className =
        'shrink-0 px-2 py-0.5 rounded font-mono text-[11px] font-bold ' +
        (item.found
          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
          : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300');
      badge.textContent = item.found ? 'Matched' : 'No match';

      row.appendChild(left);
      row.appendChild(badge);
      els.recentList.appendChild(row);
    });
  }

  function saveRecentScan(data) {
    if (!data || !data.barcode) return;
    var list = loadRecentScans().filter(function (entry) {
      return entry && entry.barcode !== data.barcode;
    });
    list.unshift({
      barcode: data.barcode,
      found: Boolean(data.found),
      label:
        data.found && data.product
          ? data.product.brand + ' ' + data.product.name
          : 'No product matched',
      href: data.detailUrl || data.lookupUrl || '/catalog/barcode/' + encodeURIComponent(data.barcode),
    });
    if (list.length > 6) list = list.slice(0, 6);
    try {
      window.sessionStorage.setItem(RECENT_SCANS_KEY, JSON.stringify(list));
    } catch (e) {}
    renderRecentScans();
  }

  // --- Event Wiring ---

  if (els.startBtn) {
    els.startBtn.addEventListener('click', function () {
      startCamera(els.cameraSelect ? els.cameraSelect.value : '');
    });
  }

  if (els.rescanBtn) {
    els.rescanBtn.addEventListener('click', function () {
      clearActiveScan({ restartCamera: state.lastSource === 'camera' });
    });
  }

  if (els.stopBtn) {
    els.stopBtn.addEventListener('click', function () {
      stopCamera();
    });
  }

  if (els.captureBtn) {
    els.captureBtn.addEventListener('click', captureSingleOcrFrame);
  }

  if (els.engineMode) {
    els.engineMode.addEventListener('change', function () {
      if (state.consensus) state.consensus.reset();
      if (state.isScanning && !state.scanLocked) {
        setReticleState('scanning', activeScanHudLabel());
        if (getEngineMode() === 'ocr') {
          ensureOcrWorker().catch(function () {});
          if (!state.ocrTimer) scheduleOcrLoop(200);
        } else if (shouldUseOcr() && !state.ocrTimer) {
          scheduleOcrLoop();
        }
        if (shouldUseBarcodeBars() && !state.barcodeTimer) {
          scheduleBarcodeLoop(80);
        }
      }
    });
  }

  if (els.cameraSelect) {
    els.cameraSelect.addEventListener('change', function () {
      if (state.isScanning) {
        startCamera(els.cameraSelect.value);
      }
    });
  }

  if (els.torchBtn) {
    els.torchBtn.addEventListener('click', function () {
      if (!state.stream) return;
      var track = state.stream.getVideoTracks()[0];
      if (!track || typeof track.applyConstraints !== 'function') return;
      state.torchOn = !state.torchOn;
      updateTorchButtonUi();
      track
        .applyConstraints({ advanced: [{ torch: state.torchOn }] })
        .catch(function () {
          state.torchOn = false;
          updateTorchButtonUi();
        });
    });
  }

  if (els.fileInput) {
    els.fileInput.addEventListener('change', function (event) {
      var files = event.target && event.target.files;
      if (files && files[0]) {
        handleUploadedImage(files[0]);
      }
    });
  }

  if (els.chamber) {
    els.chamber.addEventListener('dragover', function (event) {
      event.preventDefault();
      els.chamber.classList.add('ring-2', 'ring-emerald-500');
    });
    els.chamber.addEventListener('dragleave', function () {
      els.chamber.classList.remove('ring-2', 'ring-emerald-500');
    });
    els.chamber.addEventListener('drop', function (event) {
      event.preventDefault();
      els.chamber.classList.remove('ring-2', 'ring-emerald-500');
      var files = event.dataTransfer && event.dataTransfer.files;
      if (files && files[0] && files[0].type && files[0].type.indexOf('image/') === 0) {
        handleUploadedImage(files[0]);
      }
    });
  }

  document.addEventListener('paste', function (event) {
    var clipboardData = event.clipboardData;
    if (!clipboardData || !clipboardData.items) return;
    for (var i = 0; i < clipboardData.items.length; i++) {
      var item = clipboardData.items[i];
      if (item && item.type && item.type.indexOf('image/') === 0) {
        var file = item.getAsFile();
        if (file) {
          event.preventDefault();
          handleUploadedImage(file);
          return;
        }
      }
    }
  });

  if (els.manualForm) {
    els.manualForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var code = normalizeBarcode(els.barcodeInput.value);
      if (!code) {
        showCameraAlert('Enter or scan a barcode number first.');
        return;
      }
      showCameraAlert('');
      els.barcodeInput.value = code;
      lookupBarcode(code, { force: true, source: 'manual', engineLabel: 'Manual lookup' });
    });
  }

  document.querySelectorAll('[data-sample-barcode]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var code = btn.getAttribute('data-sample-barcode');
      if (!code) return;
      showCameraAlert('');
      els.barcodeInput.value = code;
      lookupBarcode(code, { force: true, source: 'manual', engineLabel: 'Sample barcode' });
    });
  });

  if (els.clearRecentBtn) {
    els.clearRecentBtn.addEventListener('click', function () {
      try {
        window.sessionStorage.removeItem(RECENT_SCANS_KEY);
      } catch (e) {}
      renderRecentScans();
    });
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (state.isScanning && !state.scanLocked) {
        state.pausedByVisibility = true;
        if (state.ocrTimer) {
          window.clearTimeout(state.ocrTimer);
          state.ocrTimer = null;
        }
        if (state.barcodeTimer) {
          window.clearTimeout(state.barcodeTimer);
          state.barcodeTimer = null;
        }
      }
    } else if (state.pausedByVisibility && state.isScanning && !state.scanLocked) {
      state.pausedByVisibility = false;
      scheduleBarcodeLoop(80);
      if (shouldUseOcr()) {
        scheduleOcrLoop();
      }
    }
  });

  window.addEventListener('beforeunload', function () {
    revokeActiveObjectUrl();
    if (state.stream) {
      state.stream.getTracks().forEach(function (track) {
        try {
          track.stop();
        } catch (e) {}
      });
    }
    if (state.ocrWorker && typeof state.ocrWorker.terminate === 'function') {
      try {
        state.ocrWorker.terminate();
      } catch (e) {}
    }
  });

  // Initial hydration: URL ?barcode=... first, otherwise restore last held session scan
  renderRecentScans();
  if (els.barcodeInput.value && normalizeBarcode(els.barcodeInput.value)) {
    lookupBarcode(els.barcodeInput.value, {
      force: true,
      source: 'manual',
      engineLabel: 'URL lookup',
      record: false,
    });
  } else {
    var savedScan = loadActiveScan();
    if (savedScan) {
      state.scanLocked = true;
      state.lastLookupCode = savedScan.barcode;
      els.barcodeInput.value = savedScan.barcode;
      updateTelemetry(
        savedScan.engineLabel || 'Saved scan',
        null,
        savedScan.barcode,
        savedScan.barcode,
        [],
      );
      setStatus('Scan held: ' + savedScan.barcode, 'locked');
      renderLookupResult(savedScan.data, savedScan.engineLabel || 'Saved scan');
    }
  }
})();
