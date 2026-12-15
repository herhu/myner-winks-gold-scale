import { describe, expect, it } from 'vitest';
import { runEconomyHarness } from './harness';
import {
  buildPresetOutcome,
  cashOutScale,
  createScaleRound,
  resolveWeightDrop,
} from './scaleEngine';

describe('scaleEngine deterministic core', () => {
  it('replays identical rounds bit-for-bit from the same seed', () => {
    const a0 = createScaleRound('roast-coffee', 551234);
    const b0 = createScaleRound('roast-coffee', 551234);
    expect(a0.capacity).toBe(b0.capacity);

    const a1 = resolveWeightDrop(a0, 'geode', 0.2).nextState;
    const b1 = resolveWeightDrop(b0, 'geode', 0.2).nextState;
    expect(a1.totalWeight).toBe(b1.totalWeight);
    expect(a1.drops[0].geodeOutcome).toEqual(b1.drops[0].geodeOutcome);
    expect(a1.currentBonus).toBe(b1.currentBonus);
  });

  it('prevents cashing out with zero dropped weights', () => {
    const initial = createScaleRound('berry-seltzer', 123456);
    const attempted = cashOutScale(initial);
    expect(attempted.status).toBe('playing');
    expect(attempted.finalBonus).toBe(0);
  });

  it('preserves guaranteed base review reward on overweight snap', () => {
    let state = createScaleRound('crunch-granola', 777111);
    while (state.status === 'playing') {
      state = resolveWeightDrop(state, 'bar').nextState;
    }
    expect(state.status).toBe('snapped');
    expect(state.finalBonus).toBe(0);
    expect(state.totalEarned).toBe(state.config.baseReviewReward);

    // Further drops after snapping are ignored safely
    const afterSnap = resolveWeightDrop(state, 'nugget').nextState;
    expect(afterSnap.drops.length).toBe(state.drops.length);
  });

  it('auto-finalizes cleanly after surviving the 5th drop', () => {
    // Hefty product + 5 light drops (2.0 * 5 = 10.0 <= min hefty cap 14.5)
    let state = createScaleRound('roast-coffee', 998877);
    for (let i = 0; i < 5; i++) {
      state = resolveWeightDrop(state, 'nugget').nextState;
    }
    expect(state.drops.length).toBe(5);
    expect(state.status).toBe('won');
    expect(state.finalBonus).toBeGreaterThan(0);
  });

  it('generates valid preview presets for all 3 endings', () => {
    const win = buildPresetOutcome('won', 'berry-seltzer', { stars: 4, tagId: 'daily-staple' });
    const eureka = buildPresetOutcome('eureka', 'roast-coffee', { stars: 2, tagId: 'overpriced' });
    const snap = buildPresetOutcome('snapped', 'crunch-granola', { stars: 3, tagId: 'packaging-annoyance' });

    expect(win.status).toBe('won');
    expect(eureka.status).toBe('eureka');
    expect(eureka.finalBonus).toBeGreaterThan(win.finalBonus);
    expect(snap.status).toBe('snapped');
    expect(snap.finalBonus).toBe(0);
  });
});

describe('Deterministic 1,000-Play Economy Harness', () => {
  it('passes all economy and fairness invariants across Cautious, Balanced, and Greedy policies', () => {
    const report = runEconomyHarness(1000, 42);
    for (const inv of report.invariants) {
      expect(inv.passed, `${inv.label}: ${inv.detail}`).toBe(true);
    }
    expect(report.allPassed).toBe(true);
  });
});
