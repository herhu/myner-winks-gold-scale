import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { createCustomScannedProduct, type HomeProduct, type WeightTier } from '../engine/catalog';
import { lookupBarcodeOpenFoodFacts } from '../services/barcodeLookup';
import { analyzeProductPicture, warmOcrWorker } from '../services/imageExtractor';
import { getSavedGeminiKey, setSavedGeminiKey } from '../services/visionReceipt';

interface CameraScannerViewProps {
  onScanned: (product: HomeProduct) => void;
  onCancel: () => void;
}

function captureFrames(
  video: HTMLVideoElement,
  cropReceipt = false,
): {
  thumbDataUrl: string | undefined;
  highResCanvas: HTMLCanvasElement | null;
} {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return { thumbDataUrl: undefined, highResCanvas: null };

  // Account for CSS object-fit: cover so crop matches what user sees in the viewport
  const cw = video.clientWidth || vw;
  const ch = video.clientHeight || vh;
  const videoAR = vw / vh;
  const boxAR = cw / ch;
  let visX = 0;
  let visY = 0;
  let visW = vw;
  let visH = vh;
  if (videoAR > boxAR) {
    visW = Math.round(vh * boxAR);
    visX = Math.round((vw - visW) / 2);
  } else if (videoAR < boxAR) {
    visH = Math.round(vw / boxAR);
    visY = Math.round((vh - visH) / 2);
  }

  // Crop to centered receipt reticle (inset: 7% 16%) when receipt guide is active
  const rx = cropReceipt ? visX + Math.round(visW * 0.14) : visX;
  const ry = cropReceipt ? visY + Math.round(visH * 0.06) : visY;
  const rw = cropReceipt ? Math.round(visW * 0.72) : visW;
  const rh = cropReceipt ? Math.round(visH * 0.88) : visH;

  // Upscale 720p webcam crops to >= 1200px height for sharper Tesseract OCR
  const minH = 1200;
  const upScale = rh < minH ? minH / rh : 1;
  const outW = Math.round(rw * upScale);
  const outH = Math.round(rh * upScale);

  const highResCanvas = document.createElement('canvas');
  highResCanvas.width = outW;
  highResCanvas.height = outH;
  const hiCtx = highResCanvas.getContext('2d');
  if (hiCtx) {
    hiCtx.imageSmoothingEnabled = true;
    hiCtx.imageSmoothingQuality = 'high';
    hiCtx.drawImage(video, rx, ry, rw, rh, 0, 0, outW, outH);
  }

  // Crisp square thumbnail for Mr. Winks' brass pan
  const side = Math.min(rw, rh);
  const sx = rx + (rw - side) / 2;
  const sy = ry + (rh - side) / 2;
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = 240;
  thumbCanvas.height = 240;
  const tCtx = thumbCanvas.getContext('2d');
  if (!tCtx) return { thumbDataUrl: undefined, highResCanvas };
  tCtx.drawImage(video, sx, sy, side, side, 0, 0, 240, 240);

  return {
    thumbDataUrl: thumbCanvas.toDataURL('image/jpeg', 0.84),
    highResCanvas,
  };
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
        const maxDim = 1280;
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
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lookingUpRef = useRef(false);

  const [cameraState, setCameraState] = useState<'starting' | 'ready' | 'error'>('starting');
  const [errorText, setErrorText] = useState<string>('');
  const [autoScan, setAutoScan] = useState<boolean>(false);
  const [receiptGuide, setReceiptGuide] = useState<boolean>(true);
  const [hasVisionKey, setHasVisionKey] = useState<boolean>(() => Boolean(getSavedGeminiKey()));
  const [holdProgress, setHoldProgress] = useState<number>(0);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>(
    'Center receipt or product in frame, then tap Snap & Read Picture (barcodes auto-detect!).',
  );

  // Quick confirm state after capture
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

  const stopCamera = useCallback(() => {
    if (controlsRef.current) {
      try {
        controlsRef.current.stop();
      } catch {
        // Ignore stop errors if already released
      }
      controlsRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  }, []);

  const runPictureAnalysis = useCallback(
    async (highResCanvas: HTMLCanvasElement | null, fallbackName: string, partNum: number) => {
      if (!highResCanvas) return;
      setIsAnalyzing(true);
      setStatusMessage(`Reading Part ${partNum} in background…`);
      const info = await analyzeProductPicture(highResCanvas);
      setIsAnalyzing(false);

      if (info.source === 'barcode-off') {
        setDraftBarcode(info.barcode ?? 'BARCODE');
        if (info.name) setDraftName(info.name);
        if (info.brand) setDraftBrand(info.brand);
        if (info.sizeLabel) setDraftSize(info.sizeLabel);
        if (info.tier) setDraftTier(info.tier);
        setStatusMessage(`Part ${partNum}: Matched "${info.name}" (${info.brand})!`);
      } else if (info.source === 'barcode-raw') {
        setDraftBarcode(info.barcode ?? 'BARCODE');
        setDraftName((prev) => (prev === 'My Home Item' || !prev ? info.name ?? fallbackName : prev));
        if (info.brand) setDraftBrand(info.brand);
        setStatusMessage(`Part ${partNum}: Decoded barcode ${info.barcode}!`);
      } else if (info.source === 'vision' || info.source === 'ocr') {
        setDraftBarcode((prev) =>
          prev === 'PHOTO SNAP' || !prev ? (info.source === 'vision' ? 'VISION AI' : 'OCR SCAN') : prev,
        );
        if (info.name) {
          setDraftName((prev) => (prev === 'My Home Item' || !prev ? info.name! : prev));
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
          info.source === 'vision'
            ? `✨ Vision AI read Part ${partNum}! Review details below.`
            : `Part ${partNum} read! Add another part (e.g. bottom total) or continue.`,
        );
      } else {
        setStatusMessage(
          info.rawSnippet
            ? `Vision AI note: ${info.rawSnippet} — edit details below or tap + Scan Next Part.`
            : `Part ${partNum} saved! Scan another part or edit details below.`,
        );
      }
    },
    [],
  );

  const handleLiveBarcodeHit = useCallback(
    async (rawCode: string) => {
      if (lookingUpRef.current) return;
      lookingUpRef.current = true;
      setIsAnalyzing(true);
      soundEngine.playScanBeep();

      const video = videoRef.current;
      const { thumbDataUrl } = video ? captureFrames(video) : { thumbDataUrl: undefined };
      if (thumbDataUrl) setCapturedParts((prev) => [...prev, thumbDataUrl]);
      setDraftBarcode(rawCode);
      setStatusMessage(`Barcode ${rawCode} decoded! Looking up product details…`);

      stopCamera();

      const match = await lookupBarcodeOpenFoodFacts(rawCode);
      setIsAnalyzing(false);

      if (match) {
        setDraftName(match.name);
        setDraftBrand(match.brand);
        setDraftSize(match.sizeLabel);
        setDraftTier(match.tier);
        setStatusMessage(`Matched "${match.name}" (${match.brand}) from Open Food Facts!`);
      } else {
        setDraftName(`Product #${rawCode.slice(-5)}`);
        setDraftBrand('Barcode Verified');
        setDraftSize(`Code ${rawCode}`);
        setDraftTier('moderate');
        setStatusMessage(
          `Decoded barcode ${rawCode}! Not in Open Food Facts — type its name or continue.`,
        );
      }
      setCapturedReady(true);
    },
    [stopCamera],
  );

  // Pre-warm OCR worker & start high-res camera + ZXing live barcode decoder
  useEffect(() => {
    if (capturedReady) return;
    warmOcrWorker();
    lookingUpRef.current = false;
    let active = true;

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('error');
        setErrorText('Camera API unavailable in this browser. Upload a photo instead!');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        if (!active) return;
        setCameraState('ready');

        if (!receiptGuide) {
          const hints = new Map();
          hints.set(DecodeHintType.POSSIBLE_FORMATS, [
            BarcodeFormat.EAN_13,
            BarcodeFormat.EAN_8,
            BarcodeFormat.UPC_A,
            BarcodeFormat.UPC_E,
            BarcodeFormat.CODE_128,
            BarcodeFormat.CODE_39,
          ]);

          const reader = new BrowserMultiFormatReader(hints, {
            delayBetweenScanAttempts: 450,
            delayBetweenScanSuccess: 1200,
          });

          const controls = await reader.decodeFromStream(stream, video, (result) => {
            if (!active || lookingUpRef.current) return;
            const text = result?.getText()?.trim();
            if (text) {
              void handleLiveBarcodeHit(text);
            }
          });
          if (!active) {
            controls.stop();
            return;
          }
          controlsRef.current = controls;
        }
      } catch {
        if (!active) return;
        setCameraState('error');
        setErrorText(
          'Camera permission blocked or no webcam found. Upload a photo or pick a sample item.',
        );
      }
    };

    void start();
    return () => {
      active = false;
      stopCamera();
    };
  }, [capturedReady, receiptGuide, handleLiveBarcodeHit, stopCamera]);

  const captureCurrentPhoto = useCallback(
    (sourceLabel: string) => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || lookingUpRef.current) return;
      lookingUpRef.current = true;
      soundEngine.playScanBeep();
      const { thumbDataUrl, highResCanvas } = captureFrames(video, receiptGuide);
      stopCamera();

      const nextPartNum = capturedParts.length + 1;
      if (thumbDataUrl) {
        setCapturedParts((prev) => [...prev, thumbDataUrl]);
      }
      if (nextPartNum === 1) {
        setDraftName('My Home Item');
        setDraftBrand('Scanned at Home');
        setDraftSize(sourceLabel);
        setDraftBarcode('PHOTO SNAP');
        setDraftTier('moderate');
      } else {
        setDraftSize(`${nextPartNum}-part scan`);
      }
      setHoldProgress(100);
      setCapturedReady(true);

      void runPictureAnalysis(highResCanvas, 'My Home Item', nextPartNum);
    },
    [stopCamera, runPictureAnalysis, capturedParts.length, receiptGuide],
  );

  // Hands-free steady-hold auto-scan runs alongside live barcode decoding by default!
  useEffect(() => {
    if (cameraState !== 'ready' || capturedReady || !autoScan) {
      setHoldProgress(0);
      return;
    }

    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 48;
    probeCanvas.height = 48;
    const probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });
    if (!probeCtx) return;

    let baselineLuma: Float32Array | null = null;
    let prevLuma: Float32Array | null = null;
    let steadyTicks = 0;
    const REQUIRED_TICKS = receiptGuide ? 10 : 8; // ~1.8s steady hold for crisp receipt focus

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || lookingUpRef.current) return;

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const crop = Math.min(vw, vh) * 0.65;
      probeCtx.drawImage(video, (vw - crop) / 2, (vh - crop) / 2, crop, crop, 0, 0, 48, 48);
      const pixels = probeCtx.getImageData(0, 0, 48, 48).data;
      const luma = new Float32Array(48 * 48);
      for (let i = 0; i < luma.length; i++) {
        const p = i * 4;
        luma[i] = pixels[p] * 0.299 + pixels[p + 1] * 0.587 + pixels[p + 2] * 0.114;
      }

      // Measure visual detail so a covered/dark lens doesn't auto-snap
      let edgeSum = 0;
      for (let y = 0; y < 48; y++) {
        for (let x = 1; x < 48; x++) {
          edgeSum += Math.abs(luma[y * 48 + x] - luma[y * 48 + x - 1]);
        }
      }
      const edgeEnergy = edgeSum / (48 * 47);

      if (!baselineLuma || !prevLuma) {
        baselineLuma = luma;
        prevLuma = luma;
        return;
      }

      let frameDiff = 0;
      let baselineDiff = 0;
      for (let i = 0; i < luma.length; i++) {
        frameDiff += Math.abs(luma[i] - prevLuma[i]);
        baselineDiff += Math.abs(luma[i] - baselineLuma[i]);
      }
      frameDiff /= luma.length;
      baselineDiff /= luma.length;
      prevLuma = luma;

      const hasDetail = edgeEnergy >= (receiptGuide ? 14.0 : 8.0);
      const isSteady = frameDiff < (receiptGuide ? 5.5 : 8.5);
      const itemPresent = baselineDiff >= 12.0 || edgeEnergy >= 16.0;

      if (hasDetail && isSteady && itemPresent) {
        steadyTicks++;
        setHoldProgress(Math.min(100, Math.round((steadyTicks / REQUIRED_TICKS) * 100)));
        if (steadyTicks >= 2 && steadyTicks < REQUIRED_TICKS) {
          setStatusMessage('Hold steady… auto-scanning!');
        }
        if (steadyTicks >= REQUIRED_TICKS) {
          captureCurrentPhoto('Auto-scan');
        }
      } else {
        steadyTicks = Math.max(0, steadyTicks - 2);
        setHoldProgress(Math.round((steadyTicks / REQUIRED_TICKS) * 100));
      }
    }, 180);

    return () => window.clearInterval(timer);
  }, [cameraState, capturedReady, autoScan, captureCurrentPhoto, receiptGuide]);

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    soundEngine.playScanBeep();
    const { thumbDataUrl, highResCanvas } = await readFileFrames(file);
    stopCamera();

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
    stopCamera();
    onScanned(
      createCustomScannedProduct({
        name: draftName || 'My Home Item',
        brand: draftBrand || 'Scanned at Home',
        sizeLabel: draftSize || 'Real scan',
        barcode: draftBarcode || 'LIVE SCAN',
        tier: draftTier,
        photoDataUrl: capturedPhoto,
        storeName: draftStore,
        unitPrice: draftUnitPrice,
        totalPrice: draftTotalPrice,
      }),
    );
  };

  return (
    <section className="camera-screen" aria-label="Live Product Barcode Scanner">
      <div className="camera-top-bar">
        <button
          type="button"
          className="inspector-mini-btn"
          onClick={() => {
            soundEngine.playWoodTap();
            stopCamera();
            onCancel();
          }}
        >
          ← Back
        </button>
        <span className="camera-top-title">Live Scanner</span>
        <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="camera-mode-pill"
            style={{
              background: hasVisionKey ? 'var(--gold-bright)' : undefined,
              color: hasVisionKey ? 'var(--ink)' : undefined,
            }}
            onClick={() => {
              soundEngine.playWoodTap();
              const current = getSavedGeminiKey();
              const next = window.prompt(
                'Paste your Gemini API key for Vision AI receipt scanning (stored only in your browser localStorage, leave empty to clear):',
                current,
              );
              if (next !== null) {
                setSavedGeminiKey(next);
                const enabled = Boolean(getSavedGeminiKey());
                setHasVisionKey(enabled);
                setStatusMessage(
                  enabled
                    ? '🧠 Gemini Vision AI active! Center your receipt and tap 📸 Snap & Read Picture.'
                    : 'AI key cleared — using local barcode + OCR scanner.',
                );
              }
            }}
            title={hasVisionKey ? 'Gemini Vision AI active (click to change key)' : 'Add Gemini API key for AI Vision receipt scanning'}
          >
            {hasVisionKey ? '🧠 AI Vision ON' : '🔑 AI Key'}
          </button>
          <button
            type="button"
            className="camera-mode-pill"
            onClick={() => {
              soundEngine.playWoodTap();
              setReceiptGuide((prev) => !prev);
            }}
            title="Toggle centered receipt framing guide"
          >
            {receiptGuide ? '🧾 Receipt Frame' : '📦 Wide Frame'}
          </button>
          <button
            type="button"
            className="camera-mode-pill"
            onClick={() => {
              soundEngine.playWoodTap();
              setAutoScan((prev) => {
                const next = !prev;
                setStatusMessage(
                  next
                    ? 'Hold barcode, product, or receipt steady in frame — auto-scans in 1.4s!'
                    : 'Manual mode: auto-detects barcodes or tap Snap & Read Picture.',
                );
                return next;
              });
            }}
          >
            {autoScan ? '✨ Auto-Scan ON' : '📊 Barcode Only'}
          </button>
        </div>
      </div>

      {!capturedReady ? (
        <>
          <div className={`camera-viewport ${receiptGuide ? 'is-receipt' : ''}`}>
            {cameraState === 'error' ? (
              <div className="camera-fallback">
                <div style={{ fontSize: 30, marginBottom: 6 }} aria-hidden="true">
                  📷
                </div>
                <p style={{ margin: '0 0 12px', fontSize: 12.5, lineHeight: 1.4 }}>{errorText}</p>
                <button
                  type="button"
                  className="myner-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Choose / Take Photo
                </button>
              </div>
            ) : (
              <>
                <video ref={videoRef} className="camera-video" playsInline muted autoPlay />
                <div
                  className={`camera-reticle ${receiptGuide ? 'is-receipt' : ''} ${holdProgress > 15 || isAnalyzing ? 'is-locking' : ''}`}
                  aria-hidden="true"
                >
                  {receiptGuide && (
                    <>
                      <div className="camera-center-line" />
                      <div className="camera-guide-pill">Center receipt inside frame</div>
                    </>
                  )}
                  <div className="camera-laser" />
                  {autoScan && holdProgress > 0 && (
                    <div className="camera-hold-track">
                      <div className="camera-hold-fill" style={{ width: `${holdProgress}%` }} />
                    </div>
                  )}
                </div>
                {(cameraState === 'starting' || isAnalyzing) && (
                  <div className="camera-loading-overlay">
                    {isAnalyzing ? 'Analyzing product…' : 'Opening camera…'}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="camera-status-bar" role="status" aria-live="polite">
            {statusMessage}
          </div>

          <div className="camera-controls">
            <button
              type="button"
              className="myner-btn"
              disabled={cameraState !== 'ready' || isAnalyzing}
              onClick={() => captureCurrentPhoto('Live photo')}
            >
              📸 Snap & Read Picture
            </button>
            <button
              type="button"
              className="myner-btn is-secondary"
              onClick={() => fileInputRef.current?.click()}
            >
              Upload Photo Instead
            </button>
          </div>
        </>
      ) : (
        <form className="camera-confirm-card" onSubmit={handleConfirm}>
          <div className="camera-preview-row">
            {capturedPhoto && (
              <img
                src={capturedPhoto}
                alt="Captured home product"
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
                  alt={`Scan part ${idx + 1}`}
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
                  lookingUpRef.current = false;
                  setStatusMessage(`Ready for Part ${capturedParts.length + 1} (e.g. price or bottom total)…`);
                  setCapturedReady(false);
                }}
              >
                + Scan Next Part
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
        capture="environment"
        style={{ display: 'none' }}
        onChange={handleUploadPhoto}
      />
    </section>
  );
}
