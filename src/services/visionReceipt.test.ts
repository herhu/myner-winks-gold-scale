import { describe, expect, it } from 'vitest';
import { parseVisionJson } from './visionReceipt';

describe('visionReceipt', () => {
  it('parses structured JSON from Gemini Flash-Lite response', () => {
    const raw = `\`\`\`json
    {
      "storeName": "ORLEN HUNGARY KFT.",
      "productName": "Gasoline (EFECTA 95)",
      "unitPrice": "569 Ft",
      "totalPrice": "18 436 Ft",
      "sizeLabel": "32.4l"
    }
    \`\`\``;
    expect(parseVisionJson(raw)).toEqual({
      storeName: 'ORLEN HUNGARY KFT.',
      productName: 'Gasoline (EFECTA 95)',
      unitPrice: '569 Ft',
      totalPrice: '18 436 Ft',
      sizeLabel: '32.4l',
    });
  });

  it('returns null on invalid JSON', () => {
    expect(parseVisionJson('not json')).toBeNull();
  });
});
