/**
 * TrueLabel Public Camera OCR Barcode Scanner
 * Uses Tesseract.js OCR (plus native BarcodeDetector when available) to extract
 * EAN-13 / UPC-A / EAN-8 / GTIN-14 barcode digits from camera frames or uploaded
 * photos, validates GS1 check digits, and navigates to the food catalog record.
 */
(function () {
  'use strict';

  var TESSERACT_CDN =
    'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
  var RECENT_SCANS_KEY = 'truelabel_recent_scans_v1';
  var OCR_LOOP_INTERVAL_MS = 950;
  var BARCODE_LOOP_INTERVAL_MS = 220;
  var COOLDOWN_MS = 3000;

  var els = {
    statusDot: document.getElementById('scanner-status-dot'),
    statusText: document.getElementById('scanner-status-text'),
    engineMode: document.getElementById('scanner-engine-mode'),
    cameraSelect: document.getElementById('scanner-camera-select'),
    video: document.getElementById('scanner-video'),
    uploadPreview: document.getElementById('scanner-upload-preview'),
    standby: document.getElementById('scanner-standby'),
    reticle: document.getElementById('scanner-reticle'),
    reticleBox: document.getElementById('scanner-reticle-box'),
    reticleHint: document.getElementById('scanner-reticle-hint'),
    liveHudDot: document.getElementById('scanner-live-hud-dot'),
    liveHudText: document.getElementById('scanner-live-hud-text'),
    startBtn: document.getElementById('scanner-start-btn'),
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
    resultEmpty: document.getElementById('scanner-result-empty'),
    resultLoading: document.getElementById('scanner-result-loading'),
    resultContent: document.getElementById('scanner-result-content'),
    recentWrap: document.getElementById('scanner-recent-wrap'),
    recentList: document.getElementById('scanner-recent-list'),
    clearRecentBtn: document.getElementById('scanner-clear-recent'),
  };

  if (!els.video || !els.barcodeInput) return;

  var state = {
    stream: null,
    isScanning: false,
    torchOn: false,
    ocrWorker: null,
    ocrLoadingPromise: null,
    ocrBusy: false,
    barcodeDetector: null,
    ocrTimer: null,
    barcodeTimer: null,
    lastLookupCode: '',
    lastLookupAt: 0,
    redirectTimer: null,
  };

  // --- Pure Barcode Extraction & GS1 Validation (mirrors BarcodeOcrParser) ---

  function normalizeBarcode(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw.trim().replace(/[\s\-_().\u200B-\u200D\uFEFF]+/g, '');
  }

  function isValidGs1CheckDigit(digits) {
    if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(digits)) {
      return false;
    }
    var checkDigit = Number(digits.charAt(digits.length - 1));
    var sum = 0;
    for (var i = digits.length - 2, pos = 0; i >= 0; i--, pos++) {
      var weight = pos % 2 === 0 ? 3 : 1;
      sum += Number(digits.charAt(i)) * weight;
    }
    var computed = (10 - (sum % 10)) % 10;
    return computed === checkDigit;
  }

  function detectFormat(digits) {
    if (digits.length === 13) return 'EAN-13';
    if (digits.length === 12) return 'UPC-A';
    if (digits.length === 8) return 'EAN-8';
    if (digits.length === 14) return 'GTIN-14';
    return 'NUMERIC';
  }

  function extractBarcodeCandidates(ocrText) {
    if (!ocrText || typeof ocrText !== 'string') return [];
    var seen = new Set();
    var lines = ocrText.split(/\r?\n/);

    lines.forEach(function (line) {
      var grouped = line.match(/\d(?:[\d \t-]{5,22}\d)/g) || [];
      grouped.forEach(function (m) {
        var digitsOnly = m.replace(/\D/g, '');
        if (digitsOnly.length >= 8 && digitsOnly.length <= 14) {
          seen.add(digitsOnly);
        } else if (digitsOnly.length > 14) {
          [13, 12, 8].forEach(function (winLen) {
            for (var i = 0; i <= digitsOnly.length - winLen; i++) {
              var slice = digitsOnly.slice(i, i + winLen);
              if (isValidGs1CheckDigit(slice)) {
                seen.add(slice);
              }
            }
          });
        }
      });

      var contiguous = line.match(/\d{8,14}/g) || [];
      contiguous.forEach(function (d) {
        seen.add(d);
      });
    });

    var candidates = [];
    seen.forEach(function (digits) {
      var gs1Valid = isValidGs1CheckDigit(digits);
      var format = detectFormat(digits);
      var score = gs1Valid ? 100 : 20;
      if (digits.length === 13) score += 30;
      else if (digits.length === 12) score += 25;
      else if (digits.length === 8) score += 15;
      else if (digits.length === 14) score += 10;
      candidates.push({
        barcode: digits,
        format: format,
        gs1Valid: gs1Valid,
        score: score,
      });
    });

    return candidates.sort(function (a, b) {
      return b.score - a.score;
    });
  }

  // --- UI Helpers ---

  function setStatus(label, tone) {
    if (els.statusText) els.statusText.textContent = label;
    if (els.statusDot) {
      var colorClass = 'bg-slate-400';
      if (tone === 'active') colorClass = 'bg-emerald-500 animate-pulse';
      else if (tone === 'busy') colorClass = 'bg-amber-500 animate-pulse';
      else if (tone === 'error') colorClass = 'bg-rose-500';
      els.statusDot.className = 'w-2.5 h-2.5 rounded-full ' + colorClass;
    }
  }

  function setReticleState(mode, hudLabel) {
    if (!els.reticleBox) return;
    els.reticleBox.classList.remove('is-scanning', 'is-locked', 'is-ocr-pulse');

    if (mode === 'scanning') {
      els.reticleBox.classList.add('is-scanning');
      if (els.liveHudDot) els.liveHudDot.className = 'w-2 h-2 rounded-full bg-emerald-400 animate-ping';
      if (els.liveHudText) els.liveHudText.textContent = hudLabel || 'OCR scanning';
      if (els.reticleHint) els.reticleHint.textContent = 'Align barcode bars and digits inside the frame';
    } else if (mode === 'locked') {
      els.reticleBox.classList.add('is-locked');
      if (els.liveHudDot) els.liveHudDot.className = 'w-2 h-2 rounded-full bg-emerald-400';
      if (els.liveHudText) els.liveHudText.textContent = hudLabel || 'Barcode locked';
      if (els.reticleHint) els.reticleHint.textContent = hudLabel || 'Barcode captured';
      window.setTimeout(function () {
        if (state.isScanning && els.reticleBox) {
          setReticleState('scanning', 'OCR scanning');
        }
      }, 1400);
    } else {
      if (els.liveHudDot) els.liveHudDot.className = 'w-2 h-2 rounded-full bg-slate-400';
      if (els.liveHudText) els.liveHudText.textContent = hudLabel || 'Standby';
    }
  }

  function pulseOcrReticle() {
    if (!els.reticleBox) return;
    els.reticleBox.classList.remove('is-ocr-pulse');
    // Force reflow so rapid consecutive OCR frames retrigger the pulse cleanly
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

  function updateTelemetry(engineLabel, confidence, rawText, parsedBarcode, candidates) {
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
            'min-h-[36px] px-2.5 py-1 rounded-md border text-xs font-mono font-bold transition-colors ' +
            (cand.gs1Valid
              ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200');
          btn.textContent =
            cand.barcode +
            ' · ' +
            cand.format +
            (cand.gs1Valid ? ' ✓' : '');
          btn.addEventListener('click', function () {
            els.barcodeInput.value = cand.barcode;
            lookupBarcode(cand.barcode, { force: true });
          });
          els.candidatesList.appendChild(btn);
        });
      } else {
        els.candidatesWrap.classList.add('hidden');
      }
    }
  }

  // --- Tesseract.js Lazy Loader & Image Preprocessing ---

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
        reject(new Error('Could not load Tesseract OCR library. Check your internet connection or enter digits manually.'));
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

    setStatus('Loading OCR engine...', 'busy');
    if (els.ocrEngineBadge) els.ocrEngineBadge.textContent = 'Loading Tesseract OCR...';

    state.ocrLoadingPromise = loadScriptOnce(TESSERACT_CDN)
      .then(function (Tesseract) {
        if (!Tesseract || typeof Tesseract.createWorker !== 'function') {
          throw new Error('OCR engine failed to initialize.');
        }
        return Tesseract.createWorker('eng', 1, {
          logger: function (m) {
            if (m && m.status && els.ocrEngineBadge && state.ocrLoadingPromise) {
              var pct = typeof m.progress === 'number' ? ' ' + Math.round(m.progress * 100) + '%' : '';
              els.ocrEngineBadge.textContent = m.status + pct;
            }
          },
        });
      })
      .then(function (worker) {
        return worker
          .setParameters({
            tessedit_char_whitelist: '0123456789',
            tessedit_pageseg_mode: '7',
          })
          .then(function () {
            state.ocrWorker = worker;
            state.ocrLoadingPromise = null;
            return worker;
          });
      })
      .catch(function (err) {
        state.ocrLoadingPromise = null;
        throw err;
      });

    return state.ocrLoadingPromise;
  }

  /**
   * Preprocess a canvas region into crisp high-contrast grayscale for barcode digit OCR.
   */
  function applyBarcodeContrastPreprocess(ctx, width, height) {
    var imgData = ctx.getImageData(0, 0, width, height);
    var data = imgData.data;
    var contrast = 1.55;
    var intercept = 128 * (1 - contrast);

    for (var i = 0; i < data.length; i += 4) {
      // BT.709 luminance
      var lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      var adjusted = lum * contrast + intercept;
      if (adjusted < 0) adjusted = 0;
      else if (adjusted > 255) adjusted = 255;
      data[i] = adjusted;
      data[i + 1] = adjusted;
      data[i + 2] = adjusted;
    }
    ctx.putImageData(imgData, 0, 0);
  }

  function captureVideoRoiCanvas() {
    var video = els.video;
    if (!video || !video.videoWidth || !video.videoHeight) return null;

    var vw = video.videoWidth;
    var vh = video.videoHeight;

    // Match the centered visual reticle proportions (~82% width, ~36% height)
    var sx = Math.floor(vw * 0.09);
    var sy = Math.floor(vh * 0.32);
    var sw = Math.floor(vw * 0.82);
    var sh = Math.floor(vh * 0.36);

    // Upscale narrow frames for sharper digit OCR
    var scale = sw < 640 ? 2 : 1.5;
    var dw = Math.round(sw * scale);
    var dh = Math.round(sh * scale);

    var canvas = els.roiCanvas;
    canvas.width = dw;
    canvas.height = dh;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, dw, dh);
    applyBarcodeContrastPreprocess(ctx, dw, dh);
    return canvas;
  }

  function runOcrOnCanvas(canvas, psmMode) {
    return ensureOcrWorker().then(function (worker) {
      return worker
        .setParameters({
          tessedit_char_whitelist: '0123456789',
          tessedit_pageseg_mode: psmMode || '7',
        })
        .then(function () {
          return worker.recognize(canvas);
        });
    });
  }

  // --- Native BarcodeDetector (optional fast path alongside OCR) ---

  function initBarcodeDetector() {
    if (state.barcodeDetector) return state.barcodeDetector;
    if ('BarcodeDetector' in window) {
      try {
        state.barcodeDetector = new window.BarcodeDetector({
          formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'],
        });
      } catch (e) {
        state.barcodeDetector = null;
      }
    }
    return state.barcodeDetector;
  }

  function runNativeBarcodeDetect(source) {
    if (els.engineMode && els.engineMode.value === 'ocr') {
      return Promise.resolve(null);
    }
    var detector = initBarcodeDetector();
    if (!detector) return Promise.resolve(null);

    return detector
      .detect(source)
      .then(function (codes) {
        if (!codes || codes.length === 0) return null;
        for (var i = 0; i < codes.length; i++) {
          var norm = normalizeBarcode(codes[i].rawValue || '');
          if (norm.length >= 6) {
            return norm;
          }
        }
        return null;
      })
      .catch(function () {
        return null;
      });
  }

  // --- Camera Lifecycle ---

  function populateCameraList() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      return Promise.resolve();
    }
    return navigator.mediaDevices.enumerateDevices().then(function (devices) {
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
      if (currentVal) els.cameraSelect.value = currentVal;
      els.cameraSelect.classList.remove('hidden');
    });
  }

  function stopCamera() {
    state.isScanning = false;
    state.torchOn = false;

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
    if (els.reticle) els.reticle.classList.add('hidden');
    setReticleState('idle');
    if (els.standby && els.uploadPreview.classList.contains('hidden')) {
      els.standby.classList.remove('hidden');
    }

    if (els.startBtn) els.startBtn.classList.remove('hidden');
    if (els.captureBtn) {
      els.captureBtn.classList.add('hidden');
      els.captureBtn.disabled = true;
    }
    if (els.stopBtn) els.stopBtn.classList.add('hidden');
    if (els.torchBtn) els.torchBtn.classList.add('hidden');

    setStatus('Camera standby', 'idle');
  }

  function scheduleBarcodeLoop() {
    if (!state.isScanning) return;
    state.barcodeTimer = window.setTimeout(function () {
      if (!state.isScanning || els.video.readyState < 2) {
        scheduleBarcodeLoop();
        return;
      }
      runNativeBarcodeDetect(els.video).then(function (detected) {
        if (detected && state.isScanning) {
          handleDetectedBarcode(detected, 'Camera Barcode + OCR', 99, detected, [
            {
              barcode: detected,
              format: detectFormat(detected),
              gs1Valid: isValidGs1CheckDigit(detected),
              score: 130,
            },
          ]);
        }
        scheduleBarcodeLoop();
      });
    }, BARCODE_LOOP_INTERVAL_MS);
  }

  function scheduleOcrLoop() {
    if (!state.isScanning) return;
    state.ocrTimer = window.setTimeout(function () {
      if (!state.isScanning || state.ocrBusy || els.video.readyState < 2) {
        scheduleOcrLoop();
        return;
      }

      var roi = captureVideoRoiCanvas();
      if (!roi) {
        scheduleOcrLoop();
        return;
      }

      state.ocrBusy = true;
      pulseOcrReticle();
      runOcrOnCanvas(roi, '7')
        .then(function (result) {
          if (!state.isScanning) return;
          var text = result && result.data ? result.data.text : '';
          var conf = result && result.data ? result.data.confidence : null;
          var candidates = extractBarcodeCandidates(text);
          var best = candidates.length > 0 ? candidates[0] : null;

          updateTelemetry(
            'Tesseract OCR (Live)',
            conf,
            text,
            best ? best.barcode : '',
            candidates,
          );

          if (best && (best.gs1Valid || (typeof conf === 'number' && conf >= 58))) {
            handleDetectedBarcode(
              best.barcode,
              'Tesseract OCR (Live)',
              conf,
              text,
              candidates,
            );
          }
        })
        .catch(function (err) {
          showCameraAlert(err && err.message ? err.message : 'OCR processing paused.');
        })
        .finally(function () {
          state.ocrBusy = false;
          scheduleOcrLoop();
        });
    }, OCR_LOOP_INTERVAL_MS);
  }

  function startCamera(deviceId) {
    showCameraAlert('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showCameraAlert(
        'Live camera access is unavailable in this browser context (HTTPS or localhost is required). Use "Upload barcode photo" or type the barcode below.',
      );
      setStatus('Camera unavailable', 'error');
      return;
    }

    stopCamera();
    if (els.uploadPreview) els.uploadPreview.classList.add('hidden');
    if (els.standby) els.standby.classList.add('hidden');
    setStatus('Requesting camera permission...', 'busy');

    var constraints = {
      audio: false,
      video: deviceId
        ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    };

    navigator.mediaDevices
      .getUserMedia(constraints)
      .then(function (stream) {
        state.stream = stream;
        state.isScanning = true;
        els.video.srcObject = stream;
        els.video.classList.remove('hidden');
        if (els.reticle) els.reticle.classList.remove('hidden');
        setReticleState('scanning', 'OCR scanning');

        if (els.startBtn) els.startBtn.classList.add('hidden');
        if (els.captureBtn) {
          els.captureBtn.classList.remove('hidden');
          els.captureBtn.disabled = false;
        }
        if (els.stopBtn) els.stopBtn.classList.remove('hidden');

        // Check torch capability on mobile cameras
        var track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === 'function') {
          var caps = track.getCapabilities();
          if (caps && caps.torch && els.torchBtn) {
            els.torchBtn.classList.remove('hidden');
          }
        }

        populateCameraList();
        return els.video.play();
      })
      .then(function () {
        setStatus('Scanning camera with OCR...', 'active');
        // Pre-warm Tesseract OCR worker immediately
        ensureOcrWorker()
          .then(function () {
            if (state.isScanning) {
              setStatus('Scanning camera with OCR...', 'active');
            }
          })
          .catch(function (err) {
            showCameraAlert(
              err && err.message
                ? err.message
                : 'Could not start OCR engine. Enter barcode digits manually.',
            );
          });

        scheduleBarcodeLoop();
        scheduleOcrLoop();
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

  function captureSingleOcrFrame() {
    if (!state.isScanning || els.video.readyState < 2) return;
    var roi = captureVideoRoiCanvas();
    if (!roi) return;

    setStatus('Running precision OCR...', 'busy');
    pulseOcrReticle();
    els.captureBtn.disabled = true;

    Promise.all([
      runNativeBarcodeDetect(els.video),
      runOcrOnCanvas(roi, '6'),
    ])
      .then(function (results) {
        var nativeCode = results[0];
        var ocrRes = results[1];
        var text = ocrRes && ocrRes.data ? ocrRes.data.text : '';
        var conf = ocrRes && ocrRes.data ? ocrRes.data.confidence : null;
        var candidates = extractBarcodeCandidates(text);

        if (nativeCode && !candidates.some(function (c) { return c.barcode === nativeCode; })) {
          candidates.unshift({
            barcode: nativeCode,
            format: detectFormat(nativeCode),
            gs1Valid: isValidGs1CheckDigit(nativeCode),
            score: 130,
          });
        }

        var chosen = candidates.length > 0 ? candidates[0].barcode : nativeCode || '';
        updateTelemetry('Tesseract OCR (Snap)', conf, text, chosen, candidates);

        if (chosen) {
          els.barcodeInput.value = chosen;
          lookupBarcode(chosen, { force: true });
        } else {
          showCameraAlert('No 8–14 digit barcode was detected in that frame. Move closer or adjust lighting and try again.');
        }
      })
      .catch(function (err) {
        showCameraAlert(err && err.message ? err.message : 'OCR capture failed.');
      })
      .finally(function () {
        if (state.isScanning) {
          setStatus('Scanning camera with OCR...', 'active');
          els.captureBtn.disabled = false;
        }
      });
  }

  // --- Uploaded Photo OCR ---

  function handleUploadedImage(file) {
    if (!file) return;
    stopCamera();
    showCameraAlert('');
    setStatus('Reading uploaded photo with OCR...', 'busy');

    var objectUrl = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      if (els.standby) els.standby.classList.add('hidden');
      if (els.uploadPreview) {
        els.uploadPreview.src = objectUrl;
        els.uploadPreview.classList.remove('hidden');
      }
      if (els.reticle) els.reticle.classList.remove('hidden');
      setReticleState('scanning', 'Reading photo OCR...');

      // Draw full image (capped for speed) onto canvas and preprocess
      var maxDim = 1400;
      var scale = Math.min(1.5, maxDim / Math.max(img.width, img.height));
      var w = Math.max(320, Math.round(img.width * scale));
      var h = Math.max(200, Math.round(img.height * scale));
      var canvas = els.fullCanvas;
      canvas.width = w;
      canvas.height = h;
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);
      applyBarcodeContrastPreprocess(ctx, w, h);

      Promise.all([
        runNativeBarcodeDetect(img),
        runOcrOnCanvas(canvas, '6'),
      ])
        .then(function (results) {
          var nativeCode = results[0];
          var ocrRes = results[1];
          var text = ocrRes && ocrRes.data ? ocrRes.data.text : '';
          var conf = ocrRes && ocrRes.data ? ocrRes.data.confidence : null;
          var candidates = extractBarcodeCandidates(text);

          if (nativeCode && !candidates.some(function (c) { return c.barcode === nativeCode; })) {
            candidates.unshift({
              barcode: nativeCode,
              format: detectFormat(nativeCode),
              gs1Valid: isValidGs1CheckDigit(nativeCode),
              score: 130,
            });
          }

          var chosen = candidates.length > 0 ? candidates[0].barcode : nativeCode || '';
          updateTelemetry('Tesseract OCR (Photo)', conf, text, chosen, candidates);

          if (chosen) {
            setStatus('Barcode extracted from photo', 'active');
            setReticleState('locked', 'Locked: ' + chosen);
            els.barcodeInput.value = chosen;
            lookupBarcode(chosen, { force: true });
          } else {
            setStatus('No barcode digits found in photo', 'error');
            if (els.reticle) els.reticle.classList.add('hidden');
            setReticleState('idle');
            showCameraAlert(
              'OCR could not isolate an 8–14 digit barcode in this photo. Try cropping closer to the barcode numbers or type them manually.',
            );
          }
        })
        .catch(function (err) {
          setStatus('OCR photo error', 'error');
          showCameraAlert(err && err.message ? err.message : 'Failed to process photo with OCR.');
        })
        .finally(function () {
          URL.revokeObjectURL(objectUrl);
        });
    };
    img.onerror = function () {
      URL.revokeObjectURL(objectUrl);
      setStatus('Invalid image file', 'error');
      showCameraAlert('Could not read the selected image file.');
    };
    img.src = objectUrl;
  }

  // --- Detection Handling & Catalog API Lookup ---

  function handleDetectedBarcode(barcode, engineLabel, confidence, rawText, candidates) {
    var now = Date.now();
    if (
      barcode === state.lastLookupCode &&
      now - state.lastLookupAt < COOLDOWN_MS
    ) {
      return;
    }

    updateTelemetry(engineLabel, confidence, rawText, barcode, candidates);
    setReticleState('locked', 'Locked: ' + barcode);
    els.barcodeInput.value = barcode;
    lookupBarcode(barcode, { force: false });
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

    state.lastLookupCode = clean;
    state.lastLookupAt = now;
    if (state.redirectTimer) {
      window.clearTimeout(state.redirectTimer);
      state.redirectTimer = null;
    }

    if (els.resultEmpty) els.resultEmpty.classList.add('hidden');
    if (els.resultContent) els.resultContent.classList.add('hidden');
    if (els.resultLoading) els.resultLoading.classList.remove('hidden');

    fetch('/catalog/api/barcode/' + encodeURIComponent(clean), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    })
      .then(function (res) {
        if (!res.ok) throw new Error('Catalog lookup failed');
        return res.json();
      })
      .then(function (data) {
        renderLookupResult(data);
        saveRecentScan(data);

        if (data.found && els.autoRedirect && els.autoRedirect.checked && data.lookupUrl) {
          state.redirectTimer = window.setTimeout(function () {
            window.location.href = data.lookupUrl;
          }, 900);
        }
      })
      .catch(function () {
        if (els.resultLoading) els.resultLoading.classList.add('hidden');
        if (els.resultContent) {
          els.resultContent.innerHTML = '';
          var errBox = document.createElement('div');
          errBox.className = 'p-4 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200';
          errBox.textContent = 'Could not reach the catalog lookup API. Use "Check code" to open the barcode page directly.';
          els.resultContent.appendChild(errBox);
          els.resultContent.classList.remove('hidden');
        }
      });
  }

  function renderLookupResult(data) {
    if (els.resultLoading) els.resultLoading.classList.add('hidden');
    if (!els.resultContent) return;
    els.resultContent.innerHTML = '';

    if (data && data.found && data.product) {
      var prod = data.product;
      var score = Math.round(Number(prod.qualityScore || 0));
      var scoreTierClass =
        score >= 80
          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
          : score >= 60
            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
            : 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800';

      // Top status + score row
      var topRow = document.createElement('div');
      topRow.className = 'flex items-start justify-between gap-3';

      var titleWrap = document.createElement('div');
      titleWrap.className = 'min-w-0';

      var badge = document.createElement('div');
      badge.className = 'inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 mb-1';
      badge.textContent = 'Catalog match found';

      var h3 = document.createElement('h3');
      h3.className = 'text-lg font-black text-slate-950 dark:text-white leading-tight';
      h3.textContent = prod.name;

      var brandLine = document.createElement('p');
      brandLine.className = 'text-xs text-slate-600 dark:text-slate-300 mt-0.5';
      brandLine.textContent = prod.brand + ' (' + prod.category + ')';

      titleWrap.appendChild(badge);
      titleWrap.appendChild(h3);
      titleWrap.appendChild(brandLine);

      var scoreSeal = document.createElement('div');
      scoreSeal.className = 'shrink-0 px-3 py-2 rounded-lg border text-center ' + scoreTierClass;
      var scoreNum = document.createElement('div');
      scoreNum.className = 'font-mono text-xl font-black leading-none';
      scoreNum.textContent = String(score);
      var scoreSub = document.createElement('div');
      scoreSub.className = 'font-mono text-[10px] font-bold mt-0.5';
      scoreSub.textContent = '/100';
      scoreSeal.appendChild(scoreNum);
      scoreSeal.appendChild(scoreSub);

      topRow.appendChild(titleWrap);
      topRow.appendChild(scoreSeal);
      els.resultContent.appendChild(topRow);

      // Banned product warning
      if (prod.status === 'banned') {
        var banAlert = document.createElement('div');
        banAlert.className = 'p-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-xs font-semibold text-rose-900 dark:text-rose-200';
        banAlert.textContent = 'Regulatory ban active: ' + (prod.banReason || 'Do not consume.');
        els.resultContent.appendChild(banAlert);
      }

      // Consumer personal allergen conflict warning
      if (data.userConflict && data.userConflict.hasConflicts) {
        var conflictBox = document.createElement('div');
        conflictBox.className = 'p-3 rounded-lg border text-xs font-semibold ' +
          (data.userConflict.hasAllergenConflict
            ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200'
            : 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200');
        var matched = (data.userConflict.matchedAllergies || []).join(', ');
        conflictBox.textContent = data.userConflict.hasAllergenConflict
          ? 'Allergen conflict for your profile: ' + matched
          : 'Dietary or nutrition warning against your saved profile.';
        els.resultContent.appendChild(conflictBox);
      }

      // Metadata grid
      var meta = document.createElement('div');
      meta.className = 'grid grid-cols-2 gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs';

      var codeCell = document.createElement('div');
      var codeLabel = document.createElement('div');
      codeLabel.className = 'text-[11px] text-slate-500 dark:text-slate-400';
      codeLabel.textContent = 'Barcode';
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

      // Action links to specific Food Catalog dossier
      var actions = document.createElement('div');
      actions.className = 'flex flex-col gap-2 pt-1';

      var primaryLink = document.createElement('a');
      primaryLink.href = data.lookupUrl || data.detailUrl;
      primaryLink.className =
        'min-h-[44px] w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold transition-colors shadow-sm';
      primaryLink.textContent = 'Open food catalog dossier';

      var secondaryLink = document.createElement('a');
      secondaryLink.href = data.catalogSearchUrl || '/catalog';
      secondaryLink.className =
        'min-h-[44px] w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors';
      secondaryLink.textContent = 'View in food catalog search';

      actions.appendChild(primaryLink);
      actions.appendChild(secondaryLink);
      els.resultContent.appendChild(actions);

      if (els.autoRedirect && els.autoRedirect.checked) {
        var autoNotice = document.createElement('p');
        autoNotice.className = 'text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 text-center';
        autoNotice.textContent = 'Opening food catalog dossier...';
        els.resultContent.appendChild(autoNotice);
      }
    } else {
      // Not Found State
      var missTitle = document.createElement('h3');
      missTitle.className = 'text-base font-black text-slate-950 dark:text-white';
      missTitle.textContent = 'Barcode not in catalog yet';

      var missBody = document.createElement('p');
      missBody.className = 'text-xs text-slate-600 dark:text-slate-300 leading-relaxed';
      missBody.textContent =
        'No food product matched ' +
        (data && data.barcode ? data.barcode : '') +
        '. Check if OCR misread a digit above, or search the catalog by brand name.';

      var missActions = document.createElement('div');
      missActions.className = 'flex flex-col gap-2 pt-2';

      var notFoundLink = document.createElement('a');
      notFoundLink.href = (data && data.lookupUrl) || '/catalog';
      notFoundLink.className =
        'min-h-[44px] w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 text-white text-xs font-bold transition-colors';
      notFoundLink.textContent = 'Open barcode lookup page';

      var browseLink = document.createElement('a');
      browseLink.href = '/catalog';
      browseLink.className =
        'min-h-[44px] w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold transition-colors';
      browseLink.textContent = 'Browse food catalog';

      missActions.appendChild(notFoundLink);
      missActions.appendChild(browseLink);

      els.resultContent.appendChild(missTitle);
      els.resultContent.appendChild(missBody);
      els.resultContent.appendChild(missActions);
    }

    els.resultContent.classList.remove('hidden');
  }

  // --- Session Recent Scans ---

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
      var row = document.createElement('a');
      row.href = item.href || '/catalog/barcode/' + encodeURIComponent(item.barcode);
      row.className =
        'min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 hover:border-emerald-600 flex items-center justify-between gap-2 text-xs transition-colors';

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
          : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200');
      badge.textContent = item.found ? 'Open' : 'Unlisted';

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
          : 'Unlisted barcode',
      href: data.lookupUrl || '/catalog/barcode/' + encodeURIComponent(data.barcode),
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

  if (els.stopBtn) {
    els.stopBtn.addEventListener('click', function () {
      stopCamera();
    });
  }

  if (els.captureBtn) {
    els.captureBtn.addEventListener('click', captureSingleOcrFrame);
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
      track
        .applyConstraints({ advanced: [{ torch: state.torchOn }] })
        .catch(function () {
          state.torchOn = false;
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

  if (els.manualForm) {
    els.manualForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var code = normalizeBarcode(els.barcodeInput.value);
      if (!code) {
        showCameraAlert('Enter or scan a barcode number first.');
        return;
      }
      els.barcodeInput.value = code;
      lookupBarcode(code, { force: true });
    });
  }

  document.querySelectorAll('[data-sample-barcode]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var code = btn.getAttribute('data-sample-barcode');
      if (!code) return;
      els.barcodeInput.value = code;
      lookupBarcode(code, { force: true });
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

  window.addEventListener('beforeunload', function () {
    stopCamera();
    if (state.ocrWorker && typeof state.ocrWorker.terminate === 'function') {
      try {
        state.ocrWorker.terminate();
      } catch (e) {}
    }
  });

  // Initial hydration if ?barcode=... was passed in URL
  renderRecentScans();
  if (els.barcodeInput.value && normalizeBarcode(els.barcodeInput.value)) {
    lookupBarcode(els.barcodeInput.value, { force: true });
  }
})();
