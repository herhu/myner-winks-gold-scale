import { useEffect, useRef, type ReactNode } from 'react';
import { soundEngine } from '../audio/soundEngine';
import type { HistoryEntry } from '../engine/history';
import { NuggetIcon } from './NuggetIcon';

interface MynerPhoneShellProps {
  walletBalance: number;
  walletDelta: number | null;
  weeklyActivities: number;
  history: HistoryEntry[];
  onClearHistory: () => void;
  muted: boolean;
  audioRunning: boolean;
  inspectorOpen: boolean;
  onToggleMute: () => void;
  onToggleInspector: () => void;
  children: ReactNode;
}

export function MynerPhoneShell({
  walletBalance,
  walletDelta,
  weeklyActivities,
  history,
  onClearHistory,
  muted,
  audioRunning,
  inspectorOpen,
  onToggleMute,
  onToggleInspector,
  children,
}: MynerPhoneShellProps) {
  const helpDialogRef = useRef<HTMLDialogElement | null>(null);
  const historyDialogRef = useRef<HTMLDialogElement | null>(null);

  // Light-dismiss fallback for browsers without native <dialog closedby="any">
  useEffect(() => {
    const dialog = helpDialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const openHelp = () => {
    soundEngine.playWoodTap();
    helpDialogRef.current?.showModal();
  };

  const openHistory = () => {
    soundEngine.playWoodTap();
    historyDialogRef.current?.showModal();
  };

  return (
    <main className="phone-shell" aria-label="MYNER App Demo">
      <header className="myner-hud">
        <div className="hud-left">
          <span className="hud-brand">MYNER</span>
          <span className="hud-streak-pill" title="Weekly Activity Streak">
            🔥 {Math.min(5, weeklyActivities)}/5
          </span>
        </div>

        <div className="hud-right">
          <div className="hud-wallet" aria-label={`Gold wallet balance ${walletBalance.toFixed(2)} nuggets`}>
            <NuggetIcon size={17} />
            <span>{walletBalance.toFixed(2)}</span>
            {walletDelta !== null && walletDelta > 0 && (
              <span key={`${walletBalance}-${walletDelta}`} className="hud-wallet-delta">
                +{walletDelta.toFixed(2)}
              </span>
            )}
          </div>

          <button
            type="button"
            className="hud-icon-btn"
            style={{
              background: !muted && audioRunning ? 'var(--gold-bright)' : 'var(--cream)',
            }}
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : audioRunning ? 'Mute audio' : 'Start audio'}
            title={muted ? 'Unmute audio' : audioRunning ? 'Music playing · Click to mute' : 'Click to start music'}
          >
            {muted ? '🔇' : audioRunning ? '🔊' : '🔈'}
          </button>

          <button
            type="button"
            className="hud-icon-btn"
            onClick={openHistory}
            aria-label={`View saved scan and game history (${history.length})`}
            title={`History (${history.length})`}
          >
            📜
          </button>

          <button
            type="button"
            className="hud-icon-btn"
            onClick={openHelp}
            aria-label="How to play Mr. Winks' Gold Scale"
            title="How to play"
          >
            ?
          </button>

          <button
            type="button"
            className="hud-icon-btn hud-inspector-btn"
            style={{
              background: inspectorOpen ? 'var(--gold-bright)' : 'var(--cream)',
            }}
            onClick={() => {
              soundEngine.playWoodTap();
              onToggleInspector();
            }}
            aria-label="Toggle PM and Harness Inspector"
            title="PM & Harness Inspector"
          >
            ⚙
          </button>
        </div>
      </header>

      <div className="phone-body">{children}</div>

      <dialog
        ref={helpDialogRef}
        className="help-dialog"
        aria-labelledby="help-dialog-title"
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        <div className="help-dialog-inner">
          <h1 id="help-dialog-title" className="help-dialog-title">
            How to Play · Mr. Winks’ Gold Scale
          </h1>
          <ol className="help-list">
            <li>
              <strong>Scan & Review Honestly:</strong> Pick a product at home and answer Miss Kiss’s
              2-tap review. Honest 1★ critiques earn the exact same +0.50 base gold as 5★ reviews!
            </li>
            <li>
              <strong>Drop Gold onto the Brass Pan:</strong> Choose a <em>Nugget (+2.5)</em>,{' '}
              <em>Gold Bar (+5.0)</em>, or wild <em>Mystery Geode (???)</em> — or tap directly above
              the right pan to aim!
            </li>
            <li>
              <strong>Read the Brass Beam:</strong> Watch the beam dip & listen to Mr. Winks. Land
              inside the glowing <strong>Golden Balance Zone</strong> to <strong>double (2×)</strong>{' '}
              your payout!
            </li>
            <li>
              <strong>Don’t Get Too Greedy:</strong> Push past the product’s hidden weight limit and
              the brass chain snaps (0.00 game bonus, though you keep your +0.50 review reward).
            </li>
          </ol>
          <form method="dialog">
            <button type="submit" className="myner-btn" autoFocus>
              Got it — Let’s Weigh!
            </button>
          </form>
        </div>
      </dialog>

      <dialog
        ref={historyDialogRef}
        className="help-dialog"
        aria-labelledby="history-dialog-title"
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        <div className="help-dialog-inner">
          <h1 id="history-dialog-title" className="help-dialog-title">
            Saved History ({history.length})
          </h1>
          {history.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--oak-dark)', margin: '4px 0 12px' }}>
              No completed scans yet. Finish a round to save your receipt and nuggets here!
            </p>
          ) : (
            <div style={{ display: 'grid', gap: 8, maxHeight: 280, overflowY: 'auto', margin: '4px 0 12px' }}>
              {history.map((item) => (
                <div
                  key={item.id}
                  style={{
                    background: '#fff',
                    border: '2px solid var(--ink)',
                    borderRadius: 10,
                    padding: '8px 10px',
                    fontSize: 12,
                    display: 'grid',
                    gap: 3,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontWeight: 800 }}>
                    <span>{item.productName}</span>
                    <span style={{ color: '#15803D', whiteSpace: 'nowrap' }}>+{item.earned.toFixed(2)}</span>
                  </div>
                  {(item.storeName || item.unitPrice || item.totalPrice) && (
                    <div style={{ color: 'var(--oak-dark)', fontWeight: 700 }}>
                      {[
                        item.storeName,
                        item.unitPrice ? `Unit ${item.unitPrice}` : null,
                        item.totalPrice ? `Total ${item.totalPrice}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, opacity: 0.78 }}>
                    <span>
                      {item.stars}★ · {item.tagLabel}
                    </span>
                    <span>{new Date(item.at).toLocaleDateString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            {history.length > 0 && (
              <button
                type="button"
                className="myner-btn is-secondary"
                onClick={() => {
                  soundEngine.playWoodTap();
                  onClearHistory();
                }}
              >
                Clear
              </button>
            )}
            <form method="dialog" style={{ flex: 1 }}>
              <button type="submit" className="myner-btn" style={{ width: '100%' }} autoFocus>
                Close
              </button>
            </form>
          </div>
        </div>
      </dialog>
    </main>
  );
}
