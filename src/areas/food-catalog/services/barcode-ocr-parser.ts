// Feature F01 & F24: Pure Barcode OCR Normalization & GS1 Check-Digit Parser
// Zero database or HTTP dependencies for fast, deterministic unit testing.

export interface BarcodeCandidate {
  barcode: string;
  format: 'EAN-13' | 'UPC-A' | 'EAN-8' | 'GTIN-14' | 'NUMERIC';
  gs1Valid: boolean;
  score: number;
}

export class BarcodeOcrParser {
  /**
   * Normalize a raw barcode string entered manually or extracted from OCR.
   * Strips whitespace, dashes, dots, and control characters.
   */
  static normalizeBarcode(raw: string | null | undefined): string {
    if (!raw || typeof raw !== 'string') {
      return '';
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      return '';
    }
    // Strip spaces, hyphens, underscores, parentheses, and non-printable chars
    const collapsed = trimmed.replace(/[\s\-_().\u200B-\u200D\uFEFF]+/g, '');
    return collapsed;
  }

  /**
   * Validate a GS1 modulo-10 check digit for EAN-8 (8), UPC-A (12), EAN-13 (13), or GTIN-14 (14).
   */
  static isValidGs1CheckDigit(digits: string): boolean {
    if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(digits)) {
      return false;
    }

    const checkDigit = Number(digits[digits.length - 1]);
    let sum = 0;

    // Multiply alternating payload digits from right to left by 3 and 1
    for (let i = digits.length - 2, posFromRight = 0; i >= 0; i--, posFromRight++) {
      const weight = posFromRight % 2 === 0 ? 3 : 1;
      sum += Number(digits[i]) * weight;
    }

    const computedCheck = (10 - (sum % 10)) % 10;
    return computedCheck === checkDigit;
  }

  /**
   * Identify the barcode symbology label based on digit length.
   */
  static detectFormat(
    digits: string,
  ): 'EAN-13' | 'UPC-A' | 'EAN-8' | 'GTIN-14' | 'NUMERIC' {
    switch (digits.length) {
      case 13:
        return 'EAN-13';
      case 12:
        return 'UPC-A';
      case 8:
        return 'EAN-8';
      case 14:
        return 'GTIN-14';
      default:
        return 'NUMERIC';
    }
  }

  /**
   * Build equivalent barcode representations (e.g. 12-digit UPC-A <-> 13-digit EAN-13 with leading zero)
   * so camera scanners reading UPC-A or EAN-13 padded variants still resolve catalog records.
   */
  static buildEquivalentBarcodes(rawBarcode: string): string[] {
    const clean = this.normalizeBarcode(rawBarcode);
    if (!clean) {
      return [];
    }

    const variants = new Set<string>([clean]);

    if (/^\d+$/.test(clean)) {
      if (clean.length === 12) {
        variants.add(`0${clean}`);
      } else if (clean.length === 13 && clean.startsWith('0')) {
        variants.add(clean.slice(1));
      }
    }

    return Array.from(variants);
  }

  /**
   * Extract and rank candidate retail barcodes (8 to 14 digits) from noisy OCR text.
   * Handles separated EAN/UPC digit groupings such as "7 394376 311482" or "0 89470 00138 2".
   */
  static extractBarcodeCandidates(ocrText: string | null | undefined): BarcodeCandidate[] {
    if (!ocrText || typeof ocrText !== 'string') {
      return [];
    }

    const rawMatches = new Set<string>();

    // Match line-by-line or group-by-group sequences of digits separated by spaces/hyphens
    const lines = ocrText.split(/\r?\n/);
    for (const line of lines) {
      // Capture digit sequences that may include single spaces or hyphens between groups
      const groupedMatches = line.match(/\d(?:[\d \t-]{5,22}\d)/g) || [];
      for (const match of groupedMatches) {
        const digitsOnly = match.replace(/\D/g, '');
        if (digitsOnly.length >= 8 && digitsOnly.length <= 14) {
          rawMatches.add(digitsOnly);
        } else if (digitsOnly.length > 14) {
          // Slide 13- and 12-digit windows across concatenated digit runs
          for (const winLen of [13, 12, 8]) {
            for (let i = 0; i <= digitsOnly.length - winLen; i++) {
              const slice = digitsOnly.slice(i, i + winLen);
              if (this.isValidGs1CheckDigit(slice)) {
                rawMatches.add(slice);
              }
            }
          }
        }
      }

      // Also capture contiguous digit runs directly
      const contiguous = line.match(/\d{8,14}/g) || [];
      for (const digits of contiguous) {
        rawMatches.add(digits);
      }
    }

    const candidates: BarcodeCandidate[] = Array.from(rawMatches).map((digits) => {
      const gs1Valid = this.isValidGs1CheckDigit(digits);
      const format = this.detectFormat(digits);

      // Rank GS1-valid standard retail barcodes highest (EAN-13 > UPC-A > EAN-8 > GTIN-14)
      let score = gs1Valid ? 100 : 20;
      if (digits.length === 13) score += 30;
      else if (digits.length === 12) score += 25;
      else if (digits.length === 8) score += 15;
      else if (digits.length === 14) score += 10;

      return {
        barcode: digits,
        format,
        gs1Valid,
        score,
      };
    });

    return candidates.sort((a, b) => b.score - a.score);
  }
}
