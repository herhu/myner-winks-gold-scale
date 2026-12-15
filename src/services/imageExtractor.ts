import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import type { WeightTier } from '../engine/catalog';
import { lookupBarcodeOpenFoodFacts } from './barcodeLookup';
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
  source: 'barcode-off' | 'barcode-raw' | 'vision' | 'none';
  rawSnippet?: string;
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
  try {
    const res = reader.decodeFromCanvas(canvas);
    const text = res?.getText()?.trim();
    if (text) return text;
  } catch {
    // No barcode in frame
  }
  return null;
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

  const visionInfo = await scanReceiptWithVision(highResCanvas);
  if (visionInfo && visionInfo.source === 'vision') {
    return visionInfo;
  }

  return { source: 'none' };
}
