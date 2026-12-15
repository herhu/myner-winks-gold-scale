import { lazy, Suspense, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import {
  HOME_PRODUCTS,
  SENTIMENT_TAGS,
  type HomeProduct,
  type SentimentTagId,
} from '../engine/catalog';
import type { ReviewContext } from '../engine/scaleEngine';

const CameraScannerView = lazy(() =>
  import('./CameraScannerView').then((m) => ({ default: m.CameraScannerView })),
);

interface ProductScanIntroProps {
  step: 'scan' | 'review';
  selectedProduct: HomeProduct;
  review: ReviewContext;
  onSelectProduct: (product: HomeProduct) => void;
  onUpdateReview: (review: ReviewContext) => void;
  onCompleteReview: () => void;
  onSkipToGame: () => void;
}

export function ProductScanIntro({
  step,
  selectedProduct,
  review,
  onSelectProduct,
  onUpdateReview,
  onCompleteReview,
  onSkipToGame,
}: ProductScanIntroProps) {
  const [scanningId, setScanningId] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState<boolean>(false);
  const [reactionBounce, setReactionBounce] = useState<number>(0);

  const handleProductPick = (product: HomeProduct) => {
    if (scanningId) return;
    soundEngine.playScanBeep();
    setScanningId(product.id);
    window.setTimeout(() => {
      setScanningId(null);
      onSelectProduct(product);
    }, 380);
  };

  if (step === 'scan' && cameraOpen) {
    return (
      <Suspense
        fallback={
          <div className="camera-screen" style={{ alignItems: 'center', justifyContent: 'center' }}>
            Loading barcode scanner…
          </div>
        }
      >
        <CameraScannerView
          onCancel={() => setCameraOpen(false)}
          onScanned={(customProduct) => {
            setCameraOpen(false);
            onSelectProduct(customProduct);
          }}
        />
      </Suspense>
    );
  }

  if (step === 'scan') {
    return (
      <section className="scan-screen" aria-label="Scan a product at home">
        <div className="activity-banner">
          <img src="/assets/characters/miss-kiss.svg" alt="Miss Kiss holding her review clipboard" />
          <div>
            <span className="activity-kicker">New MYNER Activity</span>
            <h1 className="activity-title">Home Product Review</h1>
            <p className="activity-sub">
              Scan a real product with your camera or tap a sample item, then weigh it for bonus
              gold!
            </p>
          </div>
        </div>

        <button
          type="button"
          className="myner-btn camera-cta-btn"
          onClick={() => {
            soundEngine.playWoodTap();
            setCameraOpen(true);
          }}
        >
          📷 Scan Real Product (Camera / Barcode)
        </button>

        <div className="product-grid">
          {HOME_PRODUCTS.map((product) => (
            <button
              key={product.id}
              type="button"
              className={`product-card ${scanningId === product.id ? 'is-scanning' : ''}`}
              onClick={() => handleProductPick(product)}
            >
              <div
                className="product-swatch"
                style={{
                  background: `linear-gradient(135deg, ${product.accentColor} 0%, ${product.secondaryColor} 100%)`,
                }}
              >
                <span className="product-code-pill">
                  {product.badgeIcon === 'coffee'
                    ? '☕ JAVA'
                    : product.badgeIcon === 'seltzer'
                      ? '🫐 FIZZ'
                      : product.badgeIcon === 'soap'
                        ? '🫧 SUDS'
                        : '🥣 CRISP'}
                </span>
                <span className="product-tier-tag">{product.tier}</span>
              </div>
              <div className="product-name">{product.name}</div>
              <div className="product-meta">
                <span>{product.sizeLabel}</span>
                <span>Scan →</span>
              </div>
            </button>
          ))}
        </div>

        <div className="skip-bar">
          <button
            type="button"
            className="myner-btn is-dark"
            onClick={() => {
              soundEngine.playWoodTap();
              onSkipToGame();
            }}
          >
            Jump straight to Mr. Winks’ Scale →
          </button>
        </div>
      </section>
    );
  }

  const activeTag = SENTIMENT_TAGS.find((t) => t.id === review.tagId) ?? SENTIMENT_TAGS[0];
  const starMood =
    review.stars <= 2
      ? 'Brutal honesty! Makers pay extra for real critiques.'
      : review.stars === 3
        ? 'Fair & balanced — solid consumer truth!'
        : 'Big fan! Stamping your seal on the package.';

  return (
    <section className="review-screen" aria-label="Quick product review with Miss Kiss">
      <div className="chat-bubble">
        <div>
          Nice scan, Mort! <strong>{selectedProduct.name}</strong> ({selectedProduct.sizeLabel}).
        </div>
        <div className="chat-bubble-muted">{selectedProduct.missKissPrompt}</div>
      </div>

      <div className="honesty-callout">
        <span aria-hidden="true">⚖️</span>
        <span>
          <strong>{activeTag.scaleVibe}</strong>
        </span>
      </div>

      <div className="chat-bubble">
        <div style={{ marginBottom: 7, display: 'flex', justifyContent: 'space-between', gap: 6 }}>
          <span>1. Your honest rating:</span>
          <span style={{ fontSize: 11, color: 'var(--oak-light)' }}>{review.stars}★ stamped on scale</span>
        </div>
        <div className="star-row" role="radiogroup" aria-label="Star rating">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              className={`star-btn ${review.stars === star ? 'is-active' : ''}`}
              aria-checked={review.stars === star}
              role="radio"
              onClick={() => {
                soundEngine.playWoodTap();
                setReactionBounce((n) => n + 1);
                onUpdateReview({ ...review, stars: star });
              }}
            >
              {star}★
            </button>
          ))}
        </div>
        <div className="chat-bubble-muted" style={{ marginTop: 6 }}>
          {starMood}
        </div>
      </div>

      <div className="chat-bubble">
        <div style={{ marginBottom: 7 }}>2. What stands out most? (Sets Mr. Winks’ appraisal!)</div>
        <div className="tag-grid">
          {SENTIMENT_TAGS.map((tag) => (
            <button
              key={tag.id}
              type="button"
              className={`tag-pill ${review.tagId === tag.id ? 'is-selected' : ''}`}
              onClick={() => {
                soundEngine.playWoodTap();
                setReactionBounce((n) => n + 1);
                onUpdateReview({ ...review, tagId: tag.id as SentimentTagId });
              }}
            >
              {tag.label}
            </button>
          ))}
        </div>
      </div>

      <div className="review-cast-row">
        <img
          key={`kiss-${reactionBounce}`}
          className="cast-pop"
          src="/assets/characters/miss-kiss.svg"
          alt="Miss Kiss"
        />
        <img
          key={`mort-${reactionBounce}`}
          className="cast-pop"
          src={
            review.stars >= 4
              ? '/assets/characters/mort_static_pickaxe_up.png'
              : '/assets/characters/mort_static_default_idle.png'
          }
          alt="Mort"
        />
      </div>

      <button
        type="button"
        className="myner-btn"
        onClick={() => {
          soundEngine.playWoodTap();
          onCompleteReview();
        }}
      >
        Weigh at Mr. Winks’ Scale (+0.50 banked) →
      </button>
    </section>
  );
}
