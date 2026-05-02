/**
 * Shared login helper for specs that use the default `page` fixture.
 *
 * `storageState` cookies can go stale when other specs create their own
 * browser contexts (each new login may rotate the session cookie). This
 * helper detects stale auth and re-logs in transparently.
 *
 * Also: directly hitting the unit-under-test page on some platforms without
 * a parent shell session triggers an "Authentication Error" / login bounce.
 * This helper navigates via the shell home first to establish session
 * context, then to the target page.
 *
 * Usage in specs:
 *   import {ensureLoggedIn} from '../../helpers/session-guard.mjs';
 *
 *   test.beforeEach(async ({page}, testInfo) => {
 *     await ensureLoggedIn(page, {
 *       origin: testInfo.project.use.baseURL,
 *       targetPath: '/app/home',
 *       // impersonate defaults to false
 *     });
 *   });
 */

import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);

const {
  getDefaultOrigin,
  getCredentialsForOrigin,
  IMPERSONATE_USER
} = require('../targets.cjs');
const {loginPage} = require('../pages/login.page.cjs');
const {hostShellPage} = require('../pages/shell.page.cjs');

/**
 * Ensure the page is authenticated and at `targetPath`. If the session is
 * stale, re-logs in. When `impersonate: true` (and IMPERSONATE_USER is set)
 * also re-impersonates after re-login — needed on platforms where the
 * admin user lacks the role required by the unit under test.
 *
 * @param {import('playwright/test').Page} page
 * @param {object} opts
 * @param {string} opts.origin       - instance origin URL (default: getDefaultOrigin())
 * @param {string} opts.targetPath   - path to land on (default: '/app/home')
 * @param {boolean} opts.impersonate - re-impersonate after re-login
 *                                     (default: true if IMPERSONATE_USER is set)
 */
export async function ensureLoggedIn(
  page,
  {origin: originOpt, targetPath = '/app/home', impersonate} = {}
) {
  const origin = originOpt || getDefaultOrigin();
  const target = `${origin}${targetPath}`;
  const shouldImpersonate =
    impersonate === undefined ? Boolean(IMPERSONATE_USER) : impersonate;

  await page.goto(target, {waitUntil: 'domcontentloaded', timeout: 60000});

  const url = page.url();
  let didReAuth = false;

  // Login if needed
  if (loginPage.isLoginUrl(url)) {
    if (!url.includes(loginPage.loginPath)) {
      await page.goto(`${origin}${loginPage.loginPath}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000
      });
    }

    const {username, password} = getCredentialsForOrigin(origin);
    await loginPage.assertReady(page);
    await loginPage.fillCredentials(page, {username, password});
    await loginPage.submit(page);
    await page.waitForLoadState('domcontentloaded');
    didReAuth = true;
    console.log(
      `[ensure-auth] Re-authenticated as ${username} (session was stale)`
    );

    // Re-impersonate if requested AND IMPERSONATE_USER is configured.
    if (shouldImpersonate && IMPERSONATE_USER) {
      const shellHome = `${origin}${hostShellPage.shellHomePath}`;
      await page.goto(shellHome, {waitUntil: 'networkidle', timeout: 60000});

      console.log(
        `[ensure-auth] Re-impersonating as ${IMPERSONATE_USER}...`
      );
      await hostShellPage.impersonateUser(page, IMPERSONATE_USER);
      console.log(`[ensure-auth] ✓ Re-impersonated as ${IMPERSONATE_USER}`);
    }

    // Navigate back to the target path
    await page.goto(target, {
      waitUntil: 'domcontentloaded',
      timeout: 60000
    });
  }

  // Wait for page to settle
  await page.waitForLoadState('networkidle').catch(() => {});

  return {didReAuth};
}
