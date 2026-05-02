'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');

const REPO_ROOT = path.resolve(__dirname, '..');
const RESULTS_DIR = path.join(REPO_ROOT, 'target', 'batch-results');

/**
 * Run a single batch: invoke Playwright with the batch's projects,
 * write results to `target/batch-results/results_<batch>.json`.
 *
 * Options:
 *   - extraArgs: array of extra CLI flags to append to the Playwright
 *                invocation (e.g. ['--headed'], ['--workers=1']).
 *   - specPath:  optional spec file path (relative to repo root) to
 *                restrict the run to a single spec.
 *
 * Returns {batchName, exitCode, hasFailures, skipped}.
 */
function runBatch(batchName, batch, options = {}) {
  const {extraArgs = [], specPath = null} = options;
  return new Promise(resolve => {
    if (!batch.projects || batch.projects.length === 0) {
      console.log(`\n${'='.repeat(60)}`);
      console.log(`⏭  Skipping batch: ${batchName}`);
      console.log(`   ${batch.description}`);
      console.log(
        `   No projects configured — check targets.cjs INSTANCES.`
      );
      console.log('='.repeat(60));
      resolve({batchName, exitCode: 0, hasFailures: false, skipped: true});
      return;
    }

    fs.mkdirSync(RESULTS_DIR, {recursive: true});
    const resultsFile = path.join(RESULTS_DIR, `results_${batchName}.json`);

    const projectFlags = batch.projects.flatMap(p => ['--project', p]);
    // No --reporter flag here — that would override the full reporter list
    // in playwright.config.cjs (junit, json, html, list).
    const args = ['playwright', 'test'];
    if (specPath) args.push(specPath);
    args.push(...projectFlags);
    if (extraArgs.length > 0) args.push(...extraArgs);

    console.log(`\n${'='.repeat(60)}`);
    console.log(`▶ Batch: ${batchName}`);
    console.log(`  ${batch.description}`);
    console.log(`  Projects: ${batch.projects.join(', ')}`);
    if (specPath) console.log(`  Spec:     ${specPath}`);
    if (extraArgs.length > 0)
      console.log(`  Extra:    ${extraArgs.join(' ')}`);
    console.log('='.repeat(60));

    const env = {
      ...process.env,
      // Direct JSON reporter output to per-batch file
      PLAYWRIGHT_JSON_OUTPUT_NAME: resultsFile,
      // Same for JUnit XML — without this, every batch overwrites the
      // same file and only the last batch's results survive.
      PLAYWRIGHT_JUNIT_OUTPUT_FILE: path.join(
        REPO_ROOT,
        'target',
        'xunit-reports',
        `TESTS-playwright-${batchName}.xml`
      )
    };

    let stdoutBuf = '';
    const proc = spawn('npx', args, {
      cwd: REPO_ROOT,
      env,
      stdio: ['inherit', 'pipe', 'inherit']
    });

    proc.stdout.on('data', chunk => {
      stdoutBuf += chunk.toString();
      process.stdout.write(chunk);
    });

    proc.on('exit', exitCode => {
      // If JSON output didn't land via env var (older PW), recover from stdout
      if (!fs.existsSync(resultsFile) && stdoutBuf.includes('"stats"')) {
        try {
          const start = stdoutBuf.indexOf('{\n  "config":');
          if (start >= 0) {
            fs.writeFileSync(resultsFile, stdoutBuf.slice(start));
          }
        } catch {
          // ignore
        }
      }

      let hasFailures = exitCode !== 0;
      if (fs.existsSync(resultsFile)) {
        try {
          const data = JSON.parse(fs.readFileSync(resultsFile, 'utf8'));
          hasFailures = (data.stats?.unexpected || 0) > 0;
        } catch {
          // ignore
        }
      }

      resolve({batchName, exitCode, hasFailures});
    });
  });
}

module.exports = {runBatch, RESULTS_DIR};
