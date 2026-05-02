'use strict';

/**
 * Resolve a batch name to its Playwright project name(s).
 *
 * One project per batch (defined in `playwright.config.cjs`). The batch
 * name IS the project name. This module exists as a formal indirection
 * layer so the launcher and orchestrator never hardcode project names.
 *
 * If we ever go back to running multiple instances in a single test run,
 * this is where the batch -> [project, project] mapping would live (e.g.
 * `ui-primary`, `ui-secondary`).
 */

const batches = require('./groups.cjs');

function getProjectsForBatch(batchName) {
  if (!batches[batchName]) return [];
  return [batchName];
}

module.exports = {getProjectsForBatch};
