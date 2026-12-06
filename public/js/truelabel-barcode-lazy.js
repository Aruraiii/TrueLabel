/**
 * TrueLabel Viewport-Triggered Lazy Barcode SVG Generator
 * Only generates barcode SVGs for food cards currently visible on screen;
 * off-screen foods generate their barcode SVG only when scrolled into view.
 */
(function () {
  'use strict';

  var EAN_L_CODES = [
    '0001101', '0011001', '0010011', '0111101', '0100011',
    '0110001', '0101111', '0111011', '0110111', '0001011',
  ];
  var EAN_G_CODES = [
    '0100111', '0110011', '0011011', '0100001', '0011101',
    '0111001', '0000101', '0010001', '0001001', '0010111',
  ];
  var EAN_R_CODES = [
    '1110010', '1100110', '1101100', '1000010', '1011100',
    '1001110', '1010000', '1000100', '1001000', '1110100',
  ];
  var EAN13_PARITY = [
    'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
    'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL',
  ];
  var CODE128_PATTERNS = [
    '11011001100', '11001101100', '11001100110', '10010011000', '10010001100',
    '10001001100', '10011001000', '10011000100', '10001100100', '11001001000',
    '11001000100', '11000100100', '10110011100', '10011011100', '10011001110',
    '10111001100', '10011101100', '10011100110', '11001110010', '11001011100',
    '11001001110', '11011100100', '11001110100', '11101101110', '11101001100',
    '11100101100', '11100100110', '11101100100', '11100110100', '11100110010',
    '11011011000', '11011000110', '11000110110', '10100011000', '10001011000',
    '10001000110', '10110001000', '10001101000', '10001100010', '11010001000',
    '11000101000', '11000100010', '10110111000', '10110001110', '10001101110',
    '10111011000', '10111000110', '10001110110', '11101110110', '11010001110',
    '11000101110', '11011101000', '11011100010', '11011101110', '11101011000',
    '11101000110', '11100010110', '11101101000', '11101100010', '11100011010',
    '11101111010', '11001000010', '11110001010', '10100110000', '10100001100',
    '10010110000', '10010000110', '10000101100', '10000100110', '10110010000',
    '10110000100', '10011010000', '10011000010', '10000110100', '10000110010',
    '11000010010', '11001010000', '11110111010', '11000010100', '10001111010',
    '10100111100', '10010111100', '10010011110', '10111100100', '10011110100',
    '10011110010', '11110100100', '11110010100', '11110010010', '11011011110',
    '11011110110', '11110110110', '10101111000', '10100011110', '10001011110',
    '10111101000', '10111100010', '11110101000', '11110100010', '10111011110',
    '10111101110', '11101011110', '11110101110', '11010000100', '11010010000',
    '11010011100', '1100011101011',
  ];

  var svgCache = new Map();

  function escapeXml(val) {
    return String(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeBarcode(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw.trim().replace(/[\s\-_().\u200B-\u200D\uFEFF]+/g, '');
  }

  function isValidGs1CheckDigit(digits) {
    if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(digits)) return false;
    var checkDigit = Number(digits.charAt(digits.length - 1));
    var sum = 0;
    for (var i = digits.length - 2, pos = 0; i >= 0; i--, pos++) {
      sum += Number(digits.charAt(i)) * (pos % 2 === 0 ? 3 : 1);
    }
    return (10 - (sum % 10)) % 10 === checkDigit;
  }

  function encodeEan13(digits) {
    var parity = EAN13_PARITY[Number(digits.charAt(0))];
    var bits = '101';
    var guards = new Set([0, 1, 2]);
    for (var i = 1; i <= 6; i++) {
      var d = Number(digits.charAt(i));
      bits += parity.charAt(i - 1) === 'L' ? EAN_L_CODES[d] : EAN_G_CODES[d];
    }
    var cStart = bits.length;
    bits += '01010';
    for (var c = cStart; c < cStart + 5; c++) guards.add(c);
    for (var j = 7; j <= 12; j++) {
      bits += EAN_R_CODES[Number(digits.charAt(j))];
    }
    var rStart = bits.length;
    bits += '101';
    for (var r = rStart; r < rStart + 3; r++) guards.add(r);
    return { symbology: 'EAN-13', modules: bits, guards: guards };
  }

  function encodeEan8(digits) {
    var bits = '101';
    var guards = new Set([0, 1, 2]);
    for (var i = 0; i < 4; i++) bits += EAN_L_CODES[Number(digits.charAt(i))];
    var cStart = bits.length;
    bits += '01010';
    for (var c = cStart; c < cStart + 5; c++) guards.add(c);
    for (var j = 4; j < 8; j++) bits += EAN_R_CODES[Number(digits.charAt(j))];
    var rStart = bits.length;
    bits += '101';
    for (var r = rStart; r < rStart + 3; r++) guards.add(r);
    return { symbology: 'EAN-8', modules: bits, guards: guards };
  }

  function encodeCode128B(text) {
    var startB = 104;
    var checksum = startB;
    var bits = CODE128_PATTERNS[startB];
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      var val = code >= 32 && code <= 126 ? code - 32 : 0;
      checksum += val * (i + 1);
      bits += CODE128_PATTERNS[val];
    }
    bits += CODE128_PATTERNS[checksum % 103];
    bits += CODE128_PATTERNS[106];
    return { symbology: 'CODE-128', modules: bits, guards: new Set() };
  }

  function encodeBarcode(clean) {
    if (!clean) return null;
    if (clean.length === 13 && isValidGs1CheckDigit(clean)) return encodeEan13(clean);
    if (clean.length === 8 && isValidGs1CheckDigit(clean)) return encodeEan8(clean);
    return encodeCode128B(clean);
  }

  function buildBarRects(modules, guards, barTop, barHeight, guardExtra) {
    var rects = [];
    var i = 0;
    while (i < modules.length) {
      if (modules.charAt(i) !== '1') {
        i++;
        continue;
      }
      var isGuard = guards.has(i);
      var j = i + 1;
      while (j < modules.length && modules.charAt(j) === '1' && guards.has(j) === isGuard) {
        j++;
      }
      var h = isGuard ? barHeight + guardExtra : barHeight;
      rects.push('<rect x="' + i + '" y="' + barTop + '" width="' + (j - i) + '" height="' + h + '" />');
      i = j;
    }
    return rects.join('');
  }

  function renderBarcodeSvg(rawBarcode, mode) {
    var clean = normalizeBarcode(rawBarcode) || String(rawBarcode || '').trim();
    if (!clean) return '';

    var isCompact = mode === 'compact';
    var cacheKey = clean + ':' + (isCompact ? 'c' : 'f');
    if (svgCache.has(cacheKey)) {
      return svgCache.get(cacheKey);
    }

    var encoded = encodeBarcode(clean);
    if (!encoded) return '';

    var totalWidth = isCompact ? 200 : 220;
    var totalHeight = isCompact ? 52 : 68;
    var padX = isCompact ? 12 : 14;
    var barTop = isCompact ? 4 : 5;
    var barHeight = isCompact ? 30 : 40;
    var guardExtra = encoded.guards.size > 0 ? (isCompact ? 4 : 5) : 0;
    var textY = isCompact ? 47 : 61;
    var fontSize = isCompact ? 9.5 : 11;

    var drawableWidth = totalWidth - padX * 2;
    var scaleX = Number((drawableWidth / encoded.modules.length).toFixed(5));
    var rects = buildBarRects(encoded.modules, encoded.guards, barTop, barHeight, guardExtra);
    var safeLabel = escapeXml(clean);

    var textMarkup;
    if (encoded.symbology === 'EAN-13') {
      var d0 = escapeXml(clean.charAt(0));
      var left6 = escapeXml(clean.slice(1, 7));
      var right6 = escapeXml(clean.slice(7, 13));
      var leftCenter = (padX + 24 * scaleX).toFixed(2);
      var rightCenter = (padX + 71 * scaleX).toFixed(2);
      textMarkup =
        '<text x="' + (padX - 3) + '" y="' + textY + '" text-anchor="end" font-size="' + fontSize + '" font-family="\'Geist Mono\', \'JetBrains Mono\', ui-monospace, monospace" font-weight="700" fill="#0F172A">' + d0 + '</text>' +
        '<text x="' + leftCenter + '" y="' + textY + '" text-anchor="middle" font-size="' + fontSize + '" font-family="\'Geist Mono\', \'JetBrains Mono\', ui-monospace, monospace" font-weight="700" letter-spacing="0.8" fill="#0F172A">' + left6 + '</text>' +
        '<text x="' + rightCenter + '" y="' + textY + '" text-anchor="middle" font-size="' + fontSize + '" font-family="\'Geist Mono\', \'JetBrains Mono\', ui-monospace, monospace" font-weight="700" letter-spacing="0.8" fill="#0F172A">' + right6 + '</text>';
    } else {
      textMarkup =
        '<text x="' + (totalWidth / 2) + '" y="' + textY + '" text-anchor="middle" font-size="' + fontSize + '" font-family="\'Geist Mono\', \'JetBrains Mono\', ui-monospace, monospace" font-weight="700" letter-spacing="1.2" fill="#0F172A">' + safeLabel + '</text>';
    }

    var sizeClass = isCompact ? 'w-full h-[52px]' : 'w-full h-[68px]';
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + totalWidth + ' ' + totalHeight + '" ' +
      'role="img" aria-label="' + encoded.symbology + ' barcode ' + safeLabel + '" ' +
      'class="block ' + sizeClass + ' select-none" preserveAspectRatio="xMidYMid meet">' +
      '<rect x="0" y="0" width="' + totalWidth + '" height="' + totalHeight + '" rx="2" fill="#FFFFFF" />' +
      '<g fill="#0F172A" transform="translate(' + padX + ', 0) scale(' + scaleX + ', 1)" shape-rendering="crispEdges">' + rects + '</g>' +
      textMarkup +
      '</svg>';

    if (svgCache.size > 500) {
      svgCache.clear();
    }
    svgCache.set(cacheKey, svg);
    return svg;
  }

  function hydrateElement(el) {
    if (!el || el.getAttribute('data-barcode-rendered') === 'true') return;
    var code = el.getAttribute('data-lazy-barcode');
    var mode = el.getAttribute('data-barcode-mode') || 'compact';
    if (!code) return;

    var svg = renderBarcodeSvg(code, mode);
    if (!svg) return;

    el.innerHTML = svg;
    el.setAttribute('data-barcode-rendered', 'true');
  }

  var observer = null;

  function observeAll() {
    var nodes = document.querySelectorAll('[data-lazy-barcode][data-barcode-rendered="false"]');
    if (!nodes || nodes.length === 0) return;

    if (!('IntersectionObserver' in window)) {
      nodes.forEach(hydrateElement);
      return;
    }

    if (!observer) {
      observer = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting || entry.intersectionRatio > 0) {
              hydrateElement(entry.target);
              observer.unobserve(entry.target);
            }
          });
        },
        {
          root: null,
          rootMargin: '0px',
          threshold: 0.01,
        },
      );
    }

    nodes.forEach(function (el) {
      observer.observe(el);
    });
  }

  window.TrueLabelBarcodeLazy = {
    observeAll: observeAll,
    renderBarcodeSvg: renderBarcodeSvg,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', observeAll);
  } else {
    observeAll();
  }
})();
