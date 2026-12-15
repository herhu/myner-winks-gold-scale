import type { ExtractedPhotoInfo } from './imageExtractor';
import { inferTierFromQuantity } from './barcodeLookup';

export const GEMINI_KEY_STORAGE = 'myner-gemini-key-v1';
const GEMINI_MODELS = ['gemini-2.5-flash-lite', 'gemini-2.5-flash'];

export interface VisionReceiptResult {
  storeName?: string;
  productName?: string;
  unitPrice?: string;
  totalPrice?: string;
  sizeLabel?: string;
}

export function getSavedGeminiKey(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const k = localStorage.getItem(GEMINI_KEY_STORAGE)?.trim();
      if (k) return k;
    }
  } catch {
    // Ignore storage errors
  }
  const envKey = (import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_GEMINI_API_KEY;
  return envKey?.trim() ?? '';
}

export function setSavedGeminiKey(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const clean = key.trim();
    if (clean) localStorage.setItem(GEMINI_KEY_STORAGE, clean);
    else localStorage.removeItem(GEMINI_KEY_STORAGE);
  } catch {
    // Ignore storage errors
  }
}

export const RECEIPT_VISION_PROMPT = `Extract purchase details from this receipt or product photo.
Rules:
- storeName: The merchant/store name (e.g. "ORLEN HUNGARY KFT.", "Aldi"). NEVER return the buyer/customer company (e.g. under "VEVŐ:", "Buyer:", "Bill to:").
- productName: The main item or fuel bought in plain English if obvious (e.g. "Gasoline (EFECTA 95)", "Espresso Beans"). NEVER return company names or tax IDs.
- unitPrice: Price per unit/liter with currency (e.g. "569 Ft", "€3.49").
- totalPrice: Final total paid with currency (e.g. "18 436 Ft", "€12.90").
- sizeLabel: Quantity/weight/volume if shown (e.g. "32.4l", "500g").
Leave any unclear field as an empty string "".`;

export const RECEIPT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    storeName: { type: 'STRING' },
    productName: { type: 'STRING' },
    unitPrice: { type: 'STRING' },
    totalPrice: { type: 'STRING' },
    sizeLabel: { type: 'STRING' },
  },
};

function canvasToJpegBase64(canvas: HTMLCanvasElement): string {
  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
  let target = canvas;
  if (scale < 1) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(canvas.width * scale));
    c.height = Math.max(1, Math.round(canvas.height * scale));
    c.getContext('2d')?.drawImage(canvas, 0, 0, c.width, c.height);
    target = c;
  }
  const dataUrl = target.toDataURL('image/jpeg', 0.85);
  return dataUrl.split(',')[1] ?? '';
}

export function parseVisionJson(raw: string): VisionReceiptResult | null {
  try {
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const obj = JSON.parse(cleaned) as Record<string, unknown>;
    const pick = (k: string) => (typeof obj[k] === 'string' && obj[k].trim() ? obj[k].trim() : undefined);
    return {
      storeName: pick('storeName'),
      productName: pick('productName'),
      unitPrice: pick('unitPrice'),
      totalPrice: pick('totalPrice'),
      sizeLabel: pick('sizeLabel'),
    };
  } catch {
    return null;
  }
}

function toExtractedInfo(v: VisionReceiptResult): ExtractedPhotoInfo | null {
  if (!v.productName && !v.totalPrice && !v.storeName) return null;
  const tier = v.sizeLabel ? inferTierFromQuantity(v.sizeLabel) : 'moderate';
  return {
    name: v.productName,
    brand: v.storeName ?? 'Vision AI',
    sizeLabel: v.sizeLabel ?? 'Vision scan',
    tier,
    storeName: v.storeName,
    unitPrice: v.unitPrice,
    totalPrice: v.totalPrice,
    source: 'vision',
  };
}

export async function scanReceiptWithVision(
  canvas: HTMLCanvasElement,
): Promise<ExtractedPhotoInfo | null> {
  const imageBase64 = canvasToJpegBase64(canvas);
  if (!imageBase64) return null;

  const apiKey = getSavedGeminiKey();

  // 1. Direct browser call when user has configured a Gemini API key
  let lastError = '';
  if (apiKey) {
    for (const model of GEMINI_MODELS) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: RECEIPT_VISION_PROMPT },
                  { inline_data: { mime_type: 'image/jpeg', data: imageBase64 } },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
              responseSchema: RECEIPT_RESPONSE_SCHEMA,
            },
          }),
          signal: AbortSignal.timeout(15000),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
          const parsed = parseVisionJson(text);
          if (parsed) {
            const info = toExtractedInfo(parsed);
            if (info) return info;
          }
        } else {
          lastError = `Gemini HTTP ${res.status}`;
          if (res.status !== 404) break;
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Vision request failed';
      }
    }
  }

  if (lastError) {
    return { source: 'none', rawSnippet: lastError };
  }

  // 2. Optional Vercel serverless proxy (/api/scan-receipt) when deployed with GEMINI_API_KEY
  const isStaticHost =
    typeof window !== 'undefined' && /github\.io$/i.test(window.location.hostname);
  if (!apiKey && !isStaticHost) {
    try {
      const res = await fetch('/api/scan-receipt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64 }),
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const parsed = (await res.json()) as VisionReceiptResult;
        return toExtractedInfo(parsed);
      }
    } catch {
      // Expected on static hosts without backend
    }
  }

  return null;
}
