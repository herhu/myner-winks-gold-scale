import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import type { WeightTier } from '../engine/catalog';
import { inferTierFromQuantity, lookupBarcodeOpenFoodFacts } from './barcodeLookup';

export interface ExtractedPhotoInfo {
  barcode?: string;
  name?: string;
  brand?: string;
  sizeLabel?: string;
  tier?: WeightTier;
  storeName?: string;
  unitPrice?: string;
  totalPrice?: string;
  source: 'barcode-off' | 'barcode-raw' | 'ocr' | 'none';
  rawSnippet?: string;
}

/**
 * Enhances grayscale contrast on a canvas so desktop fixed-focus webcams
 * have a much better chance of decoding barcodes & package labels.
 */
function createHighContrastCanvas(sourceCanvas: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = sourceCanvas.width;
  out.height = sourceCanvas.height;
  const ctx = out.getContext('2d');
  if (!ctx) return sourceCanvas;

  ctx.drawImage(sourceCanvas, 0, 0);
  const img = ctx.getImageData(0, 0, out.width, out.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const gray = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    // Gentle S-curve contrast boost
    const boosted = Math.max(0, Math.min(255, (gray - 128) * 1.45 + 128));
    d[i] = boosted;
    d[i + 1] = boosted;
    d[i + 2] = boosted;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

async function tryDecodeBarcodeFromCanvas(canvas: HTMLCanvasElement): Promise<string | null> {
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.QR_CODE,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);

  const reader = new BrowserMultiFormatReader(hints);
  for (const candidate of [canvas, createHighContrastCanvas(canvas)]) {
    try {
      const res = reader.decodeFromCanvas(candidate);
      const text = res?.getText()?.trim();
      if (text) return text;
    } catch {
      // Try next pass
    }
  }
  return null;
}

export function parseOcrProductText(rawText: string): {
  name?: string;
  sizeLabel?: string;
  tier?: WeightTier;
  storeName?: string;
  unitPrice?: string;
  totalPrice?: string;
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/[^a-zA-Z0-9À-ÿ€$£&'.,\-/% ]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 3 && /[a-zA-ZÀ-ÿ]{2,}/.test(l));

  if (lines.length === 0) return {};

  // Look for pack size anywhere in text (e.g. 500g, 1L, 750ml, 12 oz)
  const sizeMatch = rawText.match(/(\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|oz|lb)\b)/i);
  const sizeLabel = sizeMatch ? sizeMatch[1].replace(/\s+/g, '') : undefined;
  const tier = sizeLabel ? inferTierFromQuantity(sizeLabel) : undefined;

  // Detect store ("where") from top receipt header lines (excluding noise like receipt/tax/date)
  const storeSkipRe = /\b(receipt|invoice|ticket|fecha|date|time|tel|vat|iva|nif|cif|total|subtotal|cash|card|visa)\b/i;
  const storeCandidate = lines.slice(0, 4).find((l) => !storeSkipRe.test(l) && !/^\d+$/.test(l));

  // Detect total price (lines with TOTAL / SUMME / IMPORTE / AMOUNT + currency/decimal)
  const priceTokenRe = /(?:[€$£]\s*\d+[.,]\d{2}|\d+[.,]\d{2}\s*(?:[€$£]|EUR|USD|HUF|Ft)?)/i;
  let totalPrice: string | undefined;
  let unitPrice: string | undefined;
  let boughtItemFromLine: string | undefined;

  for (const line of lines) {
    const pm = line.match(priceTokenRe);
    if (!pm) continue;
    if (/\b(total|summe|importe|amount|due|pagar)\b/i.test(line)) {
      totalPrice = pm[0].trim();
    } else if (!unitPrice && !/\b(tax|iva|vat|change|cambio|subtotal)\b/i.test(line)) {
      unitPrice = pm[0].trim();
      const cleanedItem = line
        .replace(pm[0], '')
        .replace(/\b\d+\s*[xX×]\b/, '')
        .trim();
      if (cleanedItem.length >= 3 && /[a-zA-ZÀ-ÿ]{2,}/.test(cleanedItem)) {
        boughtItemFromLine = cleanedItem.slice(0, 36);
      }
    }
  }

  // Fallback product/headline scorer if no price-paired line was found
  const scored = lines
    .map((line) => {
      const alphaCount = (line.match(/[a-zA-ZÀ-ÿ]/g) ?? []).length;
      const digitCount = (line.match(/\d/g) ?? []).length;
      const wordCount = line.split(' ').length;
      const score = alphaCount * 2 - digitCount * 1.5 - (wordCount > 5 ? (wordCount - 5) * 4 : 0);
      return { line, score };
    })
    .sort((a, b) => b.score - a.score);

  const name = boughtItemFromLine ?? scored[0]?.line.slice(0, 36);
  return {
    name,
    sizeLabel,
    tier,
    storeName: storeCandidate?.slice(0, 32),
    unitPrice,
    totalPrice,
  };
}

/**
 * Analyzes a snapped/uploaded high-resolution product picture:
 * 1) Tries high-contrast barcode decoding + Open Food Facts lookup
 * 2) Falls back to client-side Tesseract OCR to read the label or receipt title
 */
export async function analyzeProductPicture(
  highResCanvas: HTMLCanvasElement,
): Promise<ExtractedPhotoInfo> {
  const barcode = await tryDecodeBarcodeFromCanvas(highResCanvas);
  if (barcode) {
    const match = await lookupBarcodeOpenFoodFacts(barcode);
    if (match) {
      return {
        barcode,
        name: match.name,
        brand: match.brand,
        sizeLabel: match.sizeLabel,
        tier: match.tier,
        source: 'barcode-off',
      };
    }
    return {
      barcode,
      name: `Product #${barcode.slice(-5)}`,
      brand: 'Barcode Verified',
      sizeLabel: `Code ${barcode}`,
      tier: 'moderate',
      source: 'barcode-raw',
    };
  }

  try {
    const { recognize } = await import('tesseract.js');
    const enhanced = createHighContrastCanvas(highResCanvas);
    const result = await recognize(enhanced, 'eng');
    const rawText = result?.data?.text ?? '';
    const parsed = parseOcrProductText(rawText);

    if (parsed.name) {
      return {
        name: parsed.name,
        brand: parsed.storeName ?? 'Label / Receipt OCR',
        sizeLabel: parsed.sizeLabel ?? 'Scanned photo',
        tier: parsed.tier ?? 'moderate',
        storeName: parsed.storeName,
        unitPrice: parsed.unitPrice,
        totalPrice: parsed.totalPrice,
        source: 'ocr',
        rawSnippet: rawText.trim().slice(0, 140),
      };
    }
  } catch {
    // OCR unavailable or offline — graceful fallback
  }

  return { source: 'none' };
}
