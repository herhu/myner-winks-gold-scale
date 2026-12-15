const GEMINI_MODEL = 'gemini-2.5-flash-lite';

export default async function handler(
  req: { method?: string; body?: { imageBase64?: string } },
  res: { status: (code: number) => { json: (body: unknown) => void } },
) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const apiKey = process.env.GEMINI_API_KEY;
  const imageBase64 = req.body?.imageBase64;
  if (!apiKey || !imageBase64) {
    return res.status(400).json({ error: 'Missing GEMINI_API_KEY or imageBase64' });
  }

  const prompt = `Extract purchase details from this receipt or product photo as JSON:
- storeName: merchant/store name (NEVER buyer/customer under VEVŐ/Buyer).
- productName: main item or fuel bought (e.g. "Gasoline (EFECTA 95)").
- unitPrice: unit price with currency (e.g. "569 Ft").
- totalPrice: total paid with currency (e.g. "18 436 Ft").
- sizeLabel: quantity/weight/volume if shown (e.g. "32.4l").
Use "" for unclear fields.`;

  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inline_data: { mime_type: 'image/jpeg', data: imageBase64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        }),
      },
    );
    if (!r.ok) return res.status(502).json({ error: `Gemini HTTP ${r.status}` });
    const data = (await r.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
    return res.status(200).json(JSON.parse(text));
  } catch (e) {
    return res.status(500).json({ error: e instanceof Error ? e.message : 'Vision scan failed' });
  }
}
