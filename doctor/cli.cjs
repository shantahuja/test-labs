#!/usr/bin/env node
'use strict';

/**
 * Preflight CLI for test-labs.
 *
 * Usage:
 *   pnpm doctor                          Check default instance
 *   pnpm doctor --instance <label>       Check a specific instance
 *   pnpm doctor --all                    Check every configured instance
 *   pnpm doctor --list                   List configured instances
 *   pnpm doctor --help                   Show this help
 *
 * What it checks (default scaffold):
 *   1. Instance reachability (HTTP HEAD)
 *   2. Build-monitor probe (/version)
 *   3. Credentials present
 *
 * Add app-specific checks (required plugins, feature flags, role grants,
 * etc.) by editing this file. Refer to playwright-labs's preflight for a
 * full example with plugin-status checks and install automation.
 */

const {INSTANCES} = require('../targets.cjs');
const {fetchBuildInfo} = require('../helpers/version-probe.cjs');
const {isInstanceReachable} = require('../bootstrap/main.cjs');

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {
    instance: null,
    all: false,
    list: false,
    help: false
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--instance' && args[i + 1]) opts.instance = args[++i];
    else if (a === '--all') opts.all = true;
    else if (a === '--list') opts.list = true;
    else if (a === '--help' || a === '-h') opts.help = true;
  }
  return opts;
}

async function checkOne(inst) {
  console.log(`\n── ${inst.label} (${inst.type}) ──`);
  console.log(`   url: ${inst.url}`);

  const reachable = await isInstanceReachable(inst.url);
  console.log(`   reachable: ${reachable ? '✓' : '✗'}`);
  if (!reachable) {
    console.log('   skipping further checks');
    return {ok: false, label: inst.label};
  }

  const hasCreds = !!(
    inst.credentials?.username && inst.credentials?.password
  );
  console.log(
    `   credentials: ${
      hasCreds
        ? `✓ (${inst.credentials.username})`
        : '✗ (set E2E_USERNAME/E2E_PASSWORD or fill credentials in targets.cjs)'
    }`
  );

  try {
    const info = await fetchBuildInfo(inst.url);
    const version = info.version || info.buildVersion || 'unknown';
    const sha = info.gitCommit || info.commit || '';
    console.log(
      `   build: ${version}${sha ? ` (${String(sha).slice(0, 8)})` : ''}`
    );
  } catch (err) {
    console.log(`   build: ? (probe failed: ${err.message})`);
  }

  return {ok: true, hasCreds, label: inst.label};
}

async function main() {
  const opts = parseArgs();

  if (opts.help) {
    console.log(`
test-labs — preflight check

USAGE
    pnpm doctor                          Check default instance (INSTANCES[0])
    pnpm doctor --instance <label>       Check a specific instance
    pnpm doctor --all                    Check every configured instance
    pnpm doctor --list                   List configured instances

CHECKS
    1. Instance reachability (HTTP HEAD)
    2. Build-monitor probe (/version)
    3. Credentials present
`);
    return;
  }

  if (opts.list) {
    console.log('Configured instances:');
    for (const inst of INSTANCES) {
      console.log(`  ${inst.label.padEnd(20)} ${inst.type.padEnd(10)} ${inst.url}`);
    }
    return;
  }

  let targets;
  if (opts.all) {
    targets = INSTANCES;
  } else if (opts.instance) {
    targets = INSTANCES.filter(i => {
      if (i.label === opts.instance) return true;
      try {
        return new URL(i.url).hostname.startsWith(opts.instance);
      } catch {
        return false;
      }
    });
    if (targets.length === 0) {
      console.error(
        `❌ No instance matching '${opts.instance}'. Try --list.`
      );
      process.exit(1);
    }
  } else {
    targets = [INSTANCES[0]];
  }

  let allOk = true;
  for (const inst of targets) {
    const r = await checkOne(inst);
    if (!r.ok) allOk = false;
  }

  console.log('');
  if (allOk) {
    console.log('✅ Preflight passed.');
    process.exit(0);
  } else {
    console.log('❌ Preflight failures — see above.');
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error('preflight crashed:', err);
    process.exit(1);
  });
}
