'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {RESULTS_DIR} = require('./group-runner.cjs');

/**
 * Merge all `results_<batch>.json` into `final_results.json` and return
 * the merged stats. One JSON in, one JSON out — easy to consume from
 * downstream reporters.
 */
function mergeResults() {
  if (!fs.existsSync(RESULTS_DIR)) {
    return null;
  }

  const files = fs
    .readdirSync(RESULTS_DIR)
    .filter(f => f.startsWith('results_') && f.endsWith('.json'));

  if (files.length === 0) {
    return null;
  }

  const merged = {
    config: {},
    suites: [],
    errors: [],
    stats: {
      expected: 0,
      skipped: 0,
      unexpected: 0,
      flaky: 0,
      duration: 0,
      startTime: Infinity
    }
  };

  files.forEach((file, idx) => {
    try {
      const raw = fs.readFileSync(path.join(RESULTS_DIR, file), 'utf8').trim();
      if (!raw) return;
      const data = JSON.parse(raw);

      if (idx === 0 && data.config) merged.config = {...data.config};
      if (Array.isArray(data.suites)) merged.suites.push(...data.suites);
      if (Array.isArray(data.errors)) merged.errors.push(...data.errors);

      if (data.stats) {
        merged.stats.expected += data.stats.expected || 0;
        merged.stats.skipped += data.stats.skipped || 0;
        merged.stats.unexpected += data.stats.unexpected || 0;
        merged.stats.flaky += data.stats.flaky || 0;
        merged.stats.duration += data.stats.duration || 0;
        if (data.stats.startTime && data.stats.startTime < merged.stats.startTime) {
          merged.stats.startTime = data.stats.startTime;
        }
      }
    } catch (err) {
      console.warn(`⚠️  Failed to merge ${file}: ${err.message}`);
    }
  });

  const finalPath = path.join(RESULTS_DIR, 'final_results.json');
  fs.writeFileSync(finalPath, JSON.stringify(merged, null, 2));
  return {merged, finalPath, batchFiles: files};
}

module.exports = {mergeResults};
