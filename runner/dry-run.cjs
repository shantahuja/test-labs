'use strict';

/**
 * Dry-run batch execution — no Playwright, no real instance needed.
 *
 * Scans spec files for the given batch in the active release folders,
 * extracts test titles via regex, and writes synthetic passing results
 * to target/batch-results/results_<batch>.json in the same shape that
 * a real Playwright JSON run would produce.
 *
 * The merge, summarize, and build-summary stages then run exactly as
 * they would after a real run — the only difference is the source data
 * is synthetic.
 *
 * Usage: `pnpm test --dry-run` (or `pnpm test:dry`)
 */

const fs = require('node:fs');
const path = require('node:path');
const {RESULTS_DIR} = require('./group-runner.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');

/**
 * Extract test() titles from a spec file.
 * Handles: test('title', ...), test("title", ...), test(`title`, ...)
 * Skips test.describe, test.beforeEach, test.skip etc.
 */
function extractTestTitles(absPath) {
  const src = fs.readFileSync(absPath, 'utf8');
  const titles = [];
  // Match bare `test(` or `it(` followed by a quoted string — not test.anything(
  const re = /^[ \t]*(?:test|it)\s*\(\s*(['"`])([^'"`\n]+)\1/gm;
  let m;
  while ((m = re.exec(src)) !== null) {
    titles.push(m[2]);
  }
  return titles.length > 0 ? titles : ['(dry-run placeholder)'];
}

/**
 * Find all .spec.js files for a batch in the given release folders.
 * E.g. batch=dom, folders=['shared'] → tests/shared/dom/*.spec.js
 */
function findSpecFiles(batchName, releaseFolders) {
  const specs = [];
  for (const folder of releaseFolders) {
    const dir = path.join(REPO_ROOT, 'tests', folder, batchName);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).sort()) {
      if (f.endsWith('.spec.js')) {
        specs.push(path.join('tests', folder, batchName, f));
      }
    }
  }
  return specs;
}

/**
 * Build a synthetic Playwright JSON result object for the given spec files.
 * Shape matches what `mergeResults` and `buildSummary` expect.
 */
function buildSyntheticResult(batchName, specPaths) {
  const suites = [];
  let totalExpected = 0;
  let totalDuration = 0;

  for (const specPath of specPaths) {
    const absPath = path.join(REPO_ROOT, specPath);
    const titles = extractTestTitles(absPath);

    const specs = titles.map((title, i) => {
      // Vary duration a bit so slow-test ranking looks realistic
      const duration = 150 + Math.floor(Math.random() * 600);
      totalDuration += duration;
      totalExpected++;
      return {
        title,
        file: specPath,
        line: (i + 1) * 4,
        tests: [{
          projectName: batchName,
          results: [{status: 'passed', duration, annotations: []}]
        }]
      };
    });

    suites.push({title: specPath, file: specPath, specs, suites: []});
  }

  return {
    config: {projects: [{name: batchName}]},
    suites,
    errors: [],
    stats: {
      expected: totalExpected,
      skipped: 0,
      unexpected: 0,
      flaky: 0,
      duration: totalDuration,
      startTime: Date.now()
    }
  };
}

/**
 * Resolve the active release folders for dry-run.
 * Mirrors the same precedence the launcher uses for real runs:
 *   1. E2E_RELEASE_FOLDERS env var (set by launcher when --<release> is used)
 *   2. ci.folders from coverage-matrix.json
 *   3. Fallback: ['shared']
 */
function resolveReleaseFolders() {
  if (process.env.E2E_RELEASE_FOLDERS) {
    return process.env.E2E_RELEASE_FOLDERS.split(',').filter(Boolean);
  }
  try {
    const matrix = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'coverage-matrix.json'), 'utf8')
    );
    if (Array.isArray(matrix.ci?.folders) && matrix.ci.folders.length > 0) {
      return matrix.ci.folders;
    }
  } catch {
    // ignore
  }
  return ['shared'];
}

/**
 * Dry-run replacement for runBatch().
 * Prints the same header/output structure as a real batch so the console
 * looks identical — except every test passes and no browser is launched.
 */
function runBatchDry(batchName, batch) {
  return new Promise(resolve => {
    if (!batch.projects || batch.projects.length === 0) {
      console.log(`\n${'='.repeat(60)}`);
      console.log(`⏭  Skipping batch: ${batchName} [DRY RUN]`);
      console.log(`   ${batch.description}`);
      console.log(`   No projects configured — check targets.cjs INSTANCES.`);
      console.log('='.repeat(60));
      resolve({batchName, exitCode: 0, hasFailures: false, skipped: true});
      return;
    }

    const releaseFolders = resolveReleaseFolders();
    const specPaths = findSpecFiles(batchName, releaseFolders);

    console.log(`\n${'='.repeat(60)}`);
    console.log(`▶ Batch: ${batchName} [DRY RUN]`);
    console.log(`  ${batch.description}`);
    console.log(`  Projects: ${batch.projects.join(', ')}`);
    console.log(`  Folders:  [${releaseFolders.join(', ')}]`);
    if (specPaths.length > 0) {
      console.log(`  Specs:    ${specPaths.join(', ')}`);
    } else {
      console.log(`  Specs:    (none found)`);
    }
    console.log('='.repeat(60));

    if (specPaths.length === 0) {
      // Nothing to run — still write an empty results file so merge doesn't choke
      fs.mkdirSync(RESULTS_DIR, {recursive: true});
      const empty = {
        config: {projects: [{name: batchName}]},
        suites: [], errors: [],
        stats: {expected: 0, skipped: 0, unexpected: 0, flaky: 0, duration: 0, startTime: Date.now()}
      };
      fs.writeFileSync(
        path.join(RESULTS_DIR, `results_${batchName}.json`),
        JSON.stringify(empty, null, 2)
      );
      setTimeout(() => resolve({batchName, exitCode: 0, hasFailures: false}), 80);
      return;
    }

    const synthetic = buildSyntheticResult(batchName, specPaths);

    // Print fake Playwright-style per-test output
    console.log('');
    for (const suite of synthetic.suites) {
      for (const spec of suite.specs) {
        const dur = spec.tests[0].results[0].duration;
        console.log(`    ✓  ${spec.title} (${dur}ms)`);
      }
    }

    const totalMs = synthetic.stats.duration;
    const totalPassed = synthetic.stats.expected;
    console.log(`\n  ${totalPassed} passed (${(totalMs / 1000).toFixed(1)}s) [synthetic — no browser launched]\n`);

    // Write synthetic results so merge/summary can process them
    fs.mkdirSync(RESULTS_DIR, {recursive: true});
    fs.writeFileSync(
      path.join(RESULTS_DIR, `results_${batchName}.json`),
      JSON.stringify(synthetic, null, 2)
    );

    // Small delay to simulate inter-batch pacing
    setTimeout(() => resolve({batchName, exitCode: 0, hasFailures: false}), 80);
  });
}

module.exports = {runBatchDry, findSpecFiles, extractTestTitles};
