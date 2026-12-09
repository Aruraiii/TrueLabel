import { BarcodeSvgGenerator } from './barcode-svg.generator';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const decoder = require('../../../../public/js/truelabel-barcode-decoder.js');

interface RgbaImageData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

function renderModulesToImageData(
  modules: string,
  options: {
    moduleWidth?: number;
    quietModules?: number;
    quietLeft?: number;
    quietRight?: number;
    height?: number;
    invert?: boolean;
    transparentBg?: boolean;
    rotate90?: boolean;
    reverse180?: boolean;
    tiltPixels?: number;
    shadowGradient?: boolean;
    blurPasses?: number;
    subpixelSample?: boolean;
  } = {},
): RgbaImageData {
  const mw = options.moduleWidth ?? 2.4;
  const qLeft = options.quietLeft ?? options.quietModules ?? 12;
  const qRight = options.quietRight ?? options.quietModules ?? 12;
  const height = options.height ?? 72;
  const bitStr = options.reverse180
    ? modules.split('').reverse().join('')
    : modules;

  const totalModules = bitStr.length + qLeft + qRight;
  const width = Math.ceil(totalModules * mw);
  const data = new Uint8ClampedArray(width * height * 4);

  const bgR = options.invert ? 15 : 255;
  const bgG = options.invert ? 23 : 255;
  const bgB = options.invert ? 42 : 255;
  const bgA = options.transparentBg ? 0 : 255;

  const fgR = options.invert ? 255 : 15;
  const fgG = options.invert ? 255 : 23;
  const fgB = options.invert ? 255 : 42;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const shade = options.shadowGradient ? 1 - (x / width) * 0.62 : 1;
      data[idx] = Math.round(bgR * shade);
      data[idx + 1] = Math.round(bgG * shade);
      data[idx + 2] = Math.round(bgB * shade);
      data[idx + 3] = bgA;
    }
  }

  const barTop = Math.floor(height * 0.14);
  const barBottom = Math.floor(height * 0.86);
  const tilt = options.tiltPixels ?? 0;

  for (let y = barTop; y < barBottom; y++) {
    const shiftX = tilt !== 0 ? ((y - height / 2) / height) * tilt : 0;
    for (let x = 0; x < width; x++) {
      let coverage = 0;
      if (options.subpixelSample) {
        const sub = 4;
        for (let s = 0; s < sub; s++) {
          const sx = x + (s + 0.5) / sub;
          const modIdx = Math.floor((sx - shiftX) / mw) - qLeft;
          if (modIdx >= 0 && modIdx < bitStr.length && bitStr[modIdx] === '1') {
            coverage += 1 / sub;
          }
        }
      } else {
        const modIdx = Math.floor((x - shiftX) / mw) - qLeft;
        if (modIdx >= 0 && modIdx < bitStr.length && bitStr[modIdx] === '1') {
          coverage = 1;
        }
      }
      if (coverage > 0) {
        const idx = (y * width + x) * 4;
        const shade = options.shadowGradient ? 1 - (x / width) * 0.62 : 1;
        data[idx] = Math.round((bgR * (1 - coverage) + fgR * coverage) * shade);
        data[idx + 1] = Math.round((bgG * (1 - coverage) + fgG * coverage) * shade);
        data[idx + 2] = Math.round((bgB * (1 - coverage) + fgB * coverage) * shade);
        data[idx + 3] = 255;
      }
    }
  }

  const blurPasses = options.blurPasses ?? 0;
  for (let bp = 0; bp < blurPasses; bp++) {
    const copy = new Uint8ClampedArray(data);
    for (let y = 0; y < height; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i0 = (y * width + x - 1) * 4;
        const i1 = (y * width + x) * 4;
        const i2 = (y * width + x + 1) * 4;
        for (let c = 0; c < 3; c++) {
          data[i1 + c] = Math.round(copy[i0 + c] * 0.25 + copy[i1 + c] * 0.5 + copy[i2 + c] * 0.25);
        }
      }
    }
  }

  if (!options.rotate90) {
    return { width, height, data };
  }

  // Rotate 90 degrees clockwise (width -> new height, height -> new width)
  const rw = height;
  const rh = width;
  const rData = new Uint8ClampedArray(rw * rh * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const srcIdx = (y * width + x) * 4;
      const nx = height - 1 - y;
      const ny = x;
      const dstIdx = (ny * rw + nx) * 4;
      rData[dstIdx] = data[srcIdx];
      rData[dstIdx + 1] = data[srcIdx + 1];
      rData[dstIdx + 2] = data[srcIdx + 2];
      rData[dstIdx + 3] = data[srcIdx + 3];
    }
  }
  return { width: rw, height: rh, data: rData };
}

