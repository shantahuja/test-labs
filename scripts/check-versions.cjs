#!/usr/bin/env node
'use strict';

/**
 * Standalone instance probe — pings each instance's `/version` endpoint
 * and logs the deployed build info.
 *
 * Usage:
 *   pnpm check:versions              Probe the active instance (after global-setup)
 *   pnpm check:versions --all        Probe every entry in INSTANCES
 *
 * Wired into `pnpm test:scheduled` after the batch run, so every cadence
 * log ends with the version of the instance that was actually tested.
 *
 * Failures are non-fatal: a probe that can't reach the build endpoint
 * logs the error and continues. The scheduled run is not gated on probe
 * success.
 */

const {INSTANCES} = require('../targets.cjs');
const {probeAndLog} = require('../helpers/version-probe.cjs');

async function main() {
  const argv = process.argv.slice(2);
  const probeAll = argv.includes('--all');

  if (!probeAll) {
    const url = process.env.E2E_INSTANCE_URL || INSTANCES[0]?.url;
    if (!url) {
      console.error(
        '[probe] No instance URL — set E2E_INSTANCE_URL or configure INSTANCES.'
      );
      process.exit(0); // non-fatal
    }
    const inst = INSTANCES.find(i => i.url === url);
    const label = inst?.label || url;
    console.log(`\n=== Build-monitor probe: ${label} ===`);
    await probeAndLog(url, label);
    return;
  }

  console.log(`\n=== Build-monitor probe: all ${INSTANCES.length} instance(s) ===`);
  for (const inst of INSTANCES) {
    await probeAndLog(inst.url, inst.label);
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error('[probe] unexpected error:', err && err.message);
    process.exit(0); // non-fatal
  });
}

module.exports = {main};
