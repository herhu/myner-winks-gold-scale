import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { createCustomScannedProduct, type HomeProduct, type WeightTier } from '../engine/catalog';
import { analyzeProductPicture, warmOcrWorker } from '../services/imageExtractor';

interface CameraScannerViewProps {
  onScanned: (product: HomeProduct) => void;
  onCancel: () => void;
}

function readFileFrames(file: File): Promise<{
  thumbDataUrl: string | undefined;
  highResCanvas: HTMLCanvasElement | null;
}> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1400;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const hiW = Math.round(img.width * scale);
        const hiH = Math.round(img.height * scale);
        const highResCanvas = document.createElement('canvas');
        highResCanvas.width = hiW;
        highResCanvas.height = hiH;
        const hiCtx = highResCanvas.getContext('2d');
        hiCtx?.drawImage(img, 0, 0, hiW, hiH);

        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        const thumbCanvas = document.createElement('canvas');
        thumbCanvas.width = 240;
        thumbCanvas.height = 240;
        const tCtx = thumbCanvas.getContext('2d');
        tCtx?.drawImage(img, sx, sy, side, side, 0, 0, 240, 240);

        resolve({
          thumbDataUrl: thumbCanvas.toDataURL('image/jpeg', 0.84),
          highResCanvas,
        });
      };
      img.onerror = () => resolve({ thumbDataUrl: undefined, highResCanvas: null });
      img.src = String(reader.result);
    };
    reader.onerror = () => resolve({ thumbDataUrl: undefined, highResCanvas: null });
    reader.readAsDataURL(file);
  });
}

