'use strict';

/**
 * Print a clean cross-batch summary from merged results.
 * Stays minimal — `build-summary.cjs` produces the structured JSON
 * that downstream reporters consume.
 */
function summarize(merged, batchResults) {
  console.log(`\n${'═'.repeat(60)}`);
  console.log('📊 Batch Summary');
  console.log('═'.repeat(60));

  for (const r of batchResults) {
    const icon = r.skipped ? '⏭ ' : r.hasFailures ? '❌' : '✅';
    const tail = r.skipped ? '(no projects)' : `exit=${r.exitCode}`;
    console.log(`  ${icon} ${r.batchName.padEnd(16)} ${tail}`);
  }

  if (merged?.stats) {
    const s = merged.stats;
    console.log('─'.repeat(60));
    console.log(`  Passed:    ${s.expected}`);
    console.log(`  Failed:    ${s.unexpected}`);
    console.log(`  Skipped:   ${s.skipped}`);
    console.log(`  Flaky:     ${s.flaky}`);
    console.log(`  Duration:  ${(s.duration / 1000).toFixed(1)}s`);
  }
  console.log('═'.repeat(60));
}

module.exports = {summarize};
