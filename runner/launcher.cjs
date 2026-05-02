#!/usr/bin/env node
'use strict';

/**
 * Runner launcher — single entry point for everything Playwright in this repo.
 *
 * Usage:
 *   pnpm test:batch                        Run all groups
 *   pnpm test:batch dom                    Run a single group by name
 *   pnpm test:batch --spec home            Run only home.spec.js (auto-detects group)
 *   pnpm test:batch --spec tests/shared/dom/home.spec.js   Same, full path also works
 *   pnpm test:batch --headed               Pass --headed through to Playwright
 *   pnpm test:batch --debug                Pass --debug through (Playwright inspector)
 *   pnpm test:batch --report               Open the last HTML report (no test run)
 *   pnpm test:batch --<release>            Scope to a release's folder list (see releases.cjs)
 *
 * Flags compose: `pnpm test:batch --spec home --headed` runs just home.spec.js
 * with a visible browser.
 *
 * Each group runs in its own Playwright process, writes its own results
 * JSON, and is fully isolated from other groups. After all groups
 * complete, results are merged and a summary is printed.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawn} = require('node:child_process');
const {INSTANCES} = require('../targets.cjs');

// Pause between batches to let Chromium profile cleanup settle before
// the next batch launches a new browser process.
const INTER_BATCH_DELAY_MS = 1500;
const batches = require('./groups.cjs');
const {
  getReleaseNames,
  resolveRelease
} = require('./releases.cjs');
const {runBatch, RESULTS_DIR} = require('./group-runner.cjs');
const {getProjectsForBatch} = require('./group-projects.cjs');
const {mergeResults} = require('./merge-results.cjs');
const {summarize} = require('./print-summary.cjs');
const {buildAndWrite: writeSummaryJson} = require('./build-summary.cjs');
const globalSetup = require('../bootstrap.cjs');
const {runBatchDry} = require('./dry-run.cjs');

/**
 * Wipe leftover Chromium profile dirs from prior batches.
 *
 * Each Playwright subprocess creates a fresh /tmp/playwright_chromiumdev_profile-*
 * dir. Under CI these accumulate and contribute to memory / FD pressure.
 */
function cleanupChromiumTmp() {
  const tmp = os.tmpdir();
  let removed = 0;
  try {
    for (const entry of fs.readdirSync(tmp)) {
      if (
        entry.startsWith('playwright_chromiumdev_profile-') ||
        entry.startsWith('playwright-artifacts-')
      ) {
        try {
          fs.rmSync(path.join(tmp, entry), {recursive: true, force: true});
          removed++;
        } catch {
          /* ignore busy/locked dirs */
        }
      }
    }
  } catch {
    /* tmp unreadable */
  }
  if (removed > 0) {
    console.log(`🧹 Cleaned ${removed} stale chromium tmp dir(s)`);
  }
}

async function authenticateOnce() {
  if (process.env.E2E_AUTH_DONE === 'true') {
    console.log(
      '▶ E2E_AUTH_DONE=true — skipping global-setup, reusing .auth/ state'
    );
    return true;
  }

  console.log(`\n${'='.repeat(60)}`);
  console.log('🔐 One-time authentication');
  console.log('='.repeat(60));

  try {
    await globalSetup();
    process.env.E2E_AUTH_DONE = 'true';
    console.log('✅ Auth complete — reusing across all groups');
    return true;
  } catch (err) {
    console.error('❌ Global setup failed:', err.message);
    return false;
  }
}

/**
 * Parse argv into structured options.
 *
 * Returns {batchName, specFile, extraArgs, openReport, showHelp, releaseName, dryRun}.
 * Throws (string) on a usage error so main() can print + exit cleanly.
 */
