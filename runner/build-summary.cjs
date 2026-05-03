'use strict';

/**
 * Build a clean, normalized run summary from Playwright's verbose
 * merged `final_results.json` (produced by merge-results.cjs).
 *
 * Why a separate summary?
 *   - Playwright's JSON has deeply nested suites, multiple result
 *     attempts per test, and many fields no reporter actually needs.
 *     Walking that tree from every consumer (Teams card, Slack,
 *     dashboards) duplicates fragile traversal logic.
 *   - A flat `summary.json` is also trivial to mock for testing — just
 *     commit a fixture and feed it to the reporter without running real
 *     tests.
 *
 * Shape (target/batch-results/summary.json):
 *   {
 *     version, buildUrl, branch, buildCause, commitAuthor, commitMessage,
 *     timestamp,                       // ISO string
 *     duration,                        // ms, sum of all test durations
 *     projects: ['dom', ...],
 *     stats: {total, passed, failed, skipped, flaky, successRate},
 *     suites: [
 *       {name, total, passed, failed, skipped, retried,
 *        failures: [{project, title, error, file, line}],
 *        retries:  [{project, title, attempts, finalStatus}],
 *        skips:    [{project, title, reason, file}]}
 *     ],
 *     slowTests:    [{title, duration, project}],
 *     skippedTests: [{title, project, file, reason}],
 *     failedTests:  [{project, title, error, file, line}]
 *   }
 */

const fs = require('node:fs');
const path = require('node:path');

const SLOW_THRESHOLD_MS = 5000;
const ERROR_TRUNCATE = 400;

// Map folder names under tests/ to their report display labels.
// Patch streams (zurich-patch9, etc.) fall through to their own name.
// Fork this map to match your release naming conventions.
const FOLDER_LABELS = {shared: 'baseline'};

function folderLabel(filePath) {
  if (!filePath) return null;
  const parts = filePath.replace(/\\/g, '/').split('/');
  const testsIdx = parts.indexOf('tests');
  if (testsIdx === -1) return null;
  const folder = parts[testsIdx + 1];
  return FOLDER_LABELS[folder] || folder || null;
}

function truncate(text, max = ERROR_TRUNCATE) {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)} ...[truncated]` : text;
}

function summarize(merged) {
  const summary = {
    timestamp: new Date().toLocaleString('en-US', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hour12: false, timeZoneName: 'short'
    }),
    version: process.env.BUILD_VERSION || 'unknown',
    buildUrl: process.env.BUILD_URL
      ? decodeURIComponent(process.env.BUILD_URL)
      : '',
    branch: process.env.BRANCH_NAME || 'unknown',
    buildCause: process.env.BUILD_CAUSE || 'Unknown',
    commitAuthor: process.env.COMMIT_AUTHOR || 'Unknown',
    commitMessage: (process.env.COMMIT_MESSAGE || 'Unknown').slice(0, 500),
    projects: (merged.config?.projects || []).map(p => p.name).filter(Boolean),
    duration: 0,
    stats: {
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      flaky: 0,
      successRate: '0.0'
    },
    suites: [],
    slowTests: [],
    skippedTests: [],
    failedTests: []
  };

  const suiteIndex = new Map();

  function getOrCreateSuite(name, folder, specName) {
    if (suiteIndex.has(name)) return suiteIndex.get(name);
    const obj = {
      name, specName: specName || name, folder: folder || null,
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      retried: 0,
      failures: [],
      retries: [],
      skips: []
    };
    suiteIndex.set(name, obj);
    summary.suites.push(obj);
    return obj;
  }

  function extractSkipReason(spec, test, result) {
    const errMsg = result?.error?.message;
    if (errMsg && typeof errMsg === 'string' && errMsg.trim()) {
      return errMsg.trim();
    }
    const sources = [
      result?.annotations,
      test?.annotations,
      spec?.annotations
    ];
    for (const list of sources) {
      if (!Array.isArray(list)) continue;
      const note = list.find(
        a =>
          a &&
          (a.type === 'skip' || a.type === 'fixme') &&
          (a.description || a.value)
      );
      if (note) return note.description || note.value;
    }
    return null;
  }

  function processSuite(suite, parentFile, parentFolder) {
    const fileFromSpec =
      suite.specs && suite.specs[0] && suite.specs[0].file
        ? suite.specs[0].file
        : null;
    const ownTitle = suite.title || '';
    const inferredFile =
      fileFromSpec ||
      (ownTitle.endsWith('.spec.js') ? ownTitle : null);
    const baseName = inferredFile
      ? path.basename(inferredFile, '.spec.js')
      : (ownTitle ? path.basename(ownTitle, '.spec.js') : 'Unnamed Suite');
    const label = !parentFile && inferredFile ? folderLabel(inferredFile) : null;
    const folder = label || parentFolder || null;
    const suiteName = parentFile || (label ? `${label} - ${baseName}` : baseName);

    (suite.specs || []).forEach(spec => {
      (spec.tests || []).forEach(test => {
        summary.stats.total++;
        const last = test.results[test.results.length - 1] || {};
        summary.duration += last.duration || 0;
        const project = test.projectName || 'unknown';

        const s = getOrCreateSuite(suiteName, folder, baseName);
        s.total++;

        if (last.status === 'passed') {
          summary.stats.passed++;
          s.passed++;
        } else if (last.status === 'failed' || last.status === 'timedOut') {
          summary.stats.failed++;
          s.failed++;
          const failure = {
            project,
            title: spec.title,
            error: truncate(
              last.error?.message ||
                last.error?.stack ||
                'No error message'
            ),
            file: spec.file || 'unknown',
            line: last.error?.location?.line || spec.line || 0
          };
          s.failures.push(failure);
          summary.failedTests.push(failure);
        } else if (last.status === 'skipped') {
          summary.stats.skipped++;
          s.skipped++;
          const reason = extractSkipReason(spec, test, last);
          const skipEntry = {
            project,
            title: spec.title,
            reason: reason ? truncate(reason, 240) : 'no reason given',
            file: spec.file || 'unknown'
          };
          s.skips.push(skipEntry);
          summary.skippedTests.push(skipEntry);
        }

        // Flaky = passed eventually after at least one failure (not a straight fail).
        if (test.results.length > 1 && last.status === 'passed') {
          summary.stats.flaky++;
          s.retried++;
          s.retries.push({
            project,
            title: spec.title,
            attempts: test.results.length,
            finalStatus: last.status
          });
        }

        if ((last.duration || 0) > SLOW_THRESHOLD_MS) {
          summary.slowTests.push({
            title: spec.title,
            duration: last.duration,
            project
          });
        }
      });
    });

    (suite.suites || []).forEach(child => processSuite(child, suiteName, folder));
  }

  (merged.suites || []).forEach(s => processSuite(s, null));

  summary.stats.successRate =
    summary.stats.total > 0
      ? ((summary.stats.passed / summary.stats.total) * 100).toFixed(1)
      : '0.0';

  summary.slowTests.sort((a, b) => b.duration - a.duration);
  summary.slowTests = summary.slowTests.slice(0, 10);

  return summary;
}

function buildAndWrite(finalResultsPath) {
  if (!fs.existsSync(finalResultsPath)) return null;
  const merged = JSON.parse(fs.readFileSync(finalResultsPath, 'utf8'));
  const summary = summarize(merged);
  const outPath = path.join(path.dirname(finalResultsPath), 'summary.json');
  fs.writeFileSync(outPath, JSON.stringify(summary, null, 2));
  return {summary, outPath};
}

module.exports = {summarize, buildAndWrite, SLOW_THRESHOLD_MS};