export function CameraScannerView({ onScanned, onCancel }: CameraScannerViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>(
    'Upload a clear receipt or product photo to read store, item & price.',
  );

  // Quick confirm state after upload
  const [capturedParts, setCapturedParts] = useState<string[]>([]);
  const [draftName, setDraftName] = useState<string>('');
  const [draftBrand, setDraftBrand] = useState<string>('');
  const [draftSize, setDraftSize] = useState<string>('');
  const [draftBarcode, setDraftBarcode] = useState<string>('');
  const [draftStore, setDraftStore] = useState<string>('');
  const [draftUnitPrice, setDraftUnitPrice] = useState<string>('');
  const [draftTotalPrice, setDraftTotalPrice] = useState<string>('');
  const [draftTier, setDraftTier] = useState<WeightTier>('moderate');
  const [capturedReady, setCapturedReady] = useState<boolean>(false);

  const capturedPhoto = capturedParts[0];

  useEffect(() => {
    warmOcrWorker();
  }, []);

  const runPictureAnalysis = useCallback(
    async (highResCanvas: HTMLCanvasElement | null, fallbackName: string, partNum: number) => {
      if (!highResCanvas) return;
      setIsAnalyzing(true);
      setStatusMessage(`Reading Part ${partNum}…`);
      const info = await analyzeProductPicture(highResCanvas);
      setIsAnalyzing(false);

      if (info.source === 'vision' || info.source === 'ocr') {
        setDraftBarcode((prev) =>
          prev === 'PHOTO' || !prev
            ? info.source === 'vision'
              ? 'VISION AI'
              : 'OCR SCAN'
            : prev,
        );
        if (info.name) {
          setDraftName((prev) =>
            prev === 'My Home Item' || prev === fallbackName || !prev ? info.name! : prev,
          );
        }
        if (info.storeName) {
          setDraftStore((prev) => prev || info.storeName!);
        }
        if (info.unitPrice) {
          setDraftUnitPrice((prev) => prev || info.unitPrice!);
        }
        if (info.totalPrice) {
          setDraftTotalPrice((prev) => prev || info.totalPrice!);
        }
        if (info.tier) setDraftTier(info.tier);
        setStatusMessage(
          `Part ${partNum} read! Add another photo (e.g. bottom total) or continue.`,
        );
      } else {
        setStatusMessage(
          `Photo ${partNum} added! Review or edit details below, then continue.`,
        );
      }
    },
    [],
  );

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    soundEngine.playScanBeep();
    const { thumbDataUrl, highResCanvas } = await readFileFrames(file);

    const fallback = file.name.replace(/\.[^.]+$/, '').slice(0, 26) || 'My Home Item';
    const nextPartNum = capturedParts.length + 1;
    if (thumbDataUrl) {
      setCapturedParts((prev) => [...prev, thumbDataUrl]);
    }
    if (nextPartNum === 1) {
      setDraftName(fallback);
      setDraftBrand('Uploaded Photo');
      setDraftSize('Real item');
      setDraftBarcode('PHOTO');
      setDraftTier('moderate');
    } else {
      setDraftSize(`${nextPartNum}-part scan`);
    }
    setCapturedReady(true);

    void runPictureAnalysis(highResCanvas, fallback, nextPartNum);
  };

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    soundEngine.playWoodTap();
    onScanned(
      createCustomScannedProduct({
        name: draftName || 'My Home Item',
        brand: draftBrand || 'Scanned at Home',
        sizeLabel: draftSize || 'Real scan',
        barcode: draftBarcode || 'PHOTO',
        tier: draftTier,
        photoDataUrl: capturedPhoto,
        storeName: draftStore,
        unitPrice: draftUnitPrice,
        totalPrice: draftTotalPrice,
      }),
    );
  };

  return (
    <section className="camera-screen" aria-label="Receipt Photo Upload">
      <div className="camera-top-bar">
        <button
          type="button"
          className="inspector-mini-btn"
          onClick={() => {
            soundEngine.playWoodTap();
            onCancel();
          }}
        >
          ← Back
        </button>
        <span className="camera-top-title">Upload Receipt</span>
        <span style={{ width: 52 }} aria-hidden="true" />
      </div>

      {!capturedReady ? (
        <div className="camera-confirm-card" style={{ alignItems: 'center', textAlign: 'center', padding: '24px 16px' }}>
          <div style={{ fontSize: 42, lineHeight: 1 }} aria-hidden="true">
            🧾
          </div>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 16, color: 'var(--ink)' }}>
            Upload a Receipt or Product Photo
          </div>
          <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45, color: 'var(--oak-dark)' }}>
            Choose a photo from your device (or take one on mobile). We’ll read the store, item, and
            prices automatically.
          </p>
          <button
            type="button"
            className="myner-btn"
            style={{ width: '100%', marginTop: 4 }}
            onClick={() => {
              soundEngine.playWoodTap();
              fileInputRef.current?.click();
            }}
          >
            📸 Choose Receipt Photo
          </button>
        </div>
      ) : (
        <form className="camera-confirm-card" onSubmit={handleConfirm}>
          <div className="camera-preview-row">
            {capturedPhoto && (
              <img
                src={capturedPhoto}
                alt="Uploaded receipt"
                className="camera-preview-thumb"
              />
            )}
            <div style={{ flex: 1 }}>
              <div className="activity-kicker" style={{ color: 'var(--oak-light)' }}>
                {draftBarcode} · {capturedParts.length} {capturedParts.length === 1 ? 'PART' : 'PARTS'} · {draftTier.toUpperCase()}
              </div>
              <div style={{ fontSize: 12, fontWeight: 700, lineHeight: 1.3 }}>
                {isAnalyzing ? '⚡ Reading text in background (you can already edit/continue)…' : statusMessage}
              </div>
            </div>
          </div>

          {capturedParts.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {capturedParts.map((src, idx) => (
                <img
                  key={`${idx}-${src.slice(-12)}`}
                  src={src}
                  alt={`Receipt part ${idx + 1}`}
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 7,
                    border: '2px solid var(--ink)',
                    objectFit: 'cover',
                  }}
                />
              ))}
              <button
                type="button"
                className="inspector-mini-btn"
                onClick={() => {
                  soundEngine.playWoodTap();
                  fileInputRef.current?.click();
                }}
              >
                + Add Next Part
              </button>
            </div>
          )}

          <label className="camera-field">
            <span>What you bought (Product name)</span>
            <input
              type="text"
              className="seed-input"
              value={draftName}
              maxLength={44}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder="e.g. Espresso Beans"
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.35fr) minmax(0, 1fr) minmax(0, 1fr)', gap: 6 }}>
            <label className="camera-field">
              <span>Where (Store)</span>
              <input
                type="text"
                className="seed-input"
                value={draftStore}
                maxLength={28}
                onChange={(e) => setDraftStore(e.target.value)}
                placeholder="e.g. Aldi"
              />
            </label>
            <label className="camera-field">
              <span>Unit price</span>
              <input
                type="text"
                className="seed-input"
                value={draftUnitPrice}
                maxLength={14}
                onChange={(e) => setDraftUnitPrice(e.target.value)}
                placeholder="€3.49"
              />
            </label>
            <label className="camera-field">
              <span>Total</span>
              <input
                type="text"
                className="seed-input"
                value={draftTotalPrice}
                maxLength={14}
                onChange={(e) => setDraftTotalPrice(e.target.value)}
                placeholder="€12.90"
              />
            </label>
          </div>

          <button type="submit" className="myner-btn">
            Review with Miss Kiss →
          </button>
        </form>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleUploadPhoto}
      />
    </section>
  );
}
