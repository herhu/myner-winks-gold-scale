import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import type { WeightTier } from '../engine/catalog';
import { inferTierFromQuantity, lookupBarcodeOpenFoodFacts } from './barcodeLookup';
import { scanReceiptWithVision } from './visionReceipt';

export interface ExtractedPhotoInfo {
  barcode?: string;
  name?: string;
  brand?: string;
  sizeLabel?: string;
  tier?: WeightTier;
  storeName?: string;
  unitPrice?: string;
  totalPrice?: string;
  source: 'barcode-off' | 'barcode-raw' | 'vision' | 'ocr' | 'none';
  rawSnippet?: string;
}

// Reuse a single pre-warmed Tesseract worker so each part scans in <1s
let sharedWorkerPromise: Promise<import('tesseract.js').Worker> | null = null;

export function warmOcrWorker(): void {
  if (sharedWorkerPromise) return;
  sharedWorkerPromise = import('tesseract.js').then(({ createWorker }) => createWorker('eng'));
}

/**
 * Downscales to ~1400px max dimension and applies percentile auto-levels
 * grayscale normalization (5th–95th percentile stretch) so thermal receipts
 * and labels have crisp contrast without salt-and-pepper webcam noise.
 */
function createFastOcrCanvas(sourceCanvas: HTMLCanvasElement): HTMLCanvasElement {
  const maxDim = 1400;
  const scale = Math.min(1, maxDim / Math.max(sourceCanvas.width, sourceCanvas.height));
  const w = Math.max(1, Math.round(sourceCanvas.width * scale));
  const h = Math.max(1, Math.round(sourceCanvas.height * scale));

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  if (!ctx) return sourceCanvas;

  ctx.drawImage(sourceCanvas, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const n = w * h;
  const gray = new Uint8Array(n);
  const hist = new Int32Array(256);

  for (let i = 0; i < n; i++) {
    const idx = i * 4;
    const g = Math.round(d[idx] * 0.299 + d[idx + 1] * 0.587 + d[idx + 2] * 0.114);
    gray[i] = g;
    hist[g]++;
  }

  let lo = 0;
  let hi = 255;
  const loCut = Math.floor(n * 0.03);
  const hiCut = Math.floor(n * 0.96);
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= loCut) {
      lo = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= hiCut) {
      hi = v;
      break;
    }
  }
  const span = Math.max(20, hi - lo);

  for (let i = 0; i < n; i++) {
    const stretched = Math.max(0, Math.min(255, Math.round(((gray[i] - lo) / span) * 255)));
    const idx = i * 4;
    d[idx] = stretched;
    d[idx + 1] = stretched;
    d[idx + 2] = stretched;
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
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);

  const reader = new BrowserMultiFormatReader(hints);
  for (const candidate of [canvas, createFastOcrCanvas(canvas)]) {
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
  const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/[^a-zA-Z0-9À-ÿ€$£&'.,\-/#% ]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2 && /[a-zA-Z0-9À-ÿ]/.test(l));

  if (lines.length === 0) return {};

  const sizeMatch = rawText.match(/(\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|oz|lb)\b)/i);
  const sizeLabel = sizeMatch ? sizeMatch[1].replace(/\s+/g, '').replace(',', '.') : undefined;
  const tier = sizeLabel ? inferTierFromQuantity(sizeLabel) : undefined;

  const buyerStartRe = /\b(vevo|buyer|customer|client|bill\s*to|szamlazasi)\b/i;
  const companyEntityRe = /\b(gmbh|co\.?\s*kg|&\s*co|&\s*ld|kft|zrt|nyrt|ltd|llc|inc|s\.?r\.?l\.?|eckstein|union\s*tank|nion\s*tank)\b/i;
  const metaSkipRe = /\b(receipt|invoice|ticket|fecha|date|time|tel|vat|iva|nif|cif|adoszam|bizonylat|nem\s*adougyi|uzemanyag|ertekesitesi|cikkszam|megnevezes|ertek|afa|penztaros|ellenorzo|nav\b|kartya|rendszam|eng\.?\s*kod|kutoszlop|vasarlas|atvetelere|szamla|utolag|kerjuk|total|subtotal|osszeg|0sszeg|vegosszeg|fizetendo|cash|card|visa|mastercard)\b/i;
  const addressRe = /\b(utca|u\.|ut\b|ter\b|street|str\.|avenue|ave|road|rd|blvd|budapest|kleinostheim)\b|^\d{4,5}\s+[A-ZÀ-Ÿ]/i;
  const knownStoreRe = /\b(orlen|mol\b|shell|omv|lukoil|aldi|lidl|tesco|spar|auchan|penny|rossmann|dm\b|ikea|carrefour|mercadona|walmart|target|costco|kft\.?|zrt\.?|bt\.?|s\.?r\.?l\.?|ltd\.?|inc\.?)\b/i;

  // Store name: inspect top header before any buyer ("VEVŐ:") section
  const buyerIdx = lines.findIndex((l) => buyerStartRe.test(fold(l)));
  const headerLines = buyerIdx > 0 ? lines.slice(0, buyerIdx) : lines.slice(0, 6);
  const cleanHeader = headerLines.filter((l) => {
    const f = fold(l);
    return /[a-zA-Z]{3,}/.test(f) && !metaSkipRe.test(f) && !addressRe.test(f) && !/^\d[\d\s\-/]+$/.test(f);
  });
  const storeCandidate =
    cleanHeader.find((l) => knownStoreRe.test(fold(l))) ??
    cleanHeader[0];

  // Track which lines belong to the buyer block (usually 2-4 lines after "VEVŐ:")
  const isBuyerLine = (idx: number): boolean => {
    if (buyerIdx < 0) return false;
    return idx >= buyerIdx && idx <= buyerIdx + 4;
  };

  // Price tokens: supports decimal prices (€3.49, 12,90 EUR) AND currency-tagged integers with spaces (569 Ft, 18 436 Ft, or OCR misreads Et/Fl/Pt)
  const priceTokenRe = /(?:[€$£]\s*(?:\d+[.,]\d{2}|\d{2,})|\d{1,3}(?:[\s.,]\d{3})*(?:[.,]\d{2})?\s*(?:Ft|HUF|EUR|USD|Et|Fl|Pt|[€$£])|\d+[.,]\d{2}\s*(?:[€$£]|EUR|USD|HUF|Ft)?)/i;
  const bareAmountRe = /\d{1,3}(?:[\s.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?/;
  const qtyUnitPriceRe = /(\d+(?:[.,]\d+)?)\s*(?:l|I|kg|g|ml|db|pcs|st)?\s*[xX×]\s*(\d+(?:[\s.,]\d{3})*(?:[.,]\d{1,2})?(?:\s*(?:Ft|HUF|EUR|USD|Et|Fl|Pt|[€$£]))?|[€$£]\s*\d+(?:[.,]\d{1,2})?)/i;
  const totalLabelRe = /(?:total|summe|importe|amount|due|pagar|[o0gqbcd]?ssze[g68]|vegosszeg|fizetendo|grand\s*total)/i;

  const normCurrency = (p: string) => p.replace(/\s+/g, ' ').replace(/\b(?:Et|Fl|Pt)\b/i, 'Ft').trim();
  const parseNumeric = (p: string) => {
    const cleaned = p.replace(/[^0-9.,]/g, '');
    if (!cleaned) return 0;
    // Handle decimal comma/dot at end (e.g. 12,90 or 8.99) vs thousands separator (18 436 or 18.436)
    if (/[.,]\d{2}$/.test(cleaned)) {
      return parseFloat(cleaned.replace(/[.,](?=\d{3})/g, '').replace(',', '.')) || 0;
    }
    return parseFloat(cleaned.replace(/[.,]/g, '')) || 0;
  };
  const allCurrencyPrices: Array<{ raw: string; value: number }> = [];

  let totalPrice: string | undefined;
  let unitPrice: string | undefined;
  let boughtItemFromLine: string | undefined;

  const cleanItemName = (s: string) =>
    s
      .replace(/#[A-Z0-9]+#/gi, ' ')
      .replace(/\b[A-Z]\d{2}\b/g, ' ')
      .replace(priceTokenRe, ' ')
      .replace(/\b\d{1,3}(?:[\s.,]\d{3})+\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const normalizeProductName = (s: string | undefined): string | undefined => {
    if (!s) return undefined;
    const f = fold(s);
    if (/\b(efecta\s*95|evo\s*95|euro\s*95|95\s*e10|benzin|unleaded|petrol)\b/i.test(f)) {
      return `Gasoline (${s.trim()})`;
    }
    if (/\b(efecta\s*diesel|evo\s*diesel|gazolaj|diesel)\b/i.test(f)) {
      return `Diesel (${s.trim()})`;
    }
    return s;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const f = fold(line);
    if (isBuyerLine(i) || addressRe.test(f)) continue;

    if (totalLabelRe.test(f)) {
      const afterTotal = line.replace(totalLabelRe, '');
      const pm = afterTotal.match(priceTokenRe) ?? afterTotal.match(bareAmountRe);
      if (pm) {
        const val = normCurrency(pm[0]);
        totalPrice = /^\d[\d\s.,]*$/.test(val) && !/[.,]\d{2}$/.test(val) ? `${val} Ft` : val;
      }
      continue;
    }

    const qm = line.match(qtyUnitPriceRe);
    if (qm) {
      if (!unitPrice) {
        const val = normCurrency(qm[2]);
        unitPrice = /^\d[\d\s.,]*$/.test(val) && !/[.,]\d{2}$/.test(val) ? `${val} Ft` : val;
      }
      const inlineItem = cleanItemName(line.replace(qm[0], '').replace(/^\d+\s+/, ''));
      if (inlineItem.length >= 3 && /[a-zA-ZÀ-ÿ]{2,}/.test(inlineItem) && !companyEntityRe.test(fold(inlineItem))) {
        boughtItemFromLine = inlineItem.slice(0, 36);
      } else if (i + 1 < lines.length && !metaSkipRe.test(fold(lines[i + 1])) && !companyEntityRe.test(fold(lines[i + 1]))) {
        const nextItem = cleanItemName(lines[i + 1]);
        if (nextItem.length >= 3 && /[a-zA-ZÀ-ÿ]{2,}/.test(nextItem)) {
          boughtItemFromLine = nextItem.slice(0, 36);
        }
      }
      continue;
    }

    const pm = line.match(priceTokenRe);
    if (!pm) continue;
    const normPm = normCurrency(pm[0]);
    allCurrencyPrices.push({ raw: normPm, value: parseNumeric(normPm) });
    if (!unitPrice && !metaSkipRe.test(f) && !/\b(tax|iva|vat|change|cambio|subtotal)\b/i.test(f)) {
      unitPrice = normPm;
      const cleanedItem = cleanItemName(line.replace(/\b\d+\s*[xX×]\b/, ''));
      if (cleanedItem.length >= 3 && /[a-zA-ZÀ-ÿ]{2,}/.test(cleanedItem) && !companyEntityRe.test(fold(cleanedItem))) {
        boughtItemFromLine = cleanedItem.slice(0, 36);
      }
    }
  }

  // Fallback for totalPrice: pick the largest explicit currency amount if no total keyword was legible
  if (!totalPrice && allCurrencyPrices.length > 0) {
    const largest = [...allCurrencyPrices].sort((a, b) => b.value - a.value)[0];
    if (largest && largest.value > 0 && largest.raw !== unitPrice) {
      totalPrice = largest.raw;
    }
  }
  // Fallback for Hungarian/EU line total like "EFECTA 95 #NB# 18 436 C00"
  if (!totalPrice && unitPrice) {
    const unitCur = (unitPrice.match(/(?:Ft|HUF|EUR|USD|[€$£])/i) ?? [''])[0];
    const unitVal = parseNumeric(unitPrice);
    for (let i = 0; i < lines.length; i++) {
      if (isBuyerLine(i) || addressRe.test(fold(lines[i]))) continue;
      const m = lines[i].match(/\b(\d{1,3}(?:\s\d{3})+)\b/);
      if (m) {
        const v = parseNumeric(m[1]);
        if (v > unitVal) {
          totalPrice = unitCur ? `${m[1]} ${unitCur}` : m[1];
          break;
        }
      }
    }
  }

  const scored = lines
    .map((line, idx) => ({ line, idx, f: fold(line) }))
    .filter(({ idx, f }) => {
      if (isBuyerLine(idx)) return false;
      if (storeCandidate && lines[idx] === storeCandidate) return false;
      if (metaSkipRe.test(f) || addressRe.test(f) || companyEntityRe.test(f)) return false;
      if (/^\[.*\]$/.test(f)) return false;
      return /[a-zA-Z]{2,}/.test(f);
    })
    .map(({ line }) => {
      const cleaned = cleanItemName(line);
      const alphaCount = (cleaned.match(/[a-zA-ZÀ-ÿ]/g) ?? []).length;
      const digitCount = (cleaned.match(/\d/g) ?? []).length;
      const wordCount = cleaned.split(' ').filter(Boolean).length;
      const score = alphaCount * 2 - digitCount * 1.5 - (wordCount > 5 ? (wordCount - 5) * 4 : 0);
      return { line: cleaned, score };
    })
    .filter((x) => x.line.length >= 3)
    .sort((a, b) => b.score - a.score);

  const name = normalizeProductName(boughtItemFromLine ?? scored[0]?.line.slice(0, 36));
  return {
    name,
    sizeLabel,
    tier,
    storeName: storeCandidate?.slice(0, 32),
    unitPrice,
    totalPrice,
  };
}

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

  // Prefer Vision AI (Gemini Flash-Lite) when configured, falling back to local Tesseract OCR
  const visionInfo = await scanReceiptWithVision(highResCanvas);
  if (visionInfo && visionInfo.source === 'vision') {
    return visionInfo;
  }

  try {
    warmOcrWorker();
    const worker = await sharedWorkerPromise!;
    const fastCanvas = createFastOcrCanvas(highResCanvas);
    const result = await worker.recognize(fastCanvas);
    const rawText = result?.data?.text ?? '';
    const confidence = result?.data?.confidence ?? 0;
    const parsed = parseOcrProductText(rawText);

    const hasPrice = Boolean(parsed.totalPrice || parsed.unitPrice);
    const hasMeaningfulContent =
      (hasPrice && confidence >= 25) ||
      (confidence >= 38 && Boolean(parsed.name && parsed.name.length >= 4));

    if (hasMeaningfulContent && (parsed.name || parsed.totalPrice || parsed.storeName)) {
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
    // Graceful fallback
  }

  return visionInfo?.rawSnippet
    ? { source: 'none', rawSnippet: visionInfo.rawSnippet }
    : { source: 'none' };
}
