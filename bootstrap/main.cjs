'use strict';

const fs = require('node:fs');
const https = require('node:https');
const http = require('node:http');

const {
  log,
  AUTH_FILE,
  SCREENSHOTS_DIR,
  ensureAuthDir
} = require('./shared.cjs');
const {INSTANCES, IMPERSONATE_USER} = require('../targets.cjs');
const {instanceBootstrap} = require('./instance-bootstrap.cjs');

const SETUP_DOC = '<repo-root>/docs/getting-started.md';

/**
 * Quick HTTP HEAD to check if an instance is reachable.
 * Returns true if we get any response (even 302/401), false on network error.
 */
function isInstanceReachable(url, timeoutMs = 10000) {
  return new Promise(resolve => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      resolve(false);
      return;
    }
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request(
      url,
      {method: 'HEAD', timeout: timeoutMs, rejectUnauthorized: false},
      () => {
        resolve(true);
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.end();
  });
}

/**
 * Resolve credentials for an instance.
 *
 * Default scaffold: returns inline credentials only. Replace this with
 * your secret-store integration if you don't want plaintext creds in
 * `targets.cjs`. Common patterns:
 *   - process.env.E2E_USERNAME / E2E_PASSWORD (Jenkins withCredentials)
 *   - HashiCorp Vault sidecar (path defined in SECRET_STORE)
 *   - 1Password Connect (item title in SECRET_STORE)
 *   - AWS Secrets Manager (ARN in SECRET_STORE)
 */
async function getInstanceCredentials(instance) {
  // Env vars take precedence (CI-friendly).
  if (process.env.E2E_USERNAME && process.env.E2E_PASSWORD) {
    return {
      username: process.env.E2E_USERNAME,
      password: process.env.E2E_PASSWORD
    };
  }
  if (instance.credentials?.username && instance.credentials?.password) {
    return instance.credentials;
  }
  return null;
}

/**
 * Find the first reachable instance of a given type with valid credentials.
 * Returns {instance, credentials} or null.
 */
async function findReachableInstance(type) {
  const candidates = INSTANCES.filter(i => i.type === type);
  for (const inst of candidates) {
    const typeLabel = inst.type.toUpperCase();
    log(`[setup] Checking ${inst.label} (${typeLabel}): ${inst.url}`);

    if (!(await isInstanceReachable(inst.url))) {
      log(`[setup] ${inst.label} is unreachable`);
      continue;
    }

    const creds = await getInstanceCredentials(inst);
    if (!creds) {
      log(
        `[setup] ${inst.label} reachable but no credentials -- skipping\n` +
          '  Set E2E_USERNAME/E2E_PASSWORD env vars, fill credentials in\n' +
          '  targets.cjs, or implement getInstanceCredentials() in\n' +
          '  bootstrap/main.cjs to pull from your secret store.'
      );
      continue;
    }

    log(`[setup] ✓ ${inst.label} reachable with credentials`);
    return {instance: inst, credentials: creds};
  }
  return null;
}

/**
 * Authenticate against an instance and save auth state.
 */
async function authenticateInstance(
  inst,
  creds,
  authFile,
  label,
  {impersonateAs} = {}
) {
  const {username, password} = creds;
  log(`[${label}] Authenticating ${inst.label}: ${inst.url} as ${username}`);

  await instanceBootstrap({
    username,
    password,
    origin: inst.url,
    authFile,
    impersonateAs,
    failureScreenshotName: `setup-error-${label}.png`
  });

  log(`[${label}] ✓ Auth saved to ${authFile}`);
}

// ── Global setup ──

/**
 * Global setup for Playwright E2E tests.
 *
 * Cascade:
 *   1. Clean screenshots from previous run
 *   2. If TEST_INSTANCE / E2E_INSTANCE_URL env override is set, target
 *      that instance directly.
 *   3. Otherwise try instance types in this order:
 *      primary -> secondary -> tertiary
 *      Adapt the order by editing the `candidates` array below.
 *   4. Authenticate against the first reachable instance with credentials,
 *      write `.auth/user.json`, and set E2E_INSTANCE_URL so
 *      playwright.config.cjs picks up the baseURL.
 */
