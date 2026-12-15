import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PERSISTED_STATE,
  MAX_HISTORY_ENTRIES,
  loadPersistedState,
  prependHistoryEntry,
  savePersistedState,
  type HistoryEntry,
} from './history';

describe('history persistence', () => {
  it('returns default state when localStorage is unavailable', () => {
    expect(loadPersistedState()).toEqual(DEFAULT_PERSISTED_STATE);
    expect(() => savePersistedState(DEFAULT_PERSISTED_STATE)).not.toThrow();
  });

  it('prepends newest entry first and caps at MAX_HISTORY_ENTRIES', () => {
    let list: HistoryEntry[] = [];
    for (let i = 0; i < MAX_HISTORY_ENTRIES + 5; i++) {
      list = prependHistoryEntry(list, {
        id: `id-${i}`,
        at: new Date().toISOString(),
        productName: `Item ${i}`,
        storeName: 'ORLEN HUNGARY KFT.',
        unitPrice: '569 Ft',
        totalPrice: '18 436 Ft',
        stars: 5,
        tagLabel: 'Worth it',
        earned: 1.5,
        status: 'won',
      });
    }
    expect(list).toHaveLength(MAX_HISTORY_ENTRIES);
    expect(list[0].id).toBe(`id-${MAX_HISTORY_ENTRIES + 4}`);
  });
});
