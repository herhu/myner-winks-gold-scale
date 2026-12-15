import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { createCustomScannedProduct, type HomeProduct, type WeightTier } from '../engine/catalog';
import { lookupBarcodeOpenFoodFacts } from '../services/barcodeLookup';

interface CameraScannerViewProps {
  onScanned: (product: HomeProduct) => void;
  onCancel: () => void;
}

function captureSquareFrame(video: HTMLVideoElement): string | undefined {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return undefined;

  const side = Math.min(vw, vh);
  const sx = (vw - side) / 2;
  const sy = (vh - side) / 2;

  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.drawImage(video, sx, sy, side, side, 0, 0, 240, 240);
  return canvas.toDataURL('image/jpeg', 0.82);
}

function readFileAsSquareDataUrl(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        const canvas = document.createElement('canvas');
        canvas.width = 240;
        canvas.height = 240;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, sx, sy, side, side, 0, 0, 240, 240);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => resolve(undefined);
      img.src = String(reader.result);
    };
    reader.onerror = () => resolve(undefined);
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
  const [scanMode, setScanMode] = useState<'barcode' | 'photo-auto'>('barcode');
  const [holdProgress, setHoldProgress] = useState<number>(0);
  const [isLookingUp, setIsLookingUp] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>(
    'Hold a product barcode inside the golden frame (auto-detects EAN / UPC / QR)…',
  );

  // Quick confirm state after real barcode or photo capture
  const [capturedPhoto, setCapturedPhoto] = useState<string | undefined>(undefined);
  const [draftName, setDraftName] = useState<string>('');
  const [draftBrand, setDraftBrand] = useState<string>('');
  const [draftSize, setDraftSize] = useState<string>('');
  const [draftBarcode, setDraftBarcode] = useState<string>('');
  const [draftTier, setDraftTier] = useState<WeightTier>('moderate');
  const [capturedReady, setCapturedReady] = useState<boolean>(false);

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

  const handleBarcodeHit = useCallback(
    async (rawCode: string) => {
      if (lookingUpRef.current) return;
      lookingUpRef.current = true;
      setIsLookingUp(true);
      soundEngine.playScanBeep();

      const video = videoRef.current;
      const photo = video ? captureSquareFrame(video) : undefined;
      setCapturedPhoto(photo);
      setDraftBarcode(rawCode);
      setStatusMessage(`Barcode ${rawCode} decoded! Looking up product details…`);

      stopCamera();

      const match = await lookupBarcodeOpenFoodFacts(rawCode);
      setIsLookingUp(false);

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

  // Start high-res camera + universal cross-browser ZXing live barcode decoder
  useEffect(() => {
    if (capturedReady) return;
    let active = true;

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('error');
        setErrorText('Camera API unavailable in this browser. You can upload a photo instead!');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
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

        const reader = new BrowserMultiFormatReader(hints, {
          delayBetweenScanAttempts: 180,
          delayBetweenScanSuccess: 1000,
        });

        const controls = await reader.decodeFromStream(stream, video, (result) => {
          if (!active || lookingUpRef.current) return;
          const text = result?.getText()?.trim();
          if (text) {
            void handleBarcodeHit(text);
          }
        });
        if (!active) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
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
  }, [capturedReady, handleBarcodeHit, stopCamera]);

  const captureCurrentPhoto = useCallback(
    (sourceLabel: string, statusCopy: string) => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || lookingUpRef.current) return;
      lookingUpRef.current = true;
      soundEngine.playScanBeep();
      const photo = captureSquareFrame(video);
      stopCamera();
      setCapturedPhoto(photo);
      setDraftName('My Home Item');
      setDraftBrand('Scanned at Home');
      setDraftSize(sourceLabel);
      setDraftBarcode('PHOTO SNAP');
      setDraftTier('moderate');
      setHoldProgress(100);
      setStatusMessage(statusCopy);
      setCapturedReady(true);
    },
    [stopCamera],
  );

  // Optional hands-free photo-hold mode (ONLY runs when user toggles "Photo Auto" mode, so it never interrupts barcode scanning!)
  useEffect(() => {
    if (cameraState !== 'ready' || capturedReady || scanMode !== 'photo-auto') {
      setHoldProgress(0);
      return;
    }

    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 48;
    probeCanvas.height = 48;
    const probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });
    if (!probeCtx) return;

    let prevLuma: Float32Array | null = null;
    let steadyTicks = 0;
    const REQUIRED_TICKS = 9; // ~1.6s steady hold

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

      if (!prevLuma) {
        prevLuma = luma;
        return;
      }

      let frameDiff = 0;
      for (let i = 0; i < luma.length; i++) {
        frameDiff += Math.abs(luma[i] - prevLuma[i]);
      }
      frameDiff /= luma.length;
      prevLuma = luma;

      if (frameDiff < 7.5) {
        steadyTicks++;
        setHoldProgress(Math.min(100, Math.round((steadyTicks / REQUIRED_TICKS) * 100)));
        if (steadyTicks >= REQUIRED_TICKS) {
          captureCurrentPhoto(
            'Hands-free photo',
            'Auto-snapped! Put your item down — ready for Miss Kiss.',
          );
        }
      } else {
        steadyTicks = Math.max(0, steadyTicks - 2);
        setHoldProgress(Math.round((steadyTicks / REQUIRED_TICKS) * 100));
      }
    }, 180);

    return () => window.clearInterval(timer);
  }, [cameraState, capturedReady, scanMode, captureCurrentPhoto]);

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    soundEngine.playScanBeep();
    const photo = await readFileAsSquareDataUrl(file);
    stopCamera();
    setCapturedPhoto(photo);
    setDraftName(file.name.replace(/\.[^.]+$/, '').slice(0, 26) || 'My Home Item');
    setDraftBrand('Uploaded Photo');
    setDraftSize('Real item');
    setDraftBarcode('PHOTO');
    setDraftTier('moderate');
    setStatusMessage('Photo loaded! Ready for Miss Kiss’s quick review.');
    setCapturedReady(true);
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
        <button
          type="button"
          className="camera-mode-pill"
          onClick={() => {
            soundEngine.playWoodTap();
            setScanMode((prev) => {
              const next = prev === 'barcode' ? 'photo-auto' : 'barcode';
              setStatusMessage(
                next === 'barcode'
                  ? 'Hold a product barcode inside the frame (auto-detects EAN / UPC / QR)…'
                  : 'Hands-free photo mode: hold any item steady for 1.6s to auto-snap!',
              );
              return next;
            });
          }}
        >
          {scanMode === 'barcode' ? '📊 Barcode Scan' : '✨ Hands-Free Photo'}
        </button>
      </div>

      {!capturedReady ? (
        <>
          <div className="camera-viewport">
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
                  className={`camera-reticle ${holdProgress > 15 || isLookingUp ? 'is-locking' : ''}`}
                  aria-hidden="true"
                >
                  <div className="camera-laser" />
                  {scanMode === 'photo-auto' && holdProgress > 0 && (
                    <div className="camera-hold-track">
                      <div className="camera-hold-fill" style={{ width: `${holdProgress}%` }} />
                    </div>
                  )}
                </div>
                {(cameraState === 'starting' || isLookingUp) && (
                  <div className="camera-loading-overlay">
                    {isLookingUp ? 'Looking up product…' : 'Opening camera…'}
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
              disabled={cameraState !== 'ready' || isLookingUp}
              onClick={() =>
                captureCurrentPhoto(
                  'Live photo',
                  'Photo captured! Name it if you like, or jump right into Miss Kiss’s review.',
                )
              }
            >
              📸 Snap Photo Without Barcode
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
                {draftBarcode} · {draftTier.toUpperCase()}
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 700, lineHeight: 1.3 }}>
                {statusMessage}
              </div>
            </div>
          </div>

          <label className="camera-field">
            <span>Product name</span>
            <input
              type="text"
              className="seed-input"
              value={draftName}
              maxLength={44}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder="e.g. Espresso Beans"
            />
          </label>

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
