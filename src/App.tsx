import { useCallback, useEffect, useState } from 'react';
import { soundEngine } from './audio/soundEngine';
import { EndingScene } from './components/EndingScene';
import { MynerPhoneShell } from './components/MynerPhoneShell';
import { ProductScanIntro } from './components/ProductScanIntro';
import { ReviewerInspector, type DemoStep } from './components/ReviewerInspector';
import { ScaleGameScreen } from './components/ScaleGameScreen';
import { SummaryReceipt } from './components/SummaryReceipt';
import { getProductById, getSentimentTagById, type HomeProduct } from './engine/catalog';
import {
  loadPersistedState,
  prependHistoryEntry,
  savePersistedState,
  type HistoryEntry,
} from './engine/history';
import { generateFreshSeed } from './engine/prng';
import {
  buildPresetOutcome,
  cashOutScale,
  createScaleRound,
  resolveWeightDrop,
  round2,
  type ReviewContext,
  type ScaleRoundState,
  type WeightKind,
} from './engine/scaleEngine';

const INITIAL_PRODUCT: HomeProduct = getProductById('berry-seltzer');
const INITIAL_REVIEW: ReviewContext = { stars: 4, tagId: 'overpriced' };

export function App() {
  const [step, setStep] = useState<DemoStep>('scan');
  const [selectedProduct, setSelectedProduct] = useState<HomeProduct>(INITIAL_PRODUCT);
  const [review, setReview] = useState<ReviewContext>(INITIAL_REVIEW);
  const [roundState, setRoundState] = useState<ScaleRoundState>(() =>
    createScaleRound(INITIAL_PRODUCT, 424242, INITIAL_REVIEW),
  );
  const [persistedInit] = useState(() => loadPersistedState());
  const [walletBalance, setWalletBalance] = useState<number>(persistedInit.walletBalance);
  const [walletDelta, setWalletDelta] = useState<number | null>(null);
  const [weeklyActivities, setWeeklyActivities] = useState<number>(persistedInit.weeklyActivities);
  const [streakWeeks, setStreakWeeks] = useState<number>(persistedInit.streakWeeks);
  const [history, setHistory] = useState<HistoryEntry[]>(persistedInit.history);
  const [streakBonusAwarded, setStreakBonusAwarded] = useState<boolean>(false);
  const [roundCredited, setRoundCredited] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(false);
  const [audioRunning, setAudioRunning] = useState<boolean>(false);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);

  useEffect(() => {
    savePersistedState({ walletBalance, weeklyActivities, streakWeeks, history });
  }, [walletBalance, weeklyActivities, streakWeeks, history]);

  useEffect(() => {
    const detach = soundEngine.attachLifecycle();
    const unsub = soundEngine.subscribe((s) => {
      setMuted(s.muted);
      setAudioRunning(s.running);
    });
    return () => {
      unsub();
      detach();
    };
  }, []);

  const startFreshScaleRound = useCallback(
    (nextProduct: HomeProduct, nextReview: ReviewContext, explicitSeed?: number) => {
      const seed = explicitSeed ?? generateFreshSeed();
      setRoundState(createScaleRound(nextProduct, seed, nextReview));
      setRoundCredited(false);
      setStep('scale');
    },
    [],
  );

  const creditRoundIfNeeded = useCallback(
    (stateToCredit: ScaleRoundState) => {
      if (roundCredited) return;
      setRoundCredited(true);
      const nextActivities = weeklyActivities >= 5 ? 1 : weeklyActivities + 1;
      const hitWeeklyBonus = nextActivities === 5;
      const bonusAdd = hitWeeklyBonus ? 5.0 : 0;

      setWeeklyActivities(nextActivities);
      setStreakBonusAwarded(hitWeeklyBonus);
      if (hitWeeklyBonus) {
        setStreakWeeks((w) => w + 1);
      }
      setWalletBalance((prev) => round2(prev + stateToCredit.totalEarned + bonusAdd));
      setWalletDelta(round2(stateToCredit.totalEarned + bonusAdd));
      const tag = getSentimentTagById(stateToCredit.review.tagId);
      setHistory((prev) =>
        prependHistoryEntry(prev, {
          id: `${Date.now()}-${stateToCredit.seed}`,
          at: new Date().toISOString(),
          productName: stateToCredit.product.name,
          storeName: stateToCredit.product.storeName,
          unitPrice: stateToCredit.product.unitPrice,
          totalPrice: stateToCredit.product.totalPrice,
          stars: stateToCredit.review.stars,
          tagLabel: tag.label,
          earned: round2(stateToCredit.totalEarned + bonusAdd),
          status: stateToCredit.status,
        }),
      );
    },
    [roundCredited, weeklyActivities],
  );

  const handleSelectProduct = (product: HomeProduct) => {
    setSelectedProduct(product);
    setStep('review');
  };

  const handleCompleteReview = () => {
    startFreshScaleRound(selectedProduct, review);
  };

  const handleSkipToGame = () => {
    startFreshScaleRound(selectedProduct, review);
  };

  const handleDropWeight = (kind: WeightKind, offsetX: number) => {
    setRoundState((prev) => resolveWeightDrop(prev, kind, offsetX).nextState);
  };

  const handleCashOut = () => {
    setRoundState((prev) => cashOutScale(prev));
  };

  const handleProceedToEnding = useCallback(() => {
    setStep('ending');
  }, []);

  const handleEndingContinue = () => {
    creditRoundIfNeeded(roundState);
    setStep('receipt');
  };

  const handleToggleMute = () => {
    setMuted(soundEngine.toggleMute());
  };

  const handleJumpStep = (target: DemoStep) => {
    soundEngine.playWoodTap();
    if (target === 'scale') {
      startFreshScaleRound(selectedProduct, review, roundState.seed);
      return;
    }
    if (target === 'receipt' && roundState.status === 'playing') {
      setRoundState(buildPresetOutcome('won', selectedProduct, review));
    }
    setStep(target);
  };

  const handleTriggerPreset = (preset: 'won' | 'eureka' | 'snapped') => {
    soundEngine.playWoodTap();
    const presetState = buildPresetOutcome(preset, selectedProduct, review);
    setRoundState(presetState);
    setRoundCredited(false);
    setStep('ending');
  };

  return (
    <div className="app-viewport">
      <MynerPhoneShell
        walletBalance={walletBalance}
        walletDelta={walletDelta}
        weeklyActivities={weeklyActivities}
        history={history}
        onClearHistory={() => setHistory([])}
        muted={muted}
        audioRunning={audioRunning}
        inspectorOpen={inspectorOpen}
        onToggleMute={handleToggleMute}
        onToggleInspector={() => setInspectorOpen((prev) => !prev)}
      >
        {(step === 'scan' || step === 'review') && (
          <ProductScanIntro
            step={step}
            selectedProduct={selectedProduct}
            review={review}
            onSelectProduct={handleSelectProduct}
            onUpdateReview={setReview}
            onCompleteReview={handleCompleteReview}
            onSkipToGame={handleSkipToGame}
          />
        )}

        {step === 'scale' && (
          <ScaleGameScreen
            roundState={roundState}
            onDropWeight={handleDropWeight}
            onCashOut={handleCashOut}
            onProceedToEnding={handleProceedToEnding}
          />
        )}

        {step === 'ending' && (
          <EndingScene roundState={roundState} onContinue={handleEndingContinue} />
        )}

        {(step === 'receipt' || step === 'streak') && (
          <SummaryReceipt
            mode={step}
            roundState={roundState}
            weeklyActivities={weeklyActivities}
            streakWeeks={streakWeeks}
            streakBonusJustAwarded={streakBonusAwarded}
            onContinueToStreak={() => setStep('streak')}
            onScanAnother={() => setStep('scan')}
            onPlayScaleAgain={() => startFreshScaleRound(selectedProduct, review)}
          />
        )}
      </MynerPhoneShell>

      <ReviewerInspector
        open={inspectorOpen}
        onToggleOpen={() => setInspectorOpen((prev) => !prev)}
        currentStep={step}
        roundState={roundState}
        onJumpStep={handleJumpStep}
        onTriggerPreset={handleTriggerPreset}
        onApplySeed={(seed) => startFreshScaleRound(selectedProduct, review, seed)}
        onFreshSeed={() => startFreshScaleRound(selectedProduct, review)}
      />
    </div>
  );
}
