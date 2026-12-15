import {
  getProductById,
  getSentimentTagById,
  type HomeProduct,
  type SentimentTagId,
  type WeightTier,
} from './catalog';
import { createRng, hashSeed } from './prng';

export type WeightKind = 'nugget' | 'bar' | 'geode';

export type TensionBand = 'calm' | 'warming' | 'strained' | 'golden' | 'snapped';

export type RoundStatus = 'playing' | 'won' | 'eureka' | 'snapped';

export interface WeightSpec {
  id: WeightKind;
  name: string;
  subtitle: string;
  weightLabel: string;
  nominalMass: number;
  color: string;
}

export const WEIGHT_SPECS: readonly WeightSpec[] = [
  {
    id: 'nugget',
    name: 'Nugget',
    subtitle: 'Steady',
    weightLabel: '+2.5',
    nominalMass: 2.5,
    color: '#F4B93B',
  },
  {
    id: 'bar',
    name: 'Gold Bar',
    subtitle: 'Heavy',
    weightLabel: '+5.0',
    nominalMass: 5.0,
    color: '#D98A16',
  },
  {
    id: 'geode',
    name: 'Mystery Geode',
    subtitle: 'Cracks open!',
    weightLabel: '???',
    nominalMass: 3.5,
    color: '#8B5CF6',
  },
] as const;

export interface EconomyConfig {
  baseReviewReward: number;
  maxDrops: number;
  goldenZoneMinRatio: number;
  eurekaMultiplier: number;
  maxBonusPayout: number;
  tierCapacityRanges: Record<WeightTier, readonly [number, number]>;
}

export const DEFAULT_ECONOMY_CONFIG: EconomyConfig = {
  baseReviewReward: 0.5,
  maxDrops: 5,
  goldenZoneMinRatio: 0.85,
  eurekaMultiplier: 2.0,
  maxBonusPayout: 10.0,
  tierCapacityRanges: {
    light: [7.5, 11.0],
    moderate: [10.0, 14.5],
    hefty: [12.5, 17.5],
  },
};

export interface GeodeOutcome {
  actualWeight: number;
  label: string;
  isHollow: boolean;
}

export interface DroppedWeight {
  dropIndex: number;
  kind: WeightKind;
  actualWeight: number;
  geodeOutcome?: GeodeOutcome;
  dropOffsetX: number; // normalized [-1, 1] across right pan width
}

export interface ReviewContext {
  stars: number;
  tagId: SentimentTagId;
}

export interface ScaleRoundState {
  seed: number;
  product: HomeProduct;
  review: ReviewContext;
  config: EconomyConfig;
  /** Hidden breaking threshold for this round (never displayed raw during play). */
  capacity: number;
  drops: DroppedWeight[];
  totalWeight: number;
  fillRatio: number;
  tensionBand: TensionBand;
  isGoldenZone: boolean;
  status: RoundStatus;
  /** Safe/golden bonus currently sitting on the pan (0 if snapped or 0 drops). */
  currentBonus: number;
  /** Final locked bonus once round ends. */
  finalBonus: number;
  /** Guaranteed base review payout + final game bonus. */
  totalEarned: number;
  winksDialogue: string;
  endingHeadline: string;
  endingQuip: string;
}

const GEODE_TABLE: readonly { threshold: number; outcome: GeodeOutcome }[] = [
  {
    threshold: 0.24,
    outcome: { actualWeight: 0.5, label: 'Hollow quartz! (+0.5)', isHollow: true },
  },
  {
    threshold: 0.54,
    outcome: { actualWeight: 2.5, label: 'Clean gold seam! (+2.5)', isHollow: false },
  },
  {
    threshold: 0.8,
    outcome: { actualWeight: 4.5, label: 'Dense ore chunk! (+4.5)', isHollow: false },
  },
  {
    threshold: 1.0,
    outcome: { actualWeight: 6.5, label: 'Heavy motherlode! (+6.5)', isHollow: false },
  },
];

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function getTensionBand(ratio: number, config: EconomyConfig): TensionBand {
  if (ratio > 1.0) return 'snapped';
  if (ratio >= config.goldenZoneMinRatio) return 'golden';
  if (ratio >= 0.6) return 'strained';
  if (ratio >= 0.32) return 'warming';
  return 'calm';
}

export function calculateBonus(
  fillRatio: number,
  dropCount: number,
  config: EconomyConfig,
): number {
  if (dropCount <= 0 || fillRatio <= 0 || fillRatio > 1.0) return 0;
  const clampedRatio = Math.min(1.0, fillRatio);
  const base = 0.45 + 3.45 * Math.pow(clampedRatio, 1.8) + 0.14 * dropCount;
  const isGolden = clampedRatio >= config.goldenZoneMinRatio;
  const raw = isGolden ? base * config.eurekaMultiplier : base;
  return round2(Math.min(config.maxBonusPayout, raw));
}

