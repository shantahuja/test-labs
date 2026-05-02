import {describe, it, expect} from 'vitest';
import {
  getISOWeekNumber,
  isBiweeklyMonday,
  foldersForToday
} from '../schedule.cjs';

describe('schedule', () => {
  describe('getISOWeekNumber', () => {
    it('week 1 contains Jan 4 (ISO definition)', () => {
      expect(getISOWeekNumber(new Date(Date.UTC(2026, 0, 4)))).toBe(1);
    });

    it('returns 53 for years ending late', () => {
      // 2020 has 53 ISO weeks
      expect(getISOWeekNumber(new Date(Date.UTC(2020, 11, 31)))).toBe(53);
    });

    it('weekend Sunday rolls back into the prior ISO week', () => {
      // Sun Jan 5 2025 is in ISO week 1 of 2025 (Jan 5 = Sun, Mon Dec 30 2024 = ISO 2025 W1 start)
      const result = getISOWeekNumber(new Date(Date.UTC(2025, 0, 5)));
      expect(result).toBe(1);
    });
  });

  describe('isBiweeklyMonday', () => {
    it('Monday in odd ISO week is biweekly', () => {
      // Mon May 5 2025 = ISO week 19 (odd)
      expect(isBiweeklyMonday(new Date(Date.UTC(2025, 4, 5)))).toBe(true);
    });

    it('Monday in even ISO week is NOT biweekly', () => {
      // Mon May 12 2025 = ISO week 20 (even)
      expect(isBiweeklyMonday(new Date(Date.UTC(2025, 4, 12)))).toBe(false);
    });

    it('Tuesday is never biweekly', () => {
      expect(isBiweeklyMonday(new Date(Date.UTC(2025, 4, 6)))).toBe(false);
    });
  });

  describe('foldersForToday', () => {
    const ciRelease = {
      nightlyFolders: {folders: ['shared']},
      weeklyFolders: {folders: ['weekly-only']},
      biweeklyFolders: {folders: ['archived']}
    };

    it('Tuesday: nightly only', () => {
      // Tue May 6 2025
      const r = foldersForToday(ciRelease, new Date(Date.UTC(2025, 4, 6)));
      expect(r.folders).toEqual(['shared']);
      expect(r.includedCadences).toEqual(['nightly']);
    });

    it('Monday in even week: nightly + weekly', () => {
      // Mon May 12 2025 = even ISO week
      const r = foldersForToday(ciRelease, new Date(Date.UTC(2025, 4, 12)));
      expect(r.folders).toEqual(['shared', 'weekly-only']);
      expect(r.includedCadences).toEqual(['nightly', 'weekly']);
    });

    it('Monday in odd week: nightly + weekly + biweekly', () => {
      // Mon May 5 2025 = odd ISO week
      const r = foldersForToday(ciRelease, new Date(Date.UTC(2025, 4, 5)));
      expect(r.folders).toEqual(['shared', 'weekly-only', 'archived']);
      expect(r.includedCadences).toEqual(['nightly', 'weekly', 'biweekly']);
    });

    it('deduplicates folders that appear in multiple cadence blocks', () => {
      const cfg = {
        nightlyFolders: {folders: ['shared', 'common']},
        weeklyFolders: {folders: ['common', 'weekly']},
        biweeklyFolders: {folders: []}
      };
      const r = foldersForToday(cfg, new Date(Date.UTC(2025, 4, 12)));
      expect(r.folders).toEqual(['shared', 'common', 'weekly']);
    });

    it('empty config produces empty folders', () => {
      const r = foldersForToday({}, new Date(Date.UTC(2025, 4, 6)));
      expect(r.folders).toEqual([]);
      expect(r.includedCadences).toEqual(['nightly']);
    });
  });
});
