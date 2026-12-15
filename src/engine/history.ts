import type { ScaleRoundState } from './scaleEngine';

export const GAME_STORAGE_KEY = 'myner-gold-scale-v1';
export const MAX_HISTORY_ENTRIES = 50;

export interface HistoryEntry {
  id: string;
  at: string;
  productName: string;
  storeName?: string;
  unitPrice?: string;
  totalPrice?: string;
  stars: number;
  tagLabel: string;
  earned: number;
  status: ScaleRoundState['status'];
}

export interface PersistedGameState {
  walletBalance: number;
  weeklyActivities: number;
  streakWeeks: number;
  history: HistoryEntry[];
}

export const DEFAULT_PERSISTED_STATE: PersistedGameState = {
  walletBalance: 34.51,
  weeklyActivities: 2,
  streakWeeks: 1,
  history: [],
};

export function loadPersistedState(): PersistedGameState {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_PERSISTED_STATE };
    const raw = localStorage.getItem(GAME_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PERSISTED_STATE };
    const parsed = JSON.parse(raw) as Partial<PersistedGameState>;
    return {
      walletBalance:
        typeof parsed.walletBalance === 'number' && Number.isFinite(parsed.walletBalance)
          ? parsed.walletBalance
          : DEFAULT_PERSISTED_STATE.walletBalance,
      weeklyActivities:
        typeof parsed.weeklyActivities === 'number' && parsed.weeklyActivities >= 1
          ? Math.min(5, Math.floor(parsed.weeklyActivities))
          : DEFAULT_PERSISTED_STATE.weeklyActivities,
      streakWeeks:
        typeof parsed.streakWeeks === 'number' && parsed.streakWeeks >= 1
          ? Math.floor(parsed.streakWeeks)
          : DEFAULT_PERSISTED_STATE.streakWeeks,
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY_ENTRIES) : [],
    };
  } catch {
    return { ...DEFAULT_PERSISTED_STATE };
  }
}

export function savePersistedState(state: PersistedGameState): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      GAME_STORAGE_KEY,
      JSON.stringify({
        ...state,
        history: state.history.slice(0, MAX_HISTORY_ENTRIES),
      }),
    );
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

export function prependHistoryEntry(
  history: HistoryEntry[],
  entry: HistoryEntry,
): HistoryEntry[] {
  return [entry, ...history].slice(0, MAX_HISTORY_ENTRIES);
}