/**
 * Pure mapping from round fill ratio to visual beam target angle (in radians)
 * so the player gets honest, readable perceptual cues without seeing raw numbers.
 */
export function computeBeamTargetAngle(state: ScaleRoundState): number {
  if (state.status === 'snapped') return 0.52;
  const r = Math.min(1.0, state.fillRatio);
  // Empty: slightly tilted left (-0.20 rad). Balanced around 0.85 (+0.16 rad).
  return -0.2 + r * 0.42;
}

function getWinksLiveDialogue(
  band: TensionBand,
  dropped: DroppedWeight,
  dropsLeft: number,
): string {
  if (dropped.geodeOutcome) {
    if (band === 'snapped') {
      return `${dropped.geodeOutcome.label} Too heavy — the brass chain snapped!`;
    }
    if (band === 'golden') {
      return `${dropped.geodeOutcome.label} GOLDEN BALANCE! Cash out for 2×!`;
    }
    if (dropped.geodeOutcome.isHollow) {
      return `${dropped.geodeOutcome.label} Barely a whisper on the chain!`;
    }
  }

  switch (band) {
    case 'calm':
      return 'Barely budged the beam! Plenty of brass left in this scale.';
    case 'warming':
      return 'Nicely weighted — the beam is warming up. Keep going or cash out?';
    case 'strained':
      return 'Careful now… I hear the brass links groaning!';
    case 'golden':
      return dropsLeft === 0
        ? 'Magnificent! Right in the GOLDEN BALANCE on your final drop!'
        : 'Hold your breath! GOLDEN BALANCE (2×) — collect now or risk it all?';
    case 'snapped':
      return 'SNAP! Too greedy for the brass — better luck on your next scan!';
  }
}

export function createScaleRound(
  productOrId: string | HomeProduct,
  seed: number,
  review: ReviewContext = { stars: 4, tagId: 'overpriced' },
  config: EconomyConfig = DEFAULT_ECONOMY_CONFIG,
): ScaleRoundState {
  const normalizedSeed = hashSeed(seed);
  const product = typeof productOrId === 'string' ? getProductById(productOrId) : productOrId;
  const rng = createRng(normalizedSeed);
  const [minCap, maxCap] = config.tierCapacityRanges[product.tier];
  // Quantize to 0.5 increments for crisp game feel
  const rawCap = rng.range(minCap, maxCap);
  const capacity = Math.round(rawCap * 2) / 2;
  const tag = getSentimentTagById(review.tagId);

  return {
    seed: normalizedSeed,
    product,
    review,
    config,
    capacity,
    drops: [],
    totalWeight: 0,
    fillRatio: 0,
    tensionBand: 'calm',
    isGoldenZone: false,
    status: 'playing',
    currentBonus: 0,
    finalBonus: 0,
    totalEarned: config.baseReviewReward,
    winksDialogue: `${tag.winksReaction} ${product.winksClue}`,
    endingHeadline: '',
    endingQuip: '',
  };
}

