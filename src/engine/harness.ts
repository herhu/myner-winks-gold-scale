import { HOME_PRODUCTS, SENTIMENT_TAGS } from './catalog';
import { createRng } from './prng';
import {
  cashOutScale,
  createScaleRound,
  DEFAULT_ECONOMY_CONFIG,
  resolveWeightDrop,
  round2,
  type EconomyConfig,
  type ScaleRoundState,
  type WeightKind,
} from './scaleEngine';

export type PlayerPolicyId = 'cautious' | 'balanced' | 'greedy';

export interface PolicySimulationSummary {
  policy: PlayerPolicyId;
  label: string;
  rounds: number;
  winRate: number; // % (won + eureka)
  eurekaRate: number; // % (2x Golden Balance)
  snapRate: number; // % (bust)
  avgBonus: number; // mean bonus nuggets per round
  avgTotalEarned: number; // base + bonus
  maxBonus: number;
  avgDrops: number;
}

export interface HarnessInvariant {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface EconomyHarnessReport {
  iterations: number;
  baseSeed: number;
  durationMs: number;
  policies: PolicySimulationSummary[];
  invariants: HarnessInvariant[];
  allPassed: boolean;
}

/**
 * Policy decision function using ONLY observable UI cues (tension band,
 * product weight tier clue, drops used) — never peeking at hidden `capacity`.
 */
function chooseAction(
  policy: PlayerPolicyId,
  state: ScaleRoundState,
  rngNext: () => number,
): { type: 'cashout' } | { type: 'drop'; kind: WeightKind } {
  const drops = state.drops.length;
  const band = state.tensionBand;
  const tier = state.product.tier;

  if (drops === 0) {
    if (policy === 'cautious') return { type: 'drop', kind: 'nugget' };
    if (policy === 'greedy') return { type: 'drop', kind: rngNext() < 0.7 ? 'bar' : 'geode' };
    return { type: 'drop', kind: tier === 'light' ? 'nugget' : 'bar' };
  }

  // Always cash out on Golden Balance for cautious & balanced players
  if (state.isGoldenZone) {
    if (policy === 'greedy' && drops < 4 && rngNext() < 0.35) {
      return { type: 'drop', kind: 'nugget' };
    }
    return { type: 'cashout' };
  }

  if (policy === 'cautious') {
    if (band === 'strained' || drops >= 3) return { type: 'cashout' };
    if (band === 'warming' && tier === 'light' && drops >= 2) return { type: 'cashout' };
    return { type: 'drop', kind: 'nugget' };
  }

  if (policy === 'balanced') {
    if (band === 'strained') {
      // Half the time push with a careful nugget/geode to chase 2x Golden Balance
      if (rngNext() < 0.55) {
        return { type: 'drop', kind: rngNext() < 0.75 ? 'nugget' : 'geode' };
      }
      return { type: 'cashout' };
    }
    if (band === 'warming') {
      if (tier === 'hefty' && drops === 1) return { type: 'drop', kind: 'bar' };
      return { type: 'drop', kind: rngNext() < 0.25 ? 'geode' : 'nugget' };
    }
    return { type: 'drop', kind: tier === 'light' ? 'nugget' : 'bar' };
  }

  // Greedy policy chases big bars and mystery geodes
  if (band === 'strained') {
    return { type: 'drop', kind: rngNext() < 0.55 ? 'bar' : 'geode' };
  }
  return { type: 'drop', kind: rngNext() < 0.65 ? 'bar' : 'geode' };
}

function simulateSingleRound(
  policy: PlayerPolicyId,
  roundSeed: number,
  config: EconomyConfig,
): ScaleRoundState {
  const rng = createRng(roundSeed ^ 0x9e3779b9);
  const product = rng.pick(HOME_PRODUCTS);
  const tag = rng.pick(SENTIMENT_TAGS);
  let state = createScaleRound(product.id, roundSeed, { stars: 4, tagId: tag.id }, config);

  let guard = 0;
  while (state.status === 'playing' && guard < 10) {
    guard++;
    const action = chooseAction(policy, state, rng.next);
    if (action.type === 'cashout') {
      state = cashOutScale(state);
    } else {
      state = resolveWeightDrop(state, action.kind, rng.range(-0.4, 0.4)).nextState;
    }
  }
  return state;
}

export function runEconomyHarness(
  iterations = 1000,
  baseSeed = 42,
  config: EconomyConfig = DEFAULT_ECONOMY_CONFIG,
): EconomyHarnessReport {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const policyDefs: readonly { id: PlayerPolicyId; label: string }[] = [
    { id: 'cautious', label: 'Cautious' },
    { id: 'balanced', label: 'Balanced' },
    { id: 'greedy', label: 'Greedy' },
  ];

  let anyInvalidNumber = false;
  const policies: PolicySimulationSummary[] = [];

  for (const def of policyDefs) {
    let wins = 0;
    let eurekas = 0;
    let snaps = 0;
    let totalBonus = 0;
    let totalEarned = 0;
    let maxBonus = 0;
    let totalDrops = 0;

    for (let i = 0; i < iterations; i++) {
      const roundSeed = baseSeed + i * 7919;
      const finalState = simulateSingleRound(def.id, roundSeed, config);

      if (
        !Number.isFinite(finalState.finalBonus) ||
        finalState.finalBonus < 0 ||
        finalState.finalBonus > config.maxBonusPayout ||
        !Number.isFinite(finalState.totalEarned)
      ) {
        anyInvalidNumber = true;
      }

      if (finalState.status === 'won') wins++;
      else if (finalState.status === 'eureka') eurekas++;
      else snaps++;

      totalBonus += finalState.finalBonus;
      totalEarned += finalState.totalEarned;
      maxBonus = Math.max(maxBonus, finalState.finalBonus);
      totalDrops += finalState.drops.length;
    }

    policies.push({
      policy: def.id,
      label: def.label,
      rounds: iterations,
      winRate: round2(((wins + eurekas) / iterations) * 100),
      eurekaRate: round2((eurekas / iterations) * 100),
      snapRate: round2((snaps / iterations) * 100),
      avgBonus: round2(totalBonus / iterations),
      avgTotalEarned: round2(totalEarned / iterations),
      maxBonus: round2(maxBonus),
      avgDrops: round2(totalDrops / iterations),
    });
  }

  // Determinism check: replaying seed 42 yields bit-for-bit identical payout
  const replayA = simulateSingleRound('balanced', baseSeed + 7919 * 13, config);
  const replayB = simulateSingleRound('balanced', baseSeed + 7919 * 13, config);
  const seedDeterministic =
    replayA.status === replayB.status &&
    replayA.finalBonus === replayB.finalBonus &&
    replayA.capacity === replayB.capacity &&
    replayA.drops.length === replayB.drops.length;

  const cautious = policies[0];
  const balanced = policies[1];
  const greedy = policies[2];

  const invariants: HarnessInvariant[] = [
    {
      id: 'determinism',
      label: 'Seed Replay Determinism',
      passed: seedDeterministic,
      detail: seedDeterministic
        ? `Identical state & payout (+${replayA.finalBonus.toFixed(2)}) across replays`
        : 'Replay divergence detected',
    },
    {
      id: 'bounds',
      label: 'Payout Bounds & No NaN',
      passed: !anyInvalidNumber,
      detail: !anyInvalidNumber
        ? `All ${iterations * 3} plays bounded within [0.00, ${config.maxBonusPayout.toFixed(2)}]`
        : 'Out-of-bounds payout detected',
    },
    {
      id: 'outcomes',
      label: 'Variable Outcomes Reachable',
      passed: balanced.winRate > 30 && balanced.eurekaRate >= 10 && balanced.snapRate >= 10,
      detail: `Balanced: ${balanced.winRate}% win · ${balanced.eurekaRate}% 2× Eureka · ${balanced.snapRate}% snap`,
    },
    {
      id: 'ev-budget',
      label: 'Balanced EV Within Budget',
      passed: balanced.avgBonus >= 1.5 && balanced.avgBonus <= 5.2,
      detail: `Avg bonus ${balanced.avgBonus.toFixed(2)} nuggets (target 1.50–5.20)`,
    },
    {
      id: 'risk-gradient',
      label: 'Risk Gradient (Greedy Busts > Cautious)',
      passed: greedy.snapRate > cautious.snapRate && cautious.winRate > greedy.winRate,
      detail: `Snap rate: Cautious ${cautious.snapRate}% < Greedy ${greedy.snapRate}%`,
    },
  ];

  const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    iterations,
    baseSeed,
    durationMs: round2(end - start),
    policies,
    invariants,
    allPassed: invariants.every((inv) => inv.passed),
  };
}
