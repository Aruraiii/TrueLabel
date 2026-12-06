import { BarcodeOcrParser } from './barcode-ocr-parser';

export interface BarcodeSvgOptions {
  height?: number;
  compact?: boolean;
}

const EAN_L_CODES = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
];

const EAN_G_CODES = [
  '0100111',
  '0110011',
  '0011011',
  '0100001',
  '0011101',
  '0111001',
  '0000101',
  '0010001',
  '0001001',
  '0010111',
];

const EAN_R_CODES = [
  '1110010',
  '1100110',
  '1101100',
  '1000010',
  '1011100',
  '1001110',
  '1010000',
  '1000100',
  '1001000',
  '1110100',
];

const EAN13_PARITY = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
];

// ISO/IEC 15417 Code 128 patterns (values 0..106)
const CODE128_PATTERNS = [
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

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface EncodedRuns {
  symbology: 'EAN-13' | 'EAN-8' | 'CODE-128';
  modules: string;
  guardIndices: Set<number>;
}

export class BarcodeSvgGenerator {
  private static readonly svgCache = new Map<string, string>();
  private static readonly MAX_CACHE_ENTRIES = 1000;

  /**
   * Encode digits into an authentic EAN-13 bitstring (95 modules).
   */
  private static encodeEan13(digits: string): EncodedRuns {
    const parity = EAN13_PARITY[Number(digits[0])];
    let bits = '101'; // Left guard (0..2)
    const guardIndices = new Set<number>([0, 1, 2]);

    for (let i = 1; i <= 6; i++) {
      const d = Number(digits[i]);
      bits += parity[i - 1] === 'L' ? EAN_L_CODES[d] : EAN_G_CODES[d];
    }

    const centerStart = bits.length;
    bits += '01010'; // Center guard
    for (let g = centerStart; g < centerStart + 5; g++) {
      guardIndices.add(g);
    }

    for (let i = 7; i <= 12; i++) {
      const d = Number(digits[i]);
      bits += EAN_R_CODES[d];
    }

    const rightStart = bits.length;
    bits += '101'; // Right guard
    for (let g = rightStart; g < rightStart + 3; g++) {
      guardIndices.add(g);
    }

    return { symbology: 'EAN-13', modules: bits, guardIndices };
  }

  /**
   * Encode digits into an authentic EAN-8 bitstring (67 modules).
   */
  private static encodeEan8(digits: string): EncodedRuns {
    let bits = '101';
    const guardIndices = new Set<number>([0, 1, 2]);

    for (let i = 0; i < 4; i++) {
      bits += EAN_L_CODES[Number(digits[i])];
    }

    const centerStart = bits.length;
    bits += '01010';
    for (let g = centerStart; g < centerStart + 5; g++) {
      guardIndices.add(g);
    }

    for (let i = 4; i < 8; i++) {
      bits += EAN_R_CODES[Number(digits[i])];
    }

    const rightStart = bits.length;
    bits += '101';
    for (let g = rightStart; g < rightStart + 3; g++) {
      guardIndices.add(g);
    }

    return { symbology: 'EAN-8', modules: bits, guardIndices };
  }

  /**
   * Encode any printable ASCII string into ISO/IEC 15417 Code 128B.
   */
  private static encodeCode128B(text: string): EncodedRuns {
    const startCodeB = 104;
    let checksum = startCodeB;
    let bits = CODE128_PATTERNS[startCodeB];

    for (let i = 0; i < text.length; i++) {
      const charCode = text.charCodeAt(i);
      // Clamp non-Code128B chars safely to space (value 0)
      const val = charCode >= 32 && charCode <= 126 ? charCode - 32 : 0;
      checksum += val * (i + 1);
      bits += CODE128_PATTERNS[val];
    }

    const checkChar = checksum % 103;
    bits += CODE128_PATTERNS[checkChar];
    bits += CODE128_PATTERNS[106]; // Stop pattern

    return { symbology: 'CODE-128', modules: bits, guardIndices: new Set<number>() };
  }

  /**
   * Select the optimal standards-compliant barcode encoding for a given code string.
   */
  static encodeBarcode(rawBarcode: string | null | undefined): EncodedRuns | null {
    const clean = BarcodeOcrParser.normalizeBarcode(rawBarcode) || (rawBarcode || '').trim();
    if (!clean) {
      return null;
    }

    if (clean.length === 13 && BarcodeOcrParser.isValidGs1CheckDigit(clean)) {
      return this.encodeEan13(clean);
    }

    if (clean.length === 8 && BarcodeOcrParser.isValidGs1CheckDigit(clean)) {
      return this.encodeEan8(clean);
    }

    return this.encodeCode128B(clean);
  }

  /**
   * Group contiguous '1' modules into compact SVG <rect> runs inside module coordinates.
   */
  private static buildBarRects(
    modules: string,
    guardIndices: Set<number>,
    barTop: number,
    barHeight: number,
    guardExtra: number,
  ): string {
    const rects: string[] = [];
    let i = 0;

    while (i < modules.length) {
      if (modules[i] !== '1') {
        i++;
        continue;
      }

      const isGuard = guardIndices.has(i);
      let j = i + 1;
      while (j < modules.length && modules[j] === '1' && guardIndices.has(j) === isGuard) {
        j++;
      }

      const w = j - i;
      const h = isGuard ? barHeight + guardExtra : barHeight;
      rects.push(`<rect x="${i}" y="${barTop}" width="${w}" height="${h}" />`);
      i = j;
    }

    return rects.join('');
  }

  /**
   * Render a crisp, camera-scannable SVG barcode graphic with uniform outer dimensions
   * regardless of symbology (EAN-13, EAN-8, or Code 128B).
   */
  static renderSvg(
    rawBarcode: string | null | undefined,
    options: BarcodeSvgOptions = {},
  ): string {
    const clean = BarcodeOcrParser.normalizeBarcode(rawBarcode) || (rawBarcode || '').trim();
    if (!clean) {
      return '';
    }

    const isCompact = Boolean(options.compact);
    const cacheKey = `${clean}:${isCompact ? 'c' : 'f'}:${options.height || 0}`;
    const cached = this.svgCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const encoded = this.encodeBarcode(clean);
    if (!encoded) {
      return '';
    }

    const totalWidth = isCompact ? 200 : 220;
    const totalHeight = isCompact ? 52 : 68;
    const padX = isCompact ? 12 : 14;
    const barTop = isCompact ? 4 : 5;
    const barHeight = options.height || (isCompact ? 30 : 40);
    const guardExtra = encoded.guardIndices.size > 0 ? (isCompact ? 4 : 5) : 0;
    const textY = isCompact ? 47 : 61;
    const fontSize = isCompact ? 9.5 : 11;

    const drawableWidth = totalWidth - padX * 2;
    const scaleX = Number((drawableWidth / encoded.modules.length).toFixed(5));

    const rects = this.buildBarRects(
      encoded.modules,
      encoded.guardIndices,
      barTop,
      barHeight,
      guardExtra,
    );

    const safeLabel = escapeXml(clean);

    // Render authentic EAN-13 digit spacing if EAN-13, otherwise centered monospace digits (unscaled 1:1 text)
    let textMarkup: string;
    if (encoded.symbology === 'EAN-13') {
      const d0 = escapeXml(clean[0]);
      const left6 = escapeXml(clean.slice(1, 7));
      const right6 = escapeXml(clean.slice(7, 13));
      const leftCenter = (padX + 24 * scaleX).toFixed(2);
      const rightCenter = (padX + 71 * scaleX).toFixed(2);
      textMarkup =
        `<text x="${padX - 3}" y="${textY}" text-anchor="end" font-size="${fontSize}" font-family="'Geist Mono', 'JetBrains Mono', ui-monospace, monospace" font-weight="700" fill="#0F172A">${d0}</text>` +
        `<text x="${leftCenter}" y="${textY}" text-anchor="middle" font-size="${fontSize}" font-family="'Geist Mono', 'JetBrains Mono', ui-monospace, monospace" font-weight="700" letter-spacing="0.8" fill="#0F172A">${left6}</text>` +
        `<text x="${rightCenter}" y="${textY}" text-anchor="middle" font-size="${fontSize}" font-family="'Geist Mono', 'JetBrains Mono', ui-monospace, monospace" font-weight="700" letter-spacing="0.8" fill="#0F172A">${right6}</text>`;
    } else {
      textMarkup = `<text x="${totalWidth / 2}" y="${textY}" text-anchor="middle" font-size="${fontSize}" font-family="'Geist Mono', 'JetBrains Mono', ui-monospace, monospace" font-weight="700" letter-spacing="1.2" fill="#0F172A">${safeLabel}</text>`;
    }

    const sizeClass = isCompact ? 'w-full h-[52px]' : 'w-full h-[68px]';

    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${totalHeight}" ` +
      `role="img" aria-label="${encoded.symbology} barcode ${safeLabel}" ` +
      `class="block ${sizeClass} select-none" preserveAspectRatio="xMidYMid meet">` +
      `<rect x="0" y="0" width="${totalWidth}" height="${totalHeight}" rx="2" fill="#FFFFFF" />` +
      `<g fill="#0F172A" transform="translate(${padX}, 0) scale(${scaleX}, 1)" shape-rendering="crispEdges">${rects}</g>` +
      `${textMarkup}` +
      `</svg>`;

    if (this.svgCache.size >= this.MAX_CACHE_ENTRIES) {
      this.svgCache.clear();
    }
    this.svgCache.set(cacheKey, svg);
    return svg;
  }
}
