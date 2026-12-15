import { useEffect, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import {
  WEIGHT_SPECS,
  type ScaleRoundState,
  type WeightKind,
} from '../engine/scaleEngine';
import { BrassScaleCanvas } from './BrassScaleCanvas';
import { NuggetIcon } from './NuggetIcon';

interface ScaleGameScreenProps {
  roundState: ScaleRoundState;
  onDropWeight: (kind: WeightKind, offsetX: number) => void;
  onCashOut: () => void;
  onProceedToEnding: () => void;
}

function WeightPieceIcon({ kind }: { kind: WeightKind }) {
  if (kind === 'nugget') {
    return (
      <svg width="30" height="26" viewBox="0 0 32 28" fill="none" aria-hidden="true">
        <path
          d="M7 9L15 3.5L25 7.5L28 16.5L21 24.5L10 25L4 17.5L7 9Z"
          fill="#F7C948"
          stroke="#1F1A17"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <path d="M15 3.5L19 13L28 16.5" stroke="#D98A16" strokeWidth="2" strokeLinejoin="round" />
        <path d="M9.5 11.5L13.5 9" stroke="#FFFBEB" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'bar') {
    return (
      <svg width="38" height="24" viewBox="0 0 40 26" fill="none" aria-hidden="true">
        <path
          d="M7 5H33L37 21H3L7 5Z"
          fill="#E59A1A"
          stroke="#1F1A17"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <path d="M10 8.5H30L31.5 13H8.5L10 8.5Z" fill="#FFF3B0" />
        <text
          x="20"
          y="18.5"
          textAnchor="middle"
          fill="#5A280F"
          fontSize="7.5"
          fontWeight="800"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          AU
        </text>
      </svg>
    );
  }
  return (
    <svg width="30" height="26" viewBox="0 0 32 28" fill="none" aria-hidden="true">
      <path
        d="M8 5L22 4L28 13L23 24L9 24L4 14L8 5Z"
        fill="#6D4C9E"
        stroke="#1F1A17"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path
        d="M9 12L15 16L19 11L24 14"
        stroke="#DDD6FE"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="15" cy="10" r="2" fill="#FFE066" />
    </svg>
  );
}

export function ScaleGameScreen({
  roundState,
  onDropWeight,
  onCashOut,
  onProceedToEnding,
}: ScaleGameScreenProps) {
  const [selectedWeight, setSelectedWeight] = useState<WeightKind>('nugget');
  const [dropLocked, setDropLocked] = useState(false);
  const [displayHaul, setDisplayHaul] = useState(roundState.currentBonus);
  const [winksKick, setWinksKick] = useState(0);

  const canDrop = roundState.status === 'playing' && !dropLocked;
  const canCashOut = roundState.status === 'playing' && roundState.drops.length > 0 && !dropLocked;

  // Smoothly roll Pan Haul numbers up/down for tactile arcade feel
  useEffect(() => {
    const target = roundState.status === 'snapped' ? 0 : roundState.currentBonus;
    let raf = 0;
    const step = () => {
      setDisplayHaul((prev) => {
        const diff = target - prev;
        if (Math.abs(diff) < 0.03) return target;
        raf = requestAnimationFrame(step);
        return prev + diff * 0.24;
      });
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [roundState.currentBonus, roundState.status]);

  const triggerDrop = (kind: WeightKind, offsetX = 0) => {
    if (!canDrop) return;
    setSelectedWeight(kind);
    setDropLocked(true);
    setWinksKick((n) => n + 1);
    soundEngine.playWoodTap();
    onDropWeight(kind, offsetX);

    window.setTimeout(() => {
      setDropLocked(false);
    }, 410);
  };

  const handleCashOutClick = () => {
    if (!canCashOut) return;
    soundEngine.playGoldenZone();
    onCashOut();
  };

  // Play tactile tension / golden zone audio cues as state transitions
  useEffect(() => {
    if (roundState.status !== 'playing') return;
    if (roundState.isGoldenZone) {
      const t = window.setTimeout(() => soundEngine.playGoldenZone(), 230);
      return () => window.clearTimeout(t);
    }
    if (roundState.tensionBand === 'strained') {
      const t = window.setTimeout(() => soundEngine.playScaleCreak(), 230);
      return () => window.clearTimeout(t);
    }
  }, [roundState.drops.length, roundState.isGoldenZone, roundState.tensionBand, roundState.status]);

  // Keyboard shortcuts: 1 / 2 / 3 to drop weights, Enter to cash out
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === '1') triggerDrop('nugget', (Math.random() - 0.5) * 0.25);
      else if (e.key === '2') triggerDrop('bar', (Math.random() - 0.5) * 0.25);
      else if (e.key === '3') triggerDrop('geode', (Math.random() - 0.5) * 0.25);
      else if (e.key === 'Enter' && canCashOut) {
        handleCashOutClick();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Auto-advance smoothly after dramatic snap debris or cash-out coin fountain!
  useEffect(() => {
    if (roundState.status === 'playing') return;
    const delay = roundState.status === 'snapped' ? 1650 : 950;
    const timer = window.setTimeout(() => {
      onProceedToEnding();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [roundState.status, onProceedToEnding]);

  const winksMoodClass =
    roundState.status === 'snapped'
      ? 'is-snapped'
      : roundState.isGoldenZone
        ? 'is-golden'
        : roundState.tensionBand === 'strained'
          ? 'is-strained'
          : '';

  return (
    <section className="scale-screen" aria-label="Mr. Winks' Gold Scale mini-game">
      <div className="winks-header">
        <div key={winksKick} className={`winks-avatar-wrap ${winksMoodClass}`}>
          <img src="/assets/characters/mr-winks.svg" alt="Mr. Winks the Town Assayer" />
          {(roundState.tensionBand === 'strained' || roundState.isGoldenZone) &&
            roundState.status === 'playing' && (
              <span className="winks-mood-badge" aria-hidden="true">
                {roundState.isGoldenZone ? '✦' : '💧'}
              </span>
            )}
        </div>
        <div className="winks-speech" role="status" aria-live="polite">
          <span className="winks-name-tag">
            Mr. Winks · Assaying {roundState.product.brand}
          </span>
          {roundState.winksDialogue}
        </div>
      </div>

      <div className="scale-stats-row">
        <div className="stat-chip">
          <span>Drops</span>
          <span className="stat-chip-val">
            {roundState.drops.length}/{roundState.config.maxDrops}
          </span>
        </div>
        <div className={`stat-chip ${roundState.isGoldenZone ? 'is-golden' : ''}`}>
          <span>{roundState.isGoldenZone ? '2× Haul!' : 'Pan Haul'}</span>
          <span className="stat-chip-val">
            {roundState.status === 'snapped' ? '0.00' : `+${displayHaul.toFixed(2)}`}{' '}
            <NuggetIcon size={15} />
          </span>
        </div>
      </div>

      <BrassScaleCanvas
        roundState={roundState}
        selectedWeight={selectedWeight}
        canDrop={canDrop}
        onAimDrop={(offsetX) => triggerDrop(selectedWeight, offsetX)}
      />

      <div className="weight-tray" role="group" aria-label="Choose a gold weight to drop">
        {WEIGHT_SPECS.map((spec, idx) => (
          <button
            key={spec.id}
            type="button"
            disabled={!canDrop}
            className={`weight-btn ${selectedWeight === spec.id ? 'is-selected' : ''} ${
              spec.id === 'geode' ? 'is-geode' : ''
            }`}
            onClick={() => triggerDrop(spec.id, (Math.random() - 0.5) * 0.25)}
            title={`Shortcut key ${idx + 1}`}
          >
            <WeightPieceIcon kind={spec.id} />
            <span className="weight-title">
              {spec.name}{' '}
              <span className="weight-inline-tag" style={{ color: spec.id === 'geode' ? '#6D28D9' : '#9A5513' }}>
                {spec.weightLabel}
              </span>
            </span>
            <span className="weight-sub">{spec.subtitle}</span>
          </button>
        ))}
      </div>

      <div className="scale-action-slot">
        {roundState.status === 'playing' ? (
          <button
            type="button"
            disabled={!canCashOut}
            className={`myner-btn ${roundState.isGoldenZone ? 'is-golden' : ''}`}
            onClick={handleCashOutClick}
          >
            {roundState.drops.length === 0 ? (
              'Drop a weight to start weighing!'
            ) : roundState.isGoldenZone ? (
              <>
                ✦ COLLECT 2× (+{displayHaul.toFixed(2)} <NuggetIcon size={17} />) ✦
              </>
            ) : (
              <>
                Collect +{displayHaul.toFixed(2)} <NuggetIcon size={17} /> Nuggets
              </>
            )}
          </button>
        ) : (
          <button type="button" className="myner-btn is-secondary" onClick={onProceedToEnding}>
            {roundState.status === 'snapped' ? 'Chain Snapped — See Summary →' : 'See Celebration →'}
          </button>
        )}
      </div>
    </section>
  );
}