export function resolveWeightDrop(
  state: ScaleRoundState,
  kind: WeightKind,
  dropOffsetX = 0,
): { nextState: ScaleRoundState; dropped: DroppedWeight | null } {
  if (state.status !== 'playing' || state.drops.length >= state.config.maxDrops) {
    return { nextState: state, dropped: null };
  }

  const dropIndex = state.drops.length;
  const clampedOffset = Math.max(-0.85, Math.min(0.85, dropOffsetX));
  let actualWeight = 2.5;
  let geodeOutcome: GeodeOutcome | undefined;

  if (kind === 'nugget') {
    actualWeight = 2.5;
  } else if (kind === 'bar') {
    actualWeight = 5.0;
  } else {
    // Deterministic seeded roll per (round seed + drop index)
    const geodeRng = createRng(state.seed * 31 + (dropIndex + 1) * 997);
    const roll = geodeRng.next();
    const match = GEODE_TABLE.find((entry) => roll <= entry.threshold) ?? GEODE_TABLE[GEODE_TABLE.length - 1];
    geodeOutcome = match.outcome;
    actualWeight = match.outcome.actualWeight;
  }

  const dropped: DroppedWeight = {
    dropIndex,
    kind,
    actualWeight,
    geodeOutcome,
    dropOffsetX: clampedOffset,
  };

  const drops = [...state.drops, dropped];
  const totalWeight = round2(state.totalWeight + actualWeight);
  const fillRatio = totalWeight / state.capacity;
  const tensionBand = getTensionBand(fillRatio, state.config);
  const isGoldenZone = tensionBand === 'golden';
  const dropsLeft = state.config.maxDrops - drops.length;

  if (fillRatio > 1.0) {
    const snappedState: ScaleRoundState = {
      ...state,
      drops,
      totalWeight,
      fillRatio,
      tensionBand: 'snapped',
      isGoldenZone: false,
      status: 'snapped',
      currentBonus: 0,
      finalBonus: 0,
      totalEarned: round2(state.config.baseReviewReward),
      winksDialogue: getWinksLiveDialogue('snapped', dropped, dropsLeft),
      endingHeadline: 'SCALE SNAPPED!',
      endingQuip: `Oof! Tipped past the limit on ${state.product.name}. Good thing Miss Kiss still paid +${state.config.baseReviewReward.toFixed(2)} for your honest review!`,
    };
    return { nextState: snappedState, dropped };
  }

  const currentBonus = calculateBonus(fillRatio, drops.length, state.config);
  const basePlaying: ScaleRoundState = {
    ...state,
    drops,
    totalWeight,
    fillRatio,
    tensionBand,
    isGoldenZone,
    status: 'playing',
    currentBonus,
    finalBonus: 0,
    totalEarned: round2(state.config.baseReviewReward + currentBonus),
    winksDialogue: getWinksLiveDialogue(tensionBand, dropped, dropsLeft),
  };

  // Auto-finalize cleanly if player survives all 5 drops
  if (dropsLeft === 0) {
    return { nextState: cashOutScale(basePlaying), dropped };
  }

  return { nextState: basePlaying, dropped };
}

export function cashOutScale(state: ScaleRoundState): ScaleRoundState {
  if (state.status !== 'playing' || state.drops.length === 0) {
    return state;
  }

  const isEureka = state.isGoldenZone;
  const finalBonus = state.currentBonus;
  const totalEarned = round2(state.config.baseReviewReward + finalBonus);

  return {
    ...state,
    status: isEureka ? 'eureka' : 'won',
    finalBonus,
    totalEarned,
    endingHeadline: isEureka ? 'GOLDEN BALANCE · 2×!' : 'SMART CASH-OUT!',
    endingQuip: isEureka
      ? `Spot-on appraisal! Mr. Winks doubled your haul to +${finalBonus.toFixed(2)} bonus nuggets!`
      : `Too risky for my blood! +${finalBonus.toFixed(2)} bonus nuggets in the satchel!`,
  };
}

/**
 * Deterministic preset builder for the PM/Reviewer drawer to inspect every
 * outcome screen reliably (mirrors MYNER's internal dev menu).
 */
export function buildPresetOutcome(
  preset: 'won' | 'eureka' | 'snapped',
  productOrId: string | HomeProduct,
  review: ReviewContext,
): ScaleRoundState {
  if (preset === 'won') {
    let s = createScaleRound(productOrId, 104201, review);
    s = resolveWeightDrop(s, 'bar', -0.1).nextState;
    s = resolveWeightDrop(s, 'nugget', 0.15).nextState;
    return cashOutScale(s);
  }
  if (preset === 'eureka') {
    const s = createScaleRound(productOrId, 208844, review);
    const targetWeight = round2(s.capacity * 0.92);
    const bonus = calculateBonus(0.92, 3, s.config);
    return {
      ...s,
      drops: [
        { dropIndex: 0, kind: 'bar', actualWeight: 5.0, dropOffsetX: -0.2 },
        { dropIndex: 1, kind: 'bar', actualWeight: 5.0, dropOffsetX: 0.2 },
        { dropIndex: 2, kind: 'nugget', actualWeight: round2(Math.max(0.5, targetWeight - 10)), dropOffsetX: 0 },
      ],
      totalWeight: targetWeight,
      fillRatio: 0.92,
      tensionBand: 'golden',
      isGoldenZone: true,
      status: 'eureka',
      currentBonus: bonus,
      finalBonus: bonus,
      totalEarned: round2(s.config.baseReviewReward + bonus),
      endingHeadline: 'GOLDEN BALANCE · 2×!',
      endingQuip: `Spot-on appraisal! Mr. Winks doubled your haul to +${bonus.toFixed(2)} bonus nuggets!`,
    };
  }
  let s = createScaleRound(productOrId, 309911, review);
  while (s.status === 'playing') {
    s = resolveWeightDrop(s, 'bar', 0.25).nextState;
  }
  return s;
}