function parseArgs(argv) {
  const opts = {
    batchName: null,
    specFile: null,
    extraArgs: [],
    openReport: false,
    showHelp: false,
    releaseName: null,
    dryRun: false
  };
  const releaseNames = new Set(getReleaseNames());
  let i = 0;
  while (i < argv.length) {
    const a = argv[i];
    const releaseFlag = a.startsWith('--') ? a.slice(2) : null;
    if (releaseFlag && releaseNames.has(releaseFlag)) {
      if (opts.releaseName)
        throw `Multiple release flags: --${opts.releaseName} and ${a}. Pick one.`;
      opts.releaseName = releaseFlag;
      i++;
    } else if (a === '--help' || a === '-h') {
      opts.showHelp = true;
      i++;
    } else if (a === '--dry-run') {
      opts.dryRun = true;
      i++;
    } else if (a === '--report') {
      opts.openReport = true;
      i++;
    } else if (a === '--spec') {
      const v = argv[i + 1];
      if (!v || v.startsWith('--'))
        throw '--spec requires a value (basename or path)';
      opts.specFile = v;
      i += 2;
    } else if (a === '--headed' || a === '--debug') {
      opts.extraArgs.push(a);
      i++;
    } else if (a.startsWith('--')) {
      // Any other -- flag forwarded to Playwright (e.g. --grep, --workers=1).
      // Known value-bearing flags also consume the next argument so it
      // doesn't get mis-parsed as the batch name.
      opts.extraArgs.push(a);
      i++;
      const valueBearing = new Set([
        '--grep',
        '--grep-invert',
        '--workers',
        '--reporter',
        '--project',
        '--shard',
        '--repeat-each',
        '--max-failures',
        '--retries',
        '--timeout',
        '--output'
      ]);
      if (
        valueBearing.has(a) &&
        i < argv.length &&
        !argv[i].startsWith('--')
      ) {
        opts.extraArgs.push(argv[i]);
        i++;
      }
    } else if (!opts.batchName) {
      opts.batchName = a;
      i++;
    } else {
      throw `Unexpected argument: ${a}`;
    }
  }
  return opts;
}

/**
 * Resolve a --spec value to {batchName, specPath}.
 *
 * Accepts a basename (`dom`, `aict-home.spec.js`) or a relative path
 * (`tests/shared/dom/dom.spec.js`).
 */
function resolveSpec(specInput) {
  const repoRoot = path.resolve(__dirname, '..');
  const testsRoot = path.join(repoRoot, 'tests');

  // If user passed a path that already exists as-is, use it directly.
  const direct = path.resolve(repoRoot, specInput);
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) {
    const rel = path.relative(repoRoot, direct);
    const seg = rel.split(path.sep);
    // Expect tests/<release-folder>/<batch>/<file>...
    if (seg[0] === 'tests' && seg.length >= 4 && batches[seg[2]]) {
      return {batchName: seg[2], specPath: rel};
    }
    throw `Spec ${rel} is not under tests/<release-folder>/<group>/. ` +
      `Available groups: ${Object.keys(batches).join(', ')}`;
  }

  // Otherwise treat as a basename and search every tests/<release>/<group>/
  const target = specInput.endsWith('.spec.js')
    ? specInput
    : `${specInput}.spec.js`;
  const matches = [];
  if (fs.existsSync(testsRoot)) {
    for (const releaseEntry of fs.readdirSync(testsRoot, {withFileTypes: true})) {
      if (!releaseEntry.isDirectory()) continue;
      for (const batchName of Object.keys(batches)) {
        const dir = path.join(testsRoot, releaseEntry.name, batchName);
        if (!fs.existsSync(dir)) continue;
        for (const f of fs.readdirSync(dir)) {
          if (f === target) {
            matches.push({
              batchName,
              specPath: path.join('tests', releaseEntry.name, batchName, f)
            });
          }
        }
      }
    }
  }
  if (matches.length === 0) {
    throw `No spec file matching '${specInput}' found under tests/<release-folder>/<group>/`;
  }
  if (matches.length > 1) {
    const list = matches.map(m => m.specPath).join(', ');
    throw `Ambiguous --spec ${specInput} matches multiple files: ${list}. Pass a relative path instead.`;
  }
  return matches[0];
}

