import { BarcodeSvgGenerator } from './barcode-svg.generator';

describe('BarcodeSvgGenerator (Unit Tests)', () => {
  it('encodes valid 13-digit GS1 EAN-13 barcodes using 95-module EAN-13 structure', () => {
    // Arrange & Act
    const encoded = BarcodeSvgGenerator.encodeBarcode('7394376311482');

    // Assert
    expect(encoded).not.toBeNull();
    expect(encoded!.symbology).toBe('EAN-13');
    expect(encoded!.modules).toHaveLength(95);
    expect(encoded!.modules.startsWith('101')).toBe(true);
    expect(encoded!.modules.endsWith('101')).toBe(true);
  });

  it('encodes valid 8-digit GS1 EAN-8 barcodes using 67-module EAN-8 structure', () => {
    const encoded = BarcodeSvgGenerator.encodeBarcode('96385074');

    expect(encoded).not.toBeNull();
    expect(encoded!.symbology).toBe('EAN-8');
    expect(encoded!.modules).toHaveLength(67);
  });

  it('falls back to Code 128B for 12-digit UPC-A and custom alphanumeric barcodes', () => {
    const upcEncoded = BarcodeSvgGenerator.encodeBarcode('089470001382');
    const customEncoded = BarcodeSvgGenerator.encodeBarcode('TL-OAT-001');

    expect(upcEncoded).not.toBeNull();
    expect(upcEncoded!.symbology).toBe('CODE-128');
    expect(customEncoded).not.toBeNull();
    expect(customEncoded!.symbology).toBe('CODE-128');
  });

  it('renders an accessible, XSS-safe SVG with white background and dark bars', () => {
    // Arrange
    const svg = BarcodeSvgGenerator.renderSvg('7394376311482', { compact: true });

    // Assert
    expect(svg).toContain('<svg ');
    expect(svg).toContain('viewBox="0 0 200 52"');
    expect(svg).toContain('aria-label="EAN-13 barcode 7394376311482"');
    expect(svg).toContain('fill="#FFFFFF"');
    expect(svg).toContain('fill="#0F172A"');
    expect(svg).toContain('>7<');
    expect(svg).toContain('>394376<');
    expect(svg).toContain('>311482<');
  });

  it('renders identical uniform viewBox dimensions across EAN-13, EAN-8, and Code 128B', () => {
    const ean13Compact = BarcodeSvgGenerator.renderSvg('7394376311482', { compact: true });
    const ean8Compact = BarcodeSvgGenerator.renderSvg('96385074', { compact: true });
    const code128Compact = BarcodeSvgGenerator.renderSvg('089470001382', { compact: true });

    expect(ean13Compact).toContain('viewBox="0 0 200 52"');
    expect(ean8Compact).toContain('viewBox="0 0 200 52"');
    expect(code128Compact).toContain('viewBox="0 0 200 52"');

    const ean13Full = BarcodeSvgGenerator.renderSvg('7394376311482', { compact: false });
    const code128Full = BarcodeSvgGenerator.renderSvg('089470001382', { compact: false });

    expect(ean13Full).toContain('viewBox="0 0 220 68"');
    expect(code128Full).toContain('viewBox="0 0 220 68"');
  });

  it('returns empty string for empty or whitespace barcodes and escapes XML characters', () => {
    expect(BarcodeSvgGenerator.renderSvg('   ')).toBe('');

    const escaped = BarcodeSvgGenerator.renderSvg('A<B>');
    expect(escaped).toContain('A&lt;B&gt;');
    expect(escaped).not.toContain('A<B>');
  });
});
