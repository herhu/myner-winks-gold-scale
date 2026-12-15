import { useEffect } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { getSentimentTagById } from '../engine/catalog';
import type { ScaleRoundState } from '../engine/scaleEngine';
import { NuggetIcon } from './NuggetIcon';

interface SummaryReceiptProps {
  mode: 'receipt' | 'streak';
  roundState: ScaleRoundState;
  weeklyActivities: number;
  streakWeeks: number;
  streakBonusJustAwarded: boolean;
  onContinueToStreak: () => void;
  onScanAnother: () => void;
  onPlayScaleAgain: () => void;
}

const CONFETTI_ITEMS = Array.from({ length: 14 }, (_, i) => ({
  id: i,
  left: `${6 + ((i * 7) % 88)}%`,
  delay: `${(i % 5) * 0.14}s`,
  duration: `${1.5 + (i % 4) * 0.3}s`,
}));

export function SummaryReceipt({
  mode,
  roundState,
  weeklyActivities,
  streakWeeks,
  streakBonusJustAwarded,
  onContinueToStreak,
  onScanAnother,
  onPlayScaleAgain,
}: SummaryReceiptProps) {
  const tag = getSentimentTagById(roundState.review.tagId);
  const isSnapped = roundState.status === 'snapped';
  const filledCount = Math.min(5, weeklyActivities);
  const isComplete = filledCount >= 5;

  useEffect(() => {
    if (mode !== 'streak') return;
    if (isComplete) {
      soundEngine.playCashOut(true);
    } else {
      soundEngine.playGoldenZone();
    }
  }, [mode, isComplete]);

  if (mode === 'receipt') {
    return (
      <section className="summary-screen" aria-label="Product Review Summary Receipt">
        <div className="receipt-paper">
          <div className="receipt-brand">MYNER · REVIEW SUMMARY</div>

          <div className="receipt-row">
            <span>Product</span>
            <strong>{roundState.product.name}</strong>
          </div>
          {(roundState.product.storeName || roundState.product.unitPrice || roundState.product.totalPrice) && (
            <div className="receipt-row">
              <span>Purchase Info</span>
              <strong>
                {[
                  roundState.product.storeName,
                  roundState.product.unitPrice ? `Unit ${roundState.product.unitPrice}` : null,
                  roundState.product.totalPrice ? `Total ${roundState.product.totalPrice}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </strong>
            </div>
          )}
          <div className="receipt-row">
            <span>Your Honest Rating</span>
            <strong>
              {roundState.review.stars}★ · {tag.label}
            </strong>
          </div>
          <div className="receipt-row">
            <span>Base Review Reward</span>
            <strong>
              +{roundState.config.baseReviewReward.toFixed(2)} <NuggetIcon size={14} />
            </strong>
          </div>
          <div className="receipt-row">
            <span>
              Mr. Winks’ Gold Scale{' '}
              {roundState.status === 'eureka' ? '(2×!)' : isSnapped ? '(Snapped)' : ''}
            </span>
            <strong style={{ color: isSnapped ? '#B91C1C' : '#15803D' }}>
              {isSnapped ? '0.00' : `+${roundState.finalBonus.toFixed(2)}`}{' '}
              <NuggetIcon size={14} />
            </strong>
          </div>

          <div className="receipt-row is-total">
            <span>Total Earned</span>
            <span>
              +{roundState.totalEarned.toFixed(2)} <NuggetIcon size={20} />
            </span>
          </div>

          <div className="receipt-signal-box">
            <strong>Brand Insight Captured:</strong> {tag.brandSignal} — candid reviews earn full
            assay weight with zero 5★ bias.
          </div>
        </div>

        <div className="receipt-footer-mort">
          <img
            src={
              isSnapped
                ? 'assets/characters/mort_static_default_idle.png'
                : 'assets/characters/mort_static_pickaxe_up.png'
            }
            alt="Mort"
          />
          <button
            type="button"
            className="myner-btn"
            onClick={() => {
              soundEngine.playWoodTap();
              onContinueToStreak();
            }}
          >
            CONTINUE
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      className={`streak-screen ${isComplete ? 'is-complete' : ''}`}
      aria-label="Weekly Streak Progress"
    >
      {isComplete && (
        <div className="streak-confetti-layer" aria-hidden="true">
          {CONFETTI_ITEMS.map((item) => (
            <span
              key={item.id}
              className="streak-confetti-piece"
              style={{
                left: item.left,
                animationDelay: item.delay,
                animationDuration: item.duration,
              }}
            >
              <NuggetIcon size={18} />
            </span>
          ))}
        </div>
      )}

      <div style={{ position: 'relative', zIndex: 2 }}>
        <div className={`streak-flame ${isComplete ? 'is-super' : ''}`} aria-hidden="true">
          🔥
        </div>
        <h2
          style={{
            margin: 0,
            fontFamily: 'var(--font-display)',
            fontSize: 22,
            color: 'var(--gold-bright)',
          }}
        >
          {isComplete ? 'WEEKLY STREAK COMPLETE!' : 'WEEKLY STREAK PROGRESS'}
        </h2>

        <div className="streak-slots" aria-label={`${filledCount} of 5 weekly activities completed`}>
          {[1, 2, 3, 4, 5].map((slot) => {
            const isFilled = slot <= filledCount;
            const isNewest = slot === filledCount;
            return (
              <div
                key={`${slot}-${filledCount}`}
                className={`streak-slot ${isFilled ? 'is-filled' : ''} ${
                  isNewest ? 'is-newest' : ''
                }`}
              >
                {isFilled ? <NuggetIcon size={22} /> : slot}
              </div>
            );
          })}
        </div>

        {isComplete ? (
          <div className="streak-claimed-banner" role="status">
            ✦ {streakBonusJustAwarded ? '+5.00 BONUS NUGGETS ADDED!' : '+5.00 STREAK BONUS CLAIMED!'} ✦
          </div>
        ) : (
          <p style={{ margin: '0 0 10px', fontSize: 13, color: 'rgba(253, 246, 227, 0.85)' }}>
            {5 - filledCount} more {5 - filledCount === 1 ? 'activity' : 'activities'} to unlock{' '}
            <strong>+5.00 extra nuggets!</strong>
          </p>
        )}

        <div className={`streak-bonus-box ${isComplete ? 'is-glowing' : ''}`}>
          {streakWeeks}% × {streakWeeks} {streakWeeks === 1 ? 'WEEK' : 'WEEKS'} STREAK
        </div>

        {isComplete && (
          <div className="streak-celebration-cast">
            <img src="assets/characters/muffin_static_jump_celebration.png" alt="Muffin celebrating" />
            <img src="assets/characters/mort_static_jumping_with_nuggets.png" alt="Mort celebrating" />
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 9, position: 'relative', zIndex: 2 }}>
        <button
          type="button"
          className={`myner-btn ${isComplete ? 'is-golden' : ''}`}
          onClick={() => {
            soundEngine.playWoodTap();
            onPlayScaleAgain();
          }}
        >
          Weigh Another Round (Fresh Seed) →
        </button>
        <button
          type="button"
          className="myner-btn is-secondary"
          onClick={() => {
            soundEngine.playWoodTap();
            onScanAnother();
          }}
        >
          Scan Another Home Product
        </button>
      </div>
    </section>
  );
}
