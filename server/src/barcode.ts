import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';

/**
 * Reads boarding-pass barcodes (PDF417, Aztec, QR) from an image such as a screenshot of a
 * wallet pass. Done on the server because on iOS Expo can only read QR codes from images.
 *
 * The decoder is ZXing compiled to WebAssembly. Its .wasm file is loaded from node_modules:
 * by default the library would download it from a public CDN, which we don't want on a server.
 */

const require = createRequire(import.meta.url);
let prepared = false;

function prepare() {
  if (prepared) return;
  const buf = readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm'));
  prepareZXingModule({
    overrides: { wasmBinary: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer },
  });
  prepared = true;
}

/** Largest image accepted, in bytes (a phone screenshot is usually 0.5–3 MB). */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/**
 * Texts of the barcodes found in a PNG or JPEG image, boarding passes first ("M1…", IATA BCBP).
 * Empty if none was found or the image could not be decoded (e.g. HEIC, corrupt data).
 */
export async function readBarcodesInImage(image: Uint8Array): Promise<string[]> {
  prepare();
  let results;
  try {
    results = await readBarcodes(image, {
      formats: ['PDF417', 'Aztec', 'QRCode'],
      tryHarder: true,
      tryRotate: true,
      tryInvert: true,
      tryDownscale: true,
      maxNumberOfSymbols: 4,
    });
  } catch {
    return [];
  }
  const texts = results.filter((r) => r.isValid && r.text).map((r) => r.text);
  return texts.sort((a, b) => Number(/^M\d/.test(b)) - Number(/^M\d/.test(a)));
}
