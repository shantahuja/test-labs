#!/usr/bin/env node
'use strict';

/**
 * Scheduled runner — entry point for the nightly cron job.
 *
 * Pipeline:
 *   1. Resolve folders for today via schedule.cjs.
 *   2. If no folders fire (shouldn't happen — `nightlyFolders` should
 *      always have at least one entry), exit 0 with a message.
 *   3. Split folders into two buckets:
 *        a. Base folders — nightly/weekly/unbound-biweekly — run as one
 *           launcher invocation with E2E_RELEASE_FOLDERS set.
 *        b. Instance-bound release folders — each biweekly folder that maps
 *           to a release with an `instance:` binding. Each runs as a
 *           separate `--<release-name>` invocation so the launcher can
 *           apply the correct instance + credentials.
 *   4. After all launcher runs finish, run the check-versions probe.
 *   5. Exit with the worst exit code from all launcher runs.
 *
 * Why separate runs for bound releases:
 *   The launcher only resolves instance binding when `--<release-name>` is
 *   passed. When E2E_RELEASE_FOLDERS is pre-set from outside, the launcher
 *   has no way to know which folders need specific instances.
 *
 * Notification: NOT done here. Wire it into your CI's post-stage if you
 * want a Teams/Slack card on every scheduled run.
 *
 * Exit code: worst (max) of all launcher runs.
 */

const path = require('node:path');
const {spawn} = require('node:child_process');

const {foldersForToday, loadCiRelease} = require('./schedule.cjs');
const {getReleaseNames, resolveRelease} = require('./releases.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');

function runNode(script, args = [], extraEnv = {}) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      env: {...process.env, ...extraEnv}
    });
    child.on('exit', code => resolve(code == null ? 1 : code));
    child.on('error', err => {
      console.error(`[schedule] failed to spawn ${script}:`, err.message);
      resolve(1);
    });
  });
}

/**
 * Given the full list of active folders for today, split them into:
 *   - baseFolders: folders with no instance binding (run together)
 *   - boundReleases: release names whose folder set is fully contained in
 *     activeFolders AND the release has an `instance:` binding
 *
 * A release is included only when ALL its folders appear in activeFolders
 * (i.e. its cadence fired today). Its folders are then excluded from
 * baseFolders to avoid double-running them without instance context.
 */
function splitFolders(activeFolders) {
  const activeSet = new Set(activeFolders);
  const boundReleases = [];
  const boundFolders = new Set();

  for (const name of getReleaseNames()) {
    const rel = resolveRelease(name);
    if (!rel?.instance) continue;
    const relFolders = rel.folders || [];
    if (relFolders.length === 0) continue;
    if (relFolders.every(f => activeSet.has(f))) {
      boundReleases.push(name);
      for (const f of relFolders) boundFolders.add(f);
    }
  }

  const baseFolders = activeFolders.filter(f => !boundFolders.has(f));
  return {baseFolders, boundReleases};
}

async function main() {
  const ciRelease = loadCiRelease(REPO_ROOT);
  const now = new Date();
  const {folders, includedCadences} = foldersForToday(ciRelease, now);

  console.log('━'.repeat(60));
  console.log(`Scheduled run @ ${now.toISOString()}`);
  console.log(`  cadences: ${includedCadences.join(', ')}`);
  console.log(`  folders : ${folders.length ? folders.join(', ') : '(none)'}`);
  console.log('━'.repeat(60));

  if (folders.length === 0) {
    console.log('[schedule] No folders resolved for today — nothing to run.');
    process.exit(0);
  }

  const {baseFolders, boundReleases} = splitFolders(folders);

  if (boundReleases.length > 0) {
    console.log(`  base    : ${baseFolders.length ? baseFolders.join(', ') : '(none)'}`);
    console.log(`  bound   : ${boundReleases.map(r => `--${r}`).join(', ')}`);
  }
  console.log('');

  const LAUNCHER = path.join(REPO_ROOT, 'runner/launcher.cjs');
  const exitCodes = [];

  // Run bound releases FIRST so the base run writes last.
  // Each launcher run clears and rewrites target/batch-results/ and
  // summary.json — running base last means summary.json reflects the
  // full shared coverage, not a single patch-stream test.
  for (const releaseName of boundReleases) {
    console.log(`[schedule] Bound release run — --${releaseName}`);
    const code = await runNode(LAUNCHER, [`--${releaseName}`]);
    exitCodes.push(code);
  }

  if (baseFolders.length > 0) {
    console.log(`\n[schedule] Base run — folders: ${baseFolders.join(', ')}`);
    const code = await runNode(LAUNCHER, [], {E2E_RELEASE_FOLDERS: baseFolders.join(',')});
    exitCodes.push(code);
  }

  // Probe AFTER the run so the version is the last line in the log.
  await runNode(path.join(REPO_ROOT, 'scripts/check-versions.cjs'), []);

  process.exit(Math.max(...exitCodes, 0));
}

if (require.main === module) {
  main().catch(err => {
    console.error('[schedule] crashed:', err);
    process.exit(1);
  });
}

module.exports = {main, splitFolders};
