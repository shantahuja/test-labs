'use strict';

/**
 * Release config — what to run when invoked with `--<release-name>`.
 *
 * Each release lists the test FOLDERS it activates. `tests/shared/` is
 * the conventional home for evergreen tests that run on every release;
 * `tests/<release-name>/` is the conventional home for tests specific to
 * a single release.
 *
 * `pnpm test --may` (for example) runs every batch defined in
 * `batches.cjs`, but only picks up `.spec.js` files under the folders
 * listed for that release.
 *
 * Adding a release: add a new top-level key. Keys can be anything —
 * `may`, `june`, `3.0.1`, `2026-q2`, `zurich-patch9` — they all map to
 * CLI flags identically. The flag name is whatever you put in the key.
 *
 * Instance binding: set `instance: '<label>'` to force tests for that
 * release to run against a specific instance from `targets.cjs`.
 * Without it, normal instance selection applies (primary > secondary > ...).
 *
 * Inheriting: `extends: '<other-release-name>'` reuses another release's
 * folders as a base. Useful when the next release is "everything from the
 * previous one plus a new folder".
 *
 * The default scaffold ships with one example release. Replace / extend
 * to match your team's calendar.
 */

const RELEASES = {
  // Example release. Replace with your real release names.
  // Removing / renaming this entry has no effect unless you wire it into
  // coverage-matrix.json's cadence blocks too.
  next: {
    description: 'Next release validation (placeholder)',
    folders: ['shared', 'next']
  }
};

function getReleaseNames() {
  return Object.keys(RELEASES);
}

function resolveRelease(name) {
  const r = RELEASES[name];
  if (!r) return null;
  if (r.extends) {
    const base = resolveRelease(r.extends);
    if (!base) {
      throw new Error(
        `release "${name}" extends unknown release "${r.extends}"`
      );
    }
    return {
      ...base,
      ...r,
      folders: [
        ...new Set([...(base.folders || []), ...(r.folders || [])])
      ]
    };
  }
  return {...r, folders: [...(r.folders || [])]};
}

/**
 * Returns the list of test folders for a release (e.g. ['shared', 'next']).
 * Returns null if the release name is unknown.
 */
function getReleaseFolders(name) {
  const r = resolveRelease(name);
  return r ? r.folders : null;
}

module.exports = {RELEASES, getReleaseNames, resolveRelease, getReleaseFolders};