function printHelp() {
  const batchNames = Object.keys(batches);
  const batchLines = batchNames
    .map(n => {
      const b = batches[n];
      const resolved = getProjectsForBatch(n);
      const projects =
        resolved.length > 0
          ? resolved.join(', ')
          : '(no projects configured for current INSTANCES)';
      return (
        `    ${n.padEnd(14)} ${b.description}\n` +
        `                   projects: ${projects}`
      );
    })
    .join('\n');
  const releaseNames = getReleaseNames();
  const releaseLines = releaseNames
    .map(n => {
      const r = resolveRelease(n);
      const folders = (r.folders || []).map(f => `tests/${f}/`).join(', ');
      return (
        `    --${n.padEnd(12)} ${r.description || ''}\n` +
        `                   folders: ${folders}`
      );
    })
    .join('\n');

  const help = `
test-labs — group test runner

USAGE
    pnpm test [group] [options]
    pnpm test:batch [group] [options]      (alias — identical behavior)

ARGUMENTS
    group          Optional. Name of a single group to run. If omitted,
                   all groups run sequentially.

OPTIONS
    --spec <name>  Run only one spec file. Accepts a basename (e.g. 'home')
                   or a relative path. Group is inferred from directory.
    --headed       Run with a visible browser (passthrough to Playwright).
    --debug        Open Playwright Inspector; forces single worker.
    --dry-run      Synthetic run: scan real specs, fake passing results, no browser.
    --report       Open the last HTML report. No tests are run.
    --help, -h     Show this help and exit.

    Any other --flag is forwarded to Playwright.

GROUPS
${batchLines}

RELEASES
${releaseLines || '    (no releases configured — see runner/releases.cjs)'}

EXAMPLES
    pnpm test                              # run every group
    pnpm test dom                          # run a single group
    pnpm test --next                       # run all groups for the next release
    pnpm test --spec home                  # run home.spec.js only
    pnpm test --report                     # open last HTML report
    pnpm test --dry-run                    # synthetic run (no browser, no instance)

ENVIRONMENT
    E2E_AUTH_DONE=true     Skip bootstrap; reuse existing .auth/ state.
    TEST_INSTANCE          Override the active instance URL.
    E2E_USERNAME / E2E_PASSWORD  Credential override (CI-friendly).

NOTES
    Each group runs in its own Playwright process; results are merged
    into target/batch-results/final_results.json after the run.
`;
  console.log(help);
}

