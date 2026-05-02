'use strict';

/**
 * Group definitions for test-labs.
 *
 * A group is a semantic cluster of specs that run together — `dom` for
 * browser-driven page tests, `records` for backend record/sysprop gates,
 * `http` for raw endpoint plumbing.
 *
 * Groups execute SEQUENTIALLY via the runner (never in parallel).
 * Sequential isolation removes cross-group race conditions and lets each
 * group see a fresh storage state.
 *
 * This file deliberately knows NOTHING about instance types. The mapping
 * from a group name to the actual Playwright projects that run lives in
 * `group-projects.cjs`. To retarget which instance runs, edit `INSTANCES`
 * in `targets.cjs`.
 *
 * Adding / renaming groups:
 *   1. Add a key here with a `description` string.
 *   2. Add a matching `project` block in `playwright.config.cjs`.
 *   3. Add `tests/<release>/<group-name>/` directories and `.spec.js` files.
 */
module.exports = {
  dom: {
    description: 'Browser-driven page rendering tests'
  },
  records: {
    description: 'Backend config / record gates (sysprops, ACLs, table API)'
  },
  http: {
    description: 'Raw HTTP endpoint tests (no browser DOM)'
  }
};
