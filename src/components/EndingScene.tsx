import { useEffect } from 'react';
import { soundEngine } from '../audio/soundEngine';
import type { ScaleRoundState } from '../engine/scaleEngine';
import { NuggetIcon } from './NuggetIcon';

interface EndingSceneProps {
  roundState: ScaleRoundState;
  onContinue: () => void;
}

export function EndingScene({ roundState, onContinue }: EndingSceneProps) {
  const isSnapped = roundState.status === 'snapped';
  const isEureka = roundState.status === 'eureka';

  useEffect(() => {
    if (!isSnapped) {
      soundEngine.playCashOut(isEureka);
    }
  }, [isSnapped, isEureka]);

  const mortSprite = isSnapped
    ? '/assets/characters/mort_static_sad.png'
    : isEureka
      ? '/assets/characters/mort_static_jumping_with_nuggets.png'
      : '/assets/characters/mort_static_holding_nugget.png';

  const muffinSprite = isSnapped
    ? '/assets/characters/muffin_static_default_idle.png'
    : isEureka
      ? '/assets/characters/muffin_static_jump_celebration.png'
      : '/assets/characters/muffin_static_happy.png';

  return (
    <section
      className={`ending-screen ${isSnapped ? 'is-snapped' : ''}`}
      aria-label={`Round result: ${roundState.endingHeadline}`}
    >
      <div className={`ending-badge ${isSnapped ? 'is-snapped' : ''}`}>
        {isEureka ? (
          '✦ GOLDEN BALANCE · 2× ✦'
        ) : isSnapped ? (
          '💥 SCALE SNAPPED!'
        ) : (
          <>
            <NuggetIcon size={18} /> NICE HAUL!
          </>
        )}
      </div>

      <div className="ending-bubble">
        <div className="ending-payout-hero">
          {isSnapped ? '+0.00' : `+${roundState.finalBonus.toFixed(2)}`} <NuggetIcon size={26} />
        </div>
        <p className="ending-quip">{roundState.endingQuip}</p>
      </div>

      <div className="ending-cast">
        <img className="muffin-sprite" src={muffinSprite} alt="Muffin the donkey" />
        <img className="mort-sprite" src={mortSprite} alt="Mort the miner" />
      </div>

      <button
        type="button"
        className={`myner-btn ${isEureka ? 'is-golden' : ''}`}
        onClick={() => {
          soundEngine.playReceiptStamp();
          onContinue();
        }}
      >
        CONTINUE
      </button>
    </section>
  );
}