describe('TrueLabelBarcodeDecoder (Client Pure-JS 1D Scanline Decoder)', () => {
  it('decodes EAN-13 catalog barcodes accurately', () => {
    for (const code of ['7394376311482', '5449000000996', '5901234123457']) {
      const encoded = BarcodeSvgGenerator.encodeBarcode(code);
      expect(encoded?.symbology).toBe('EAN-13');
      const img = renderModulesToImageData(encoded!.modules, { moduleWidth: 1.85 });
      const res = decoder.decodeFromImageData(img);
      expect(res).toEqual({
        barcode: code,
        format: 'EAN-13',
        gs1Valid: true,
      });
    }
  });

  it('decodes EAN-8 barcodes accurately', () => {
    const encoded = BarcodeSvgGenerator.encodeBarcode('96385074');
    expect(encoded?.symbology).toBe('EAN-8');
    const img = renderModulesToImageData(encoded!.modules, { moduleWidth: 2.2 });
    const res = decoder.decodeFromImageData(img);
    expect(res).toEqual({
      barcode: '96385074',
      format: 'EAN-8',
      gs1Valid: true,
    });
  });

  it('decodes TrueLabel Code-128B barcodes including numeric and alphanumeric payloads', () => {
    for (const payload of ['089470001382', 'CODE128', 'NATIONWIDE', 'TLBATCH01']) {
      const encoded = BarcodeSvgGenerator.encodeBarcode(payload);
      expect(encoded?.symbology).toBe('CODE-128');
      const img = renderModulesToImageData(encoded!.modules, { moduleWidth: 1.8 });
      const res = decoder.decodeFromImageData(img);
      expect(res).toEqual({
        barcode: payload,
        format: 'CODE-128',
        gs1Valid: false,
      });
    }
  });

  it('decodes slightly defocused and fine sub-pixel barcodes without losing accuracy', () => {
    const ean = BarcodeSvgGenerator.encodeBarcode('7394376311482')!;
    const c128 = BarcodeSvgGenerator.encodeBarcode('NATIONWIDE')!;

    expect(
      decoder.decodeFromImageData(
        renderModulesToImageData(ean.modules, {
          moduleWidth: 1.55,
          blurPasses: 1,
          subpixelSample: true,
        }),
      )?.barcode,
    ).toBe('7394376311482');

    expect(
      decoder.decodeFromImageData(
        renderModulesToImageData(c128.modules, {
          moduleWidth: 1.65,
          blurPasses: 1,
          subpixelSample: true,
        }),
      )?.barcode,
    ).toBe('NATIONWIDE');
  });

  it('handles transparent-alpha PNG/SVG backgrounds without blacking out quiet zones', () => {
    const encoded = BarcodeSvgGenerator.encodeBarcode('7394376311482');
    const img = renderModulesToImageData(encoded!.modules, {
      moduleWidth: 2,
      transparentBg: true,
    });
    const res = decoder.decodeFromImageData(img);
    expect(res?.barcode).toBe('7394376311482');
  });

  it('decodes upside-down (180-degree), rotated (90-degree), tilted, inverted, and shadow-gradient barcodes', () => {
    const ean = BarcodeSvgGenerator.encodeBarcode('7394376311482')!;
    const c128 = BarcodeSvgGenerator.encodeBarcode('089470001382')!;

    expect(
      decoder.decodeFromImageData(
        renderModulesToImageData(ean.modules, { reverse180: true, moduleWidth: 2.3 }),
      )?.barcode,
    ).toBe('7394376311482');

    expect(
      decoder.decodeFromImageData(
        renderModulesToImageData(c128.modules, { reverse180: true, moduleWidth: 2.1 }),
      )?.barcode,
    ).toBe('089470001382');

    expect(
      decoder.decodeFromImageData(
        renderModulesToImageData(ean.modules, { rotate90: true, moduleWidth: 2.4 }),
      )?.barcode,
    ).toBe('7394376311482');

    expect(
      decoder.decodeFromImageData(
        renderModulesToImageData(ean.modules, { tiltPixels: 4, moduleWidth: 2.2 }),
      )?.barcode,
    ).toBe('7394376311482');

    expect(
      decoder.decodeFromImageData(
        renderModulesToImageData(ean.modules, { invert: true, moduleWidth: 2.2 }),
      )?.barcode,
    ).toBe('7394376311482');

    expect(
      decoder.decodeFromImageData(
        renderModulesToImageData(ean.modules, { shadowGradient: true, moduleWidth: 2.2 }),
      )?.barcode,
    ).toBe('7394376311482');
  });

  it('rejects partial/clipped barcodes missing quiet zones and rejects periodic stripe noise', () => {
    const c128 = BarcodeSvgGenerator.encodeBarcode('NATIONWIDEBARCODE')!;
    const clippedModules = c128.modules.slice(0, Math.floor(c128.modules.length * 0.72));
    const clippedC128 = renderModulesToImageData(clippedModules, {
      moduleWidth: 2.2,
      quietLeft: 10,
      quietRight: 0,
    });
    expect(decoder.decodeFromImageData(clippedC128)).toBeNull();

    const ean = BarcodeSvgGenerator.encodeBarcode('7394376311482')!;
    const clipped = renderModulesToImageData(ean.modules, {
      quietModules: 0,
      moduleWidth: 2.2,
    });
    expect(decoder.decodeFromImageData(clipped)).toBeNull();

    // Dense repeating stripe noise (blinds / text / grating) should not hallucinate a barcode
    let noiseModules = '';
    for (let i = 0; i < 160; i++) {
      noiseModules += i % 3 === 0 ? '110' : '101';
    }
    const noiseImg = renderModulesToImageData(noiseModules, { moduleWidth: 2.0 });
    expect(decoder.decodeFromImageData(noiseImg)).toBeNull();
  });

  it('decodes ink-spread / defocused EAN-13 bars and supports fastMode metadata', () => {
    const ean = BarcodeSvgGenerator.encodeBarcode('7394376311482')!;
    const img = renderModulesToImageData(ean.modules, { moduleWidth: 3 });

    // Simulate camera defocus / ink spread by widening dark bars into adjacent right space pixel
    const blurred = new Uint8ClampedArray(img.data);
    for (let y = 0; y < img.height; y++) {
      for (let x = 1; x < img.width - 1; x++) {
        const idx = (y * img.width + x) * 4;
        const prevIdx = (y * img.width + (x - 1)) * 4;
        if (img.data[prevIdx] < 100 && img.data[idx] > 200) {
          blurred[idx] = 80;
          blurred[idx + 1] = 80;
          blurred[idx + 2] = 80;
        }
      }
    }

    const res = decoder.decodeWithMeta(
      { width: img.width, height: img.height, data: blurred },
      { fastMode: true },
    );
    expect(res).not.toBeNull();
    expect(res.barcode).toBe('7394376311482');
    expect(res.gs1Valid).toBe(true);
    expect(res.votes).toBeGreaterThanOrEqual(2);
  });

  it('enforces multi-frame temporal consensus for bars and OCR in createConsensusTracker', () => {
    const tracker = decoder.createConsensusTracker({ barWindowMs: 2000, ocrWindowMs: 4000 });

    // 1. Single noisy low-vote bar read does not lock immediately
    const bar1 = tracker.push(
      { barcode: '7394376311482', gs1Valid: true, isOcr: false, votes: 2, avgErr: 0.14 },
      1000,
    );
    expect(bar1.shouldLock).toBe(false);

    // 2. Second matching read within window locks
    const bar2 = tracker.push(
      { barcode: '7394376311482', gs1Valid: true, isOcr: false, votes: 2, avgErr: 0.12 },
      1250,
    );
    expect(bar2.shouldLock).toBe(true);

    // 3. Crisp >=4-scanline GS1 EAN-13 locks immediately
    tracker.reset();
    const crisp = tracker.push(
      { barcode: '5449000000996', gs1Valid: true, isOcr: false, votes: 5, avgErr: 0.05 },
      2000,
    );
    expect(crisp.shouldLock).toBe(true);

    // 4. OCR requires 2 consistent GS1 reads and never auto-locks on non-GS1
    tracker.reset();
    expect(
      tracker.push({ barcode: '089470001382', gs1Valid: false, isOcr: true }, 3000).shouldLock,
    ).toBe(false);
    expect(
      tracker.push({ barcode: '089470001382', gs1Valid: false, isOcr: true }, 3800).shouldLock,
    ).toBe(false);

    expect(
      tracker.push({ barcode: '7394376311482', gs1Valid: true, isOcr: true }, 4000).shouldLock,
    ).toBe(false);
    // Expired after window (>4000ms) -> still does not lock
    expect(
      tracker.push({ barcode: '7394376311482', gs1Valid: true, isOcr: true }, 9000).shouldLock,
    ).toBe(false);
    // Confirmed within window -> locks
    expect(
      tracker.push({ barcode: '7394376311482', gs1Valid: true, isOcr: true }, 10200).shouldLock,
    ).toBe(true);
  });

  it('client extractBarcodeCandidates filters dates and nutrition columns safely', () => {
    const ocr = 'BEST BEFORE 12/08/2026\n100 0 25 12 340 18 5\n7 394376 311482';
    const candidates = decoder.extractBarcodeCandidates(ocr);
    expect(candidates.length).toBe(1);
    expect(candidates[0].barcode).toBe('7394376311482');
    expect(candidates[0].gs1Valid).toBe(true);
  });
});
