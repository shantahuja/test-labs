'use strict';

const path = require('node:path');

/**
 * Shared constants for the E2E test infrastructure.
 *
 * Centralises values that appear across multiple modules so a change
 * (e.g. the platform renames its session cookie) is a one-line fix here.
 *
 * This file is the only one most operators need to edit.
 */

const REPO_ROOT = path.resolve(__dirname);

/**
 * Name of the session cookie your application uses. The default 'SESSION'
 * is generic; pick whatever your platform issues at login (e.g. JSESSIONID,
 * connect.sid, sid). Used by the session helper for log lines + sanity
 * checks. The browser context cookie jar carries it automatically.
 */
const SESSION_COOKIE_NAME = 'SESSION';

/**
 * Test instance definitions.
 *
 * Each entry is a target environment the suite can run against. The first
 * reachable instance with valid credentials wins the global-setup race.
 *
 * Type taxonomy is convention only — pick names that match how YOUR ops
 * team labels environments. The defaults provided here:
 *
 *   primary   - Long-lived shared test environment. Most CI runs target this.
 *   secondary - Backup primary or alternate region. Tried after primary.
 *   tertiary  - Ephemeral / per-developer instance (often local). Tried last.
 *
 * Adapt: rename, drop, or add types as needed. The cascade order is set in
 * `bootstrap/main.cjs` (search for `candidates`).
 *
 * Refreshing credentials:
 *   The default config carries plain credentials inline for local dev. CI
 *   should pull from a secret store (Jenkins credentials, Vault, 1Password,
 *   etc.) and either inject E2E_USERNAME/E2E_PASSWORD env vars or implement
 *   `getInstanceCredentials()` in `bootstrap/main.cjs`.
 *
 * Runtime overrides:
 *   TEST_INSTANCE=https://...   - override default origin
 *   E2E_USERNAME=...  E2E_PASSWORD=... - override credentials
 *   E2E_INSTANCE_URL=https://... - set by global-setup; consumers read this
 */
const INSTANCES = [
  // ── Primary instance (CI default) ──
  {
    label: 'primary-staging',
    url: 'https://staging.example.com',
    type: 'primary',
    // ⚠️ DELETE PASSWORD BEFORE COMMITTING — local-dev-only convenience field.
    credentials: {username: '', password: ''}
  },

  // ── Secondary / backup instance ──
  {
    label: 'secondary-staging',
    url: 'https://staging-backup.example.com',
    type: 'secondary',
    credentials: {username: '', password: ''}
  },

  // ── Tertiary / local dev / ephemeral instance ──
  // Often a local server, a developer pod, or a feature-branch deployment.
  // Default to test/test so the scaffold runs out of the box against any
  // simple HTTP basic-auth backend.
  {
    label: 'local-dev',
    url: 'http://localhost:8080',
    type: 'tertiary',
    credentials: {username: 'test', password: 'test'}
  }
];

/**
 * Default origin when no explicit `origin` is provided. Returns the env
 * override or the first configured instance.
 */
function getDefaultOrigin() {
  if (process.env.TEST_INSTANCE) return process.env.TEST_INSTANCE;
  if (process.env.E2E_INSTANCE_URL) return process.env.E2E_INSTANCE_URL;
  const inst = INSTANCES[0];
  if (!inst) {
    throw new Error(
      'No instances configured in targets.cjs INSTANCES. ' +
        'Add at least one entry to run tests.'
    );
  }
  return inst.url;
}

/**
 * Look up credentials for an origin URL by matching its hostname against
 * INSTANCES. Throws if no match — better to fail loudly than silently use
 * a default and hit cryptic 401s.
 */
function getCredentialsForOrigin(origin) {
  if (process.env.E2E_USERNAME && process.env.E2E_PASSWORD) {
    return {username: process.env.E2E_USERNAME, password: process.env.E2E_PASSWORD};
  }
  let hostname;
  try {
    hostname = new URL(origin).hostname;
  } catch {
    throw new Error(`Invalid origin URL: ${origin}`);
  }
  const inst = INSTANCES.find(i => {
    try {
      return hostname.includes(new URL(i.url).hostname);
    } catch {
      return false;
    }
  });
  if (!inst?.credentials?.username || !inst?.credentials?.password) {
    throw new Error(
      `No credentials configured for ${hostname} in targets.cjs INSTANCES. ` +
        'Add the entry or set E2E_USERNAME/E2E_PASSWORD env vars.'
    );
  }
  return inst.credentials;
}

/** Whether at least one instance of the given type is configured. */
function hasInstanceType(type) {
  return INSTANCES.some(i => i.type === type);
}

/**
 * User to impersonate after admin login on environments where the admin
 * lacks the role required by the unit under test. Set to an empty string
 * to skip impersonation entirely (most apps don't need this).
 *
 * Override at runtime with the IMPERSONATE_USER env var.
 */
const IMPERSONATE_USER = process.env.IMPERSONATE_USER || '';

/**
 * Optional secret-store config — placeholder. Implementations live in
 * `bootstrap/main.cjs#getInstanceCredentials`. The default scaffold
 * does NOT pull from any secret store; CI users should wire their own
 * (Jenkins withCredentials, HashiCorp Vault, AWS Secrets Manager, etc.)
 * and either:
 *   1. Set E2E_USERNAME / E2E_PASSWORD env vars before launching, or
 *   2. Replace the SECRET_STORE block here with their own and update
 *      `getInstanceCredentials()` accordingly.
 */
const SECRET_STORE = {
  // e.g. enable a vault integration:
  //   provider: 'vault',
  //   path: 'secret/teams/myapp/staging-creds'
};

/**
 * Optional notification webhook config. The default scaffold does not
 * notify anywhere; the Jenkinsfile's `Notify` stage is gated to master
 * and is a no-op when WEBHOOK_URL is unset. Wire in your own webhook
 * fetch logic in `scripts/teams-report.cjs` if you want a Teams/Slack
 * card on every run.
 */
const NOTIFY = {
  WEBHOOK_URL: process.env.WEBHOOK_URL || ''
};

module.exports = {
  SESSION_COOKIE_NAME,
  REPO_ROOT,
  IMPERSONATE_USER,
  INSTANCES,
  SECRET_STORE,
  NOTIFY,
  getDefaultOrigin,
  getCredentialsForOrigin,
  hasInstanceType
};
