import { useEffect, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { runEconomyHarness, type EconomyHarnessReport } from '../engine/harness';
import type { ScaleRoundState } from '../engine/scaleEngine';

export type DemoStep = 'scan' | 'review' | 'scale' | 'ending' | 'receipt' | 'streak';

interface ReviewerInspectorProps {
  open: boolean;
  onToggleOpen: () => void;
  currentStep: DemoStep;
  roundState: ScaleRoundState;
  onJumpStep: (step: DemoStep) => void;
  onTriggerPreset: (preset: 'won' | 'eureka' | 'snapped') => void;
  onApplySeed: (seed: number) => void;
  onFreshSeed: () => void;
}

type InspectorTab = 'controls' | 'harness' | 'thesis';

export function ReviewerInspector({
  open,
  onToggleOpen,
  currentStep,
  roundState,
  onJumpStep,
  onTriggerPreset,
  onApplySeed,
  onFreshSeed,
}: ReviewerInspectorProps) {
  const [tab, setTab] = useState<InspectorTab>('controls');
  const [seedInput, setSeedInput] = useState(String(roundState.seed));
  const [harnessReport, setHarnessReport] = useState<EconomyHarnessReport | null>(null);

  useEffect(() => {
    setSeedInput(String(roundState.seed));
  }, [roundState.seed]);

  const handleRunHarness = () => {
    soundEngine.playWoodTap();
    setHarnessReport(runEconomyHarness(1000, 42));
  };

  if (!open) {
    return (
      <button
        type="button"
        className="inspector-fab"
        onClick={() => {
          soundEngine.playWoodTap();
          onToggleOpen();
        }}
        aria-expanded="false"
      >
        <span className="inspector-fab-dot" aria-hidden="true" />
        <span>PM & Harness</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        className="inspector-fab"
        onClick={() => {
          soundEngine.playWoodTap();
          onToggleOpen();
        }}
        aria-expanded="true"
      >
        <span>✕ Hide Inspector</span>
      </button>

      <aside className="inspector-panel" aria-label="Product Manager and Deterministic Harness Inspector">
        <div className="inspector-header">
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 16, color: 'var(--gold-bright)' }}>
              MYNER · Demo & Harness
            </div>
            <div style={{ fontSize: 11, opacity: 0.8 }}>
              Step: <strong>{currentStep}</strong> · Seed #{roundState.seed}
            </div>
          </div>
          <button
            type="button"
            className="hud-icon-btn"
            onClick={onToggleOpen}
            aria-label="Close inspector"
          >
            ✕
          </button>
        </div>

        <div className="inspector-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'controls'}
            className={`inspector-tab ${tab === 'controls' ? 'is-active' : ''}`}
            onClick={() => setTab('controls')}
          >
            Demo Flows
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'harness'}
            className={`inspector-tab ${tab === 'harness' ? 'is-active' : ''}`}
            onClick={() => {
              setTab('harness');
              if (!harnessReport) setHarnessReport(runEconomyHarness(1000, 42));
            }}
          >
            1k Harness
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'thesis'}
            className={`inspector-tab ${tab === 'thesis' ? 'is-active' : ''}`}
            onClick={() => setTab('thesis')}
          >
            Why It Wins
          </button>
        </div>

        <div className="inspector-body">
          {tab === 'controls' && (
            <>
              <div>
                <h3 className="inspector-section-title">Jump to Activity Step</h3>
                <div className="inspector-btn-grid">
                  <button type="button" className="inspector-mini-btn" onClick={() => onJumpStep('scan')}>
                    1. Scan Product
                  </button>
                  <button type="button" className="inspector-mini-btn" onClick={() => onJumpStep('review')}>
                    2. Miss Kiss Review
                  </button>
                  <button type="button" className="inspector-mini-btn" onClick={() => onJumpStep('scale')}>
                    3. Gold Scale Game
                  </button>
                  <button type="button" className="inspector-mini-btn" onClick={() => onJumpStep('receipt')}>
                    4. Receipt Summary
                  </button>
                </div>
              </div>

              <div>
                <h3 className="inspector-section-title">Preview Outcomes (like Receipt Mine dev menu)</h3>
                <div className="inspector-btn-grid">
                  <button type="button" className="inspector-mini-btn" onClick={() => onTriggerPreset('won')}>
                    🪙 Exit: Cash Out
                  </button>
                  <button type="button" className="inspector-mini-btn" onClick={() => onTriggerPreset('eureka')}>
                    ✦ Exit: 2× Golden
                  </button>
                  <button type="button" className="inspector-mini-btn" onClick={() => onTriggerPreset('snapped')}>
                    💥 Exit: Chain Snap
                  </button>
                  <button type="button" className="inspector-mini-btn" onClick={() => onJumpStep('streak')}>
                    🔥 Weekly Streak
                  </button>
                </div>
              </div>

              <div>
                <h3 className="inspector-section-title">Deterministic Seed Replay</h3>
                <div className="seed-row">
                  <input
                    className="seed-input"
                    value={seedInput}
                    onChange={(e) => setSeedInput(e.target.value)}
                    aria-label="Round seed"
                  />
                  <button
                    type="button"
                    className="inspector-mini-btn"
                    onClick={() => {
                      const parsed = Number.parseInt(seedInput, 10);
                      if (Number.isFinite(parsed)) onApplySeed(parsed);
                    }}
                  >
                    Replay
                  </button>
                  <button
                    type="button"
                    className="inspector-mini-btn"
                    onClick={() => {
                      onFreshSeed();
                    }}
                  >
                    New
                  </button>
                </div>
                <div style={{ marginTop: 8, fontSize: 11.5, color: '#5c4d41' }}>
                  Hidden capacity (debug peek): <strong>{roundState.capacity.toFixed(1)}</strong> ·
                  Current load: <strong>{roundState.totalWeight.toFixed(1)}</strong> (
                  {Math.round(roundState.fillRatio * 100)}%)
                </div>
              </div>
            </>
          )}

          {tab === 'harness' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div>
                  <h3 className="inspector-section-title" style={{ marginBottom: 2 }}>
                    Test Non-Deterministic Deterministically
                  </h3>
                  <div style={{ fontSize: 11.5, color: '#5c4d41' }}>
                    3,000 simulated rounds (1k × 3 policies) from observable UI cues only.
                  </div>
                </div>
                <button type="button" className="inspector-mini-btn" onClick={handleRunHarness}>
                  Re-run
                </button>
              </div>

              {harnessReport && (
                <>
                  <table className="harness-table">
                    <thead>
                      <tr>
                        <th>Policy</th>
                        <th>Win%</th>
                        <th>2×%</th>
                        <th>Snap%</th>
                        <th>Avg EV</th>
                      </tr>
                    </thead>
                    <tbody>
                      {harnessReport.policies.map((p) => (
                        <tr key={p.policy}>
                          <td>{p.label}</td>
                          <td>{p.winRate.toFixed(1)}%</td>
                          <td>{p.eurekaRate.toFixed(1)}%</td>
                          <td>{p.snapRate.toFixed(1)}%</td>
                          <td>{p.avgBonus.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="invariant-list">
                    {harnessReport.invariants.map((inv) => (
                      <div key={inv.id} className={`invariant-item ${inv.passed ? '' : 'is-fail'}`}>
                        <span>{inv.passed ? '✅' : '❌'}</span>
                        <div>
                          <strong>{inv.label}</strong>
                          <div style={{ fontSize: 11, color: '#475569' }}>{inv.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div style={{ fontSize: 11, color: '#6b5a4d' }}>
                    Completed in <strong>{harnessReport.durationMs.toFixed(1)} ms</strong> · Base
                    seed #{harnessReport.baseSeed}
                  </div>
                </>
              )}
            </>
          )}

          {tab === 'thesis' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, lineHeight: 1.42 }}>
              <div className="comic-card" style={{ padding: 10, boxShadow: '0 2px 0 var(--ink)' }}>
                <strong>1. Free & Fun for Members → Cleaner Data for Brands</strong>
                <p style={{ margin: '4px 0 0', color: '#4a3c31' }}>
                  Review apps suffer from fake 5★ farming. Miss Kiss & Mr. Winks explicitly reward
                  honest 1★ critiques with full assay weight, giving MYNER’s CPG brand clients
                  unbiased, high-signal product feedback.
                </p>
              </div>

              <div className="comic-card" style={{ padding: 10, boxShadow: '0 2px 0 var(--ink)' }}>
                <strong>2. Chaotic Feel × Perceptual Agency (Not Blind RNG)</strong>
                <p style={{ margin: '4px 0 0', color: '#4a3c31' }}>
                  Real 2D Matter.js physics (colliding gold, cracking geodes, literal chain-snap
                  explosions) paired with honest beam-tilt cues beats passive scratch/wheel gimmicks.
                </p>
              </div>

              <div className="comic-card" style={{ padding: 10, boxShadow: '0 2px 0 var(--ink)' }}>
                <strong>3. Phase 1 Demo → Phase 2 Production Ready</strong>
                <p style={{ margin: '4px 0 0', color: '#4a3c31' }}>
                  All reward math lives in framework-agnostic <code>scaleEngine.ts</code> with
                  seeded PRNG and a 1,000-play Economy Harness. In Phase 2, swap the Canvas view for
                  native Rive/Skia without touching a single line of economy logic.
                </p>
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
