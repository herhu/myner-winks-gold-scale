import type { WeightTier } from '../engine/catalog';

export interface BarcodeProductMatch {
  barcode: string;
  name: string;
  brand: string;
  sizeLabel: string;
  tier: WeightTier;
  remoteImageUrl?: string;
}

export function inferTierFromQuantity(quantityText?: string, numericQty?: number): WeightTier {
  if (typeof numericQty === 'number' && Number.isFinite(numericQty) && numericQty > 0) {
    if (numericQty <= 360) return 'light';
    if (numericQty <= 850) return 'moderate';
    return 'hefty';
  }
  if (!quantityText) return 'moderate';
  const lower = quantityText.toLowerCase();
  const match = lower.match(/(\d+(?:[.,]\d+)?)\s*(kg|l|g|ml|oz|lb)/);
  if (!match) return 'moderate';

  const val = Number.parseFloat(match[1].replace(',', '.'));
  const unit = match[2];
  let grams = val;
  if (unit === 'kg' || unit === 'l') grams = val * 1000;
  else if (unit === 'oz') grams = val * 28.35;
  else if (unit === 'lb') grams = val * 453.6;

  if (grams <= 360) return 'light';
  if (grams <= 850) return 'moderate';
  return 'hefty';
}

/**
 * Queries the free Open Food Facts API v2 (no API key needed) to enrich
 * a real scanned EAN/UPC barcode with actual product name, brand & weight.
 */
export async function lookupBarcodeOpenFoodFacts(
  barcode: string,
): Promise<BarcodeProductMatch | null> {
  const clean = barcode.replace(/[^0-9]/g, '');
  if (clean.length < 6) return null;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 3500);

  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(clean)}.json?fields=product_name,brands,quantity,product_quantity,image_front_small_url`,
      { signal: controller.signal },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      status?: number;
      product?: {
        product_name?: string;
        brands?: string;
        quantity?: string;
        product_quantity?: number | string;
        image_front_small_url?: string;
      };
    };

    if (data.status !== 1 || !data.product) return null;
    const p = data.product;
    const name = p.product_name?.trim();
    if (!name) return null;

    const brand = p.brands?.split(',')[0]?.trim() || 'Scanned Item';
    const sizeLabel = p.quantity?.trim() || 'Home item';
    const numericQty =
      typeof p.product_quantity === 'number'
        ? p.product_quantity
        : Number.parseFloat(String(p.product_quantity ?? ''));

    return {
      barcode: clean,
      name,
      brand,
      sizeLabel,
      tier: inferTierFromQuantity(sizeLabel, Number.isFinite(numericQty) ? numericQty : undefined),
      remoteImageUrl: p.image_front_small_url,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}
