'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {defineConfig} = require('playwright/test');

const {INSTANCES} = require('./targets.cjs');

/**
 * Test folders that contribute specs to the run. Set by the runner
 * when invoked with `--<release-name>` (resolves to that release's
 * `folders` array in `runner/releases.cjs`).
 *
 * When unset, every direct child directory under `tests/` is included
 * — i.e. `pnpm test` (no release flag) runs everything regardless of
 * which release-folder it lives under.
 */
const RELEASE_FOLDERS = (process.env.E2E_RELEASE_FOLDERS || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

function discoverAllReleaseFolders() {
  const root = path.join(__dirname, 'tests');
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, {withFileTypes: true})
    .filter(d => d.isDirectory())
    .map(d => d.name);
}

const ACTIVE_FOLDERS =
  RELEASE_FOLDERS.length > 0 ? RELEASE_FOLDERS : discoverAllReleaseFolders();

/**
 * Build a list of testMatch globs for a group directory, scoped to the
 * active release folders. e.g. groupTestMatch('dom') with
 * ACTIVE_FOLDERS=['shared','may'] returns:
 *   ['tests/shared/dom/**\/*.spec.{js,mjs}',
 *    'tests/may/dom/**\/*.spec.{js,mjs}']
 */
function groupTestMatch(groupDir) {
  return ACTIVE_FOLDERS.map(
    f => `tests/${f}/${groupDir}/**/*.spec.{js,mjs}`
  );
}

/**
 * Playwright config — one project per group.
 *
 *   dom      → Browser-driven page rendering tests
 *   records  → Backend config / record gates
 *   http     → Raw HTTP endpoint tests
 *
 * The active instance is picked at bootstrap time and exposed to all
 * projects via `E2E_INSTANCE_URL` + `.auth/user.json`. Tests are
 * instance-agnostic; only how we LOG IN differs per instance type.
 *
 * Run via the runner (`pnpm test:batch`) for sequential, isolated
 * execution per category.
 */

// E2E_INSTANCE_URL is set by global-setup (bootstrap/main.cjs) after the
// instance cascade completes. In the Docker/CI flow this env var is already
// present when the config is loaded. For local runs that don't go through the
// launcher (e.g. `npx playwright test` directly), it falls back to INSTANCES[0].
// If the selected instance ended up as secondary/tertiary, run via the launcher
// (`pnpm test`) so that global-setup sets E2E_INSTANCE_URL before config loads.
const INSTANCE_URL = process.env.E2E_INSTANCE_URL || INSTANCES[0]?.url;

if (!INSTANCE_URL) {
  throw new Error(
    'No instances configured in targets.cjs INSTANCES. ' +
      'Add at least one entry to run tests.'
  );
}

const AUTH_FILE = path.join(__dirname, '.auth/user.json');

const sharedUse = {
  ignoreHTTPSErrors: true,
  actionTimeout: 30000,
  navigationTimeout: 60000,
  trace: 'on-first-retry',
  screenshot: 'only-on-failure',
  video: 'on-first-retry'
};

module.exports = defineConfig({
  testDir: '.',

  timeout: 120000,
  fullyParallel: false,
  workers: 1,
  // CI: retry once. Containerised Chromium occasionally segfaults on launch
  // (signal 11 / SI_KERNEL) under memory or /dev/shm pressure, especially
  // between batches. A single retry absorbs transient browser-launch crashes
  // without masking real test failures (a real bug fails twice in a row).
  retries: process.env.CI ? 1 : 0,
  maxFailures: 0,

  globalSetup: process.env.E2E_AUTH_DONE
    ? undefined
    : path.join(__dirname, 'bootstrap.cjs'),

  // All reporters defined here run on every batch invocation.
  // `PLAYWRIGHT_JSON_OUTPUT_NAME` and `PLAYWRIGHT_JUNIT_OUTPUT_FILE` are set
  // per-batch by the orchestrator to keep outputs from clobbering each other.
  reporter: [
    ['html', {outputFolder: path.join(__dirname, 'playwright-report')}],
    [
      'junit',
      {
        outputFile:
          process.env.PLAYWRIGHT_JUNIT_OUTPUT_FILE ||
          path.join(__dirname, 'target/xunit-reports/TESTS-playwright.xml')
      }
    ],
    [
      'json',
      {
        outputFile:
          process.env.PLAYWRIGHT_JSON_OUTPUT_NAME ||
          path.join(__dirname, 'target/batch-results/results.json')
      }
    ],
    ['list']
  ],

  // One project per batch. INSTANCE_URL + AUTH_FILE are set by global-setup
  // (or fall back to the first INSTANCE for ad-hoc invocations). All projects
  // share the same use block; instance type differences live exclusively
  // in auth.
  projects: [
    {
      name: 'dom',
      testMatch: groupTestMatch('dom'),
      use: {...sharedUse, baseURL: INSTANCE_URL, storageState: AUTH_FILE}
    },
    {
      name: 'records',
      testMatch: groupTestMatch('records'),
      use: {...sharedUse, baseURL: INSTANCE_URL, storageState: AUTH_FILE}
    },
    {
      name: 'http',
      testMatch: groupTestMatch('http'),
      use: {...sharedUse, baseURL: INSTANCE_URL, storageState: AUTH_FILE}
    }
  ]
});
