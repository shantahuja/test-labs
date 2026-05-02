'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * Cadence resolver — maps today's date to the union of test folders that
 * a nightly cron should run.
 *
 * Driven entirely by `coverage-matrix.json`:
 *
 *   nightlyFolders.folders   - run every night
 *   weeklyFolders.folders    - run additionally on Mondays
 *   biweeklyFolders.folders  - run additionally on Mondays in odd ISO weeks
 *
 * Why ISO weeks: deterministic + week numbering is well-defined across
 * year boundaries (week 1 contains Jan 4). Parity flips naturally; flip
 * `BIWEEKLY_PARITY` to 0 to switch to even weeks if priorities change.
 *
 * Pure module — no I/O outside `loadCiRelease`. Easy to unit-test by
 * passing in a fixed date.
 */

const BIWEEKLY_PARITY = 1; // 1 = odd ISO weeks, 0 = even

/**
 * Compute the ISO 8601 week number for a date (1-53). Uses the Thursday
 * convention: the week containing Thursday is the canonical week for
 * that date. Operates entirely in UTC to avoid timezone drift around
 * midnight.
 *
 * @param {Date} date
 * @returns {number}
 */
function getISOWeekNumber(date) {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
  // Shift to the Thursday of the same ISO week.
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
}

function isBiweeklyMonday(now) {
  if (now.getUTCDay() !== 1) return false;
  return getISOWeekNumber(now) % 2 === BIWEEKLY_PARITY;
}

/**
 * Resolve today's folder list from a ci-release config object.
 *
 * Folders are de-duplicated while preserving first-occurrence order.
 *
 * @param {object} ciRelease       Parsed coverage-matrix.json
 * @param {Date}   [now]           Override for tests; defaults to new Date()
 * @returns {{folders: string[], includedCadences: string[]}}
 */
function foldersForToday(ciRelease, now = new Date()) {
  const nightly = (ciRelease?.nightlyFolders?.folders || []).slice();
  const weekly = (ciRelease?.weeklyFolders?.folders || []).slice();
  const biweekly = (ciRelease?.biweeklyFolders?.folders || []).slice();

  const isMonday = now.getUTCDay() === 1;
  const isBiweekly = isBiweeklyMonday(now);

  const includedCadences = ['nightly'];
  const out = [...nightly];
  if (isMonday) {
    includedCadences.push('weekly');
    out.push(...weekly);
  }
  if (isBiweekly) {
    includedCadences.push('biweekly');
    out.push(...biweekly);
  }

  const seen = new Set();
  const dedup = [];
  for (const f of out) {
    if (!seen.has(f)) {
      seen.add(f);
      dedup.push(f);
    }
  }

  return {folders: dedup, includedCadences};
}

function loadCiRelease(repoRoot = path.resolve(__dirname, '..')) {
  const file = path.join(repoRoot, 'coverage-matrix.json');
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new Error(`Cannot read ${file}: ${err.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Malformed JSON in ${file}: ${err.message}`);
  }
}

// CLI: `node runner/schedule.cjs [--comma|--json|--cadences]`
if (require.main === module) {
  const arg = process.argv[2] || '--comma';
  const ciRelease = loadCiRelease();
  const now = new Date();
  const {folders, includedCadences} = foldersForToday(ciRelease, now);

  if (arg === '--json') {
    process.stdout.write(
      JSON.stringify(
        {
          folders,
          includedCadences,
          isoWeek: getISOWeekNumber(now),
          utcDay: now.getUTCDay(),
          now: now.toISOString()
        },
        null,
        2
      ) + '\n'
    );
  } else if (arg === '--cadences') {
    process.stdout.write(includedCadences.join(',') + '\n');
  } else {
    process.stdout.write(folders.join(',') + '\n');
  }
}

module.exports = {
  BIWEEKLY_PARITY,
  getISOWeekNumber,
  isBiweeklyMonday,
  foldersForToday,
  loadCiRelease
};
