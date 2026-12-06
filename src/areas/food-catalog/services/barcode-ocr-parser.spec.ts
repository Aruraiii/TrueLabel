import { BarcodeOcrParser } from './barcode-ocr-parser';

describe('BarcodeOcrParser (Unit Tests)', () => {
  describe('normalizeBarcode', () => {
    it('should strip spaces, hyphens, and invisible characters', () => {
      // Arrange
      const raw = '  7 394376-311482 \u200B ';

      // Act
      const result = BarcodeOcrParser.normalizeBarcode(raw);

      // Assert
      expect(result).toBe('7394376311482');
    });

    it('should return empty string for null, undefined, or whitespace input', () => {
      expect(BarcodeOcrParser.normalizeBarcode(null)).toBe('');
      expect(BarcodeOcrParser.normalizeBarcode(undefined)).toBe('');
      expect(BarcodeOcrParser.normalizeBarcode('   ')).toBe('');
    });
  });

  describe('isValidGs1CheckDigit', () => {
    it('should validate genuine EAN-13 barcodes with valid modulo-10 check digits', () => {
      expect(BarcodeOcrParser.isValidGs1CheckDigit('7394376311482')).toBe(true);
      expect(BarcodeOcrParser.isValidGs1CheckDigit('5449000000996')).toBe(true);
      expect(BarcodeOcrParser.isValidGs1CheckDigit('8941159000584')).toBe(true);
    });

    it('should validate genuine EAN-8 and UPC-A barcodes', () => {
      expect(BarcodeOcrParser.isValidGs1CheckDigit('96385074')).toBe(true); // EAN-8
      expect(BarcodeOcrParser.isValidGs1CheckDigit('036000291452')).toBe(true); // UPC-A
    });

    it('should reject invalid check digits or unsupported lengths', () => {
      expect(BarcodeOcrParser.isValidGs1CheckDigit('7394376311489')).toBe(false);
      expect(BarcodeOcrParser.isValidGs1CheckDigit('12345')).toBe(false);
      expect(BarcodeOcrParser.isValidGs1CheckDigit('739437631148A')).toBe(false);
    });
  });

  describe('buildEquivalentBarcodes', () => {
    it('should generate 13-digit leading-zero equivalent for 12-digit UPC-A', () => {
      // Arrange & Act
      const variants = BarcodeOcrParser.buildEquivalentBarcodes('089470001382');

      // Assert
      expect(variants).toEqual(['089470001382', '0089470001382']);
    });

    it('should generate 12-digit equivalent for 13-digit EAN-13 starting with 0', () => {
      const variants = BarcodeOcrParser.buildEquivalentBarcodes('0089470001382');
      expect(variants).toEqual(['0089470001382', '089470001382']);
    });

    it('should not strip leading digits on non-zero EAN-13 codes', () => {
      const variants = BarcodeOcrParser.buildEquivalentBarcodes('7394376311482');
      expect(variants).toEqual(['7394376311482']);
    });
  });

  describe('extractBarcodeCandidates', () => {
    it('should extract spaced EAN-13 barcode digits from noisy OCR label text and rank GS1-valid first', () => {
      // Arrange
      const noisyOcr = [
        'Nutrition 118 kcal',
        '7 394376 311482',
        'BATCH 99881122',
      ].join('\n');

      // Act
      const candidates = BarcodeOcrParser.extractBarcodeCandidates(noisyOcr);

      // Assert
      expect(candidates.length).toBeGreaterThanOrEqual(1);
      expect(candidates[0].barcode).toBe('7394376311482');
      expect(candidates[0].format).toBe('EAN-13');
      expect(candidates[0].gs1Valid).toBe(true);
    });

    it('should preserve non-GS1 8-14 digit catalog codes with lower priority score', () => {
      // Arrange
      const ocrText = 'CODE 089470001382';

      // Act
      const candidates = BarcodeOcrParser.extractBarcodeCandidates(ocrText);

      // Assert
      expect(candidates).toHaveLength(1);
      expect(candidates[0].barcode).toBe('089470001382');
      expect(candidates[0].format).toBe('UPC-A');
    });

    it('should return empty array when OCR text has no barcode candidates', () => {
      expect(BarcodeOcrParser.extractBarcodeCandidates('')).toEqual([]);
      expect(BarcodeOcrParser.extractBarcodeCandidates('Oat Drink 200 ml')).toEqual([]);
    });
  });
});