function openHtmlReport() {
  const reportDir = path.resolve(__dirname, '..', 'playwright-report');
  if (!fs.existsSync(reportDir)) {
    console.error(
      '❌ No HTML report found at playwright-report/. Run a batch first.'
    );
    process.exit(1);
  }
  const proc = spawn('npx', ['playwright', 'show-report', reportDir], {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'inherit'
  });
  proc.on('exit', code => process.exit(code ?? 1));
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`❌ ${err}`);
    console.error('   Run `pnpm test --help` for usage.');
    process.exit(1);
  }

  if (opts.showHelp) {
    printHelp();
    return;
  }

  if (opts.openReport) {
    openHtmlReport();
    return;
  }

  // Resolve --spec → batch + specPath
  let names;
  let specPath = null;
  if (opts.specFile) {
    try {
      const resolved = resolveSpec(opts.specFile);
      names = [resolved.batchName];
      specPath = resolved.specPath;
      console.log(
        `▶ --spec ${opts.specFile} resolved to ${specPath} ` +
          `(batch: ${resolved.batchName})`
      );
    } catch (err) {
      console.error(`❌ ${err}`);
      process.exit(1);
    }
    if (opts.batchName && opts.batchName !== names[0]) {
      console.warn(
        `⚠️  Ignoring batch arg '${opts.batchName}' — --spec already selects ` +
          `batch '${names[0]}'`
      );
    }
    // Infer release from spec path so instance binding still applies.
    const inferredRelease =
      opts.releaseName ||
      (() => {
        const parts = specPath.split(path.sep);
        if (parts[0] === 'tests' && parts.length >= 3) {
          const folder = parts[1];
          const releaseNames = getReleaseNames();
          return (
            releaseNames.find(r => {
              const rel = resolveRelease(r);
              return rel && rel.folders && rel.folders.includes(folder);
            }) || null
          );
        }
        return null;
      })();
    if (inferredRelease) {
      const release = resolveRelease(inferredRelease);
      if (release?.instance) {
        const inst = INSTANCES.find(i => i.label === release.instance);
        if (inst) {
          process.env.TEST_INSTANCE = inst.url;
          if (inst.credentials?.username)
            process.env.E2E_USERNAME = inst.credentials.username;
          if (inst.credentials?.password)
            process.env.E2E_PASSWORD = inst.credentials.password;
          console.log(
            `▶ --spec in release '${inferredRelease}' → instance: ${inst.label} (${inst.url})`
          );
        }
      }
    }
  } else if (opts.releaseName) {
    const release = resolveRelease(opts.releaseName);
    const folders = release.folders || [];
    if (folders.length === 0) {
      console.error(
        `❌ Release --${opts.releaseName} has no folders. Edit runner/releases.cjs.`
      );
      process.exit(1);
    }
    process.env.E2E_RELEASE_FOLDERS = folders.join(',');

    if (release.instance) {
      const inst = INSTANCES.find(i => i.label === release.instance);
      if (!inst) {
        console.error(
          `❌ Release --${opts.releaseName} binds to instance '${release.instance}' ` +
            `but no such label in targets.cjs INSTANCES.`
        );
        process.exit(1);
      }
      process.env.TEST_INSTANCE = inst.url;
      if (inst.credentials?.username)
        process.env.E2E_USERNAME = inst.credentials.username;
      if (inst.credentials?.password)
        process.env.E2E_PASSWORD = inst.credentials.password;
      console.log(`▶ --${opts.releaseName} → instance: ${inst.label} (${inst.url})`);
    }

    names = Object.keys(batches);
    console.log(
      `▶ --${opts.releaseName} → folders: [${folders.join(', ')}] ` +
        `across batches: ${names.join(', ')}`
    );
    if (opts.batchName) {
      if (!batches[opts.batchName]) {
        console.error(`❌ Unknown batch: ${opts.batchName}`);
        console.error(`   Available: ${Object.keys(batches).join(', ')}`);
        process.exit(1);
      }
      names = [opts.batchName];
      console.log(`  scoped to single batch: ${opts.batchName}`);
    }
  } else if (opts.batchName) {
    names = [opts.batchName];
  } else {
    names = Object.keys(batches);
  }

  if (opts.batchName && !batches[opts.batchName]) {
    console.error(`❌ Unknown batch: ${opts.batchName}`);
    console.error(`   Available: ${Object.keys(batches).join(', ')}`);
    process.exit(1);
  }

  // Clean prior results so the merge only sees this run's output
  if (fs.existsSync(RESULTS_DIR)) {
    for (const f of fs.readdirSync(RESULTS_DIR)) {
      if (f.startsWith('results_') || f === 'final_results.json') {
        fs.unlinkSync(path.join(RESULTS_DIR, f));
      }
    }
  }

  // Dry-run: skip authentication entirely.
  if (!opts.dryRun) {
    const authOk = await authenticateOnce();
    if (!authOk) {
      console.error('\n❌ Aborting batch run — authentication failed.');
      console.error(
        '   Refresh credentials in targets.cjs (or your secret store) if 401.'
      );
      process.exit(1);
    }
  } else {
    console.log('\n[DRY RUN] Skipping authentication — no browser will be launched.\n');
  }

  const runOneBatch = opts.dryRun ? runBatchDry : null;

  const batchResults = [];
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (i > 0 && !opts.dryRun) {
      cleanupChromiumTmp();
      await new Promise(r => setTimeout(r, INTER_BATCH_DELAY_MS));
    }
    const batchWithProjects = {
      ...batches[name],
      projects: getProjectsForBatch(name)
    };
    const result = opts.dryRun
      ? await runOneBatch(name, batchWithProjects)
      : await runBatch(name, batchWithProjects, {extraArgs: opts.extraArgs, specPath});
    batchResults.push(result);
  }

  const mergeOutcome = mergeResults();
  summarize(mergeOutcome?.merged, batchResults);

  if (mergeOutcome?.finalPath) {
    try {
      const summaryOut = writeSummaryJson(mergeOutcome.finalPath);
      if (summaryOut) {
        console.log(`📄 Run summary: ${summaryOut.outPath}`);
      }
    } catch (err) {
      console.warn(`⚠️  Failed to write summary.json: ${err.message}`);
    }
  }

  const anyFailed = batchResults.some(r => r.hasFailures);
  process.exit(anyFailed ? 1 : 0);
}

// Expose pure helpers for unit tests
module.exports = {parseArgs, resolveSpec};

if (require.main === module) {
  main().catch(err => {
    console.error('❌ Batch launcher crashed:', err);
    process.exit(1);
  });
}