async function globalSetup() {
  // Phase 1: Clean previous screenshots
  if (fs.existsSync(SCREENSHOTS_DIR)) {
    fs.rmSync(SCREENSHOTS_DIR, {recursive: true, force: true});
  }
  ensureAuthDir();

  log('\n=== Global Setup: pick first reachable instance ===');

  let chosen = null;

  // Direct override via env: skip cascade and target the named instance.
  // Useful when CI binds a specific instance per release / scheduled run.
  const overrideUrl =
    process.env.TEST_INSTANCE || process.env.E2E_INSTANCE_URL;
  if (overrideUrl) {
    log(`[bound] TEST_INSTANCE override: ${overrideUrl}`);
    const inst =
      INSTANCES.find(i => {
        try {
          return new URL(i.url).hostname === new URL(overrideUrl).hostname;
        } catch {
          return false;
        }
      }) || {
        label: 'override',
        url: overrideUrl,
        type: 'override',
        credentials: {}
      };

    const creds = await getInstanceCredentials(inst);
    if (!creds) {
      throw new Error(
        `No credentials for bound instance ${overrideUrl}. ` +
          'Set E2E_USERNAME/E2E_PASSWORD or add credentials to targets.cjs.'
      );
    }
    if (!(await isInstanceReachable(overrideUrl))) {
      throw new Error(
        `Bound instance ${overrideUrl} is not reachable. ` +
          'Check VPN / network / DNS.'
      );
    }

    const impersonateAs =
      inst.type === 'primary' && IMPERSONATE_USER ? IMPERSONATE_USER : undefined;
    await authenticateInstance(
      inst,
      creds,
      AUTH_FILE,
      'bound',
      impersonateAs ? {impersonateAs} : undefined
    );
    chosen = {
      type: inst.type,
      label: 'BOUND',
      instance: inst,
      credentials: creds
    };
    process.env.E2E_INSTANCE_URL = inst.url;
    if (!process.env.E2E_USERNAME) process.env.E2E_USERNAME = creds.username;
    if (!process.env.E2E_PASSWORD) process.env.E2E_PASSWORD = creds.password;
  }

  // Normal cascade: primary > secondary > tertiary.
  // Adapt the order to match how YOUR ops team labels environments.
  if (!chosen) {
    const candidates = [
      {type: 'primary', label: 'PRIMARY', impersonateAs: IMPERSONATE_USER},
      {type: 'secondary', label: 'SECONDARY'},
      {type: 'tertiary', label: 'TERTIARY'}
    ];

    for (const candidate of candidates) {
      log(`\n--- ${candidate.label} ---`);
      const result = await findReachableInstance(candidate.type);
      if (!result) {
        log(
          `[${candidate.label.toLowerCase()}] No reachable instance of type ` +
            `'${candidate.type}'`
        );
        continue;
      }
      try {
        await authenticateInstance(
          result.instance,
          result.credentials,
          AUTH_FILE,
          candidate.label.toLowerCase(),
          candidate.impersonateAs
            ? {impersonateAs: candidate.impersonateAs}
            : undefined
        );
        chosen = {...candidate, ...result};
        // Propagate URL + creds to all downstream consumers
        process.env.E2E_INSTANCE_URL = result.instance.url;
        if (!process.env.E2E_USERNAME)
          process.env.E2E_USERNAME = result.credentials.username;
        if (!process.env.E2E_PASSWORD)
          process.env.E2E_PASSWORD = result.credentials.password;
        break;
      } catch (err) {
        log(
          `[${candidate.label.toLowerCase()}] ⚠ Auth failed: ${err.message}`
        );
        // Continue to the next candidate
      }
    }
  }

  log('\n--- Setup Summary ---');
  log(
    `  Active: ${
      chosen ? `✓ ${chosen.label} -> ${chosen.instance.url}` : '✗ no reachable instance'
    }`
  );

  if (!chosen) {
    throw new Error(
      '\n\n' +
        '  ❌ No reachable test instance available.\n\n' +
        '  Common causes:\n' +
        '    • VPN not connected (if your instances are private)\n' +
        '    • Stale credentials in targets.cjs\n' +
        '    • Wrong INSTANCE URLs\n\n' +
        '  Quick checks:\n' +
        '    • curl -I <instance-url>          (network reachability)\n' +
        '    • pnpm check:versions --all      (per-instance health probe)\n' +
        '    • pnpm doctor                  (full preflight)\n\n' +
        `  See: ${SETUP_DOC}\n`
    );
  }

  log('=== Global Setup: Complete ===\n');
}

module.exports = globalSetup;
module.exports.isInstanceReachable = isInstanceReachable;
