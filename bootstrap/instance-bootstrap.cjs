'use strict';

const {loginPage} = require('../pages/login.page.cjs');
const {hostShellPage} = require('../pages/shell.page.cjs');
const {log, launchBrowser, takeScreenshot} = require('./shared.cjs');
const {persistAuthState} = require('./session.cjs');

/**
 * Default post-login navigation target. Override via opts.postLoginPath.
 * Most apps will want to land on a specific page so the auth cookie pins
 * to the right context (some platforms issue session cookies scoped by
 * URL prefix).
 */
const DEFAULT_POST_LOGIN_PATH = '/app/home';

/**
 * Bootstrap: login, optionally impersonate, save session.
 *
 * For impersonation flows: login -> host-shell home -> open user menu ->
 *                          impersonate target user -> save session.
 * For plain logins:        login -> postLoginPath -> save session.
 *
 * Specs reuse the stored session via Playwright's `storageState` and don't
 * re-log in.
 *
 * @param {object} opts
 * @param {string} opts.username
 * @param {string} opts.password
 * @param {string} opts.origin              - Instance URL
 * @param {string} opts.authFile            - Where to save storageState
 * @param {string} [opts.impersonateAs]     - Display name to impersonate (if your app supports it)
 * @param {string} [opts.postLoginPath]     - Path to navigate to after login
 * @param {string} [opts.failureScreenshotName]
 */
async function instanceBootstrap({
  username,
  password,
  origin,
  authFile,
  impersonateAs,
  postLoginPath = DEFAULT_POST_LOGIN_PATH,
  failureScreenshotName = 'setup-error.png'
}) {
  log(
    `[instance-bootstrap] Login on ${origin}` +
      (impersonateAs ? ` -> impersonate ${impersonateAs}` : '')
  );

  let browser;
  let page;
  try {
    browser = await launchBrowser();
    page = await browser.newPage();

    // Step 1: Navigate to login
    const loginUrl = `${origin}${loginPage.loginPath}`;
    log(`[instance-bootstrap] Navigating to ${loginUrl}`);
    await page.goto(loginUrl, {waitUntil: 'domcontentloaded', timeout: 60000});
    log(`[instance-bootstrap] At: ${page.url()}`);

    // Step 2: Login if needed
    if (await loginPage.shouldAuthenticate(page, page.url())) {
      log('[instance-bootstrap] Filling credentials...');
      await loginPage.assertReady(page);
      await loginPage.fillCredentials(page, {username, password});
      await loginPage.submit(page);
      log(`[instance-bootstrap] Post-login: ${page.url()}`);
    }

    // Step 3: Impersonate if requested
    if (impersonateAs) {
      const shellHome = `${origin}${hostShellPage.shellHomePath}`;
      if (!page.url().includes(hostShellPage.shellPathSegment)) {
        log(`[instance-bootstrap] Navigating to host-shell home for impersonation`);
        await page.goto(shellHome, {waitUntil: 'networkidle', timeout: 60000});
      }

      log(`[instance-bootstrap] Impersonating as ${impersonateAs}...`);
      await hostShellPage.impersonateUser(page, impersonateAs);
      log(`[instance-bootstrap] ✓ Impersonated as ${impersonateAs}`);

      // Navigate to post-login target via the host shell to pin the session.
      const target = `${origin}${postLoginPath}`;
      log(`[instance-bootstrap] Navigating to ${target}`);
      await page.goto(target, {waitUntil: 'domcontentloaded', timeout: 60000});
      await page.waitForLoadState('networkidle').catch(() => {});
      log(`[instance-bootstrap] At: ${page.url()}`);
    } else {
      // Plain login flow: just navigate to the post-login target.
      const target = `${origin}${postLoginPath}`;
      if (!page.url().includes(postLoginPath)) {
        log(`[instance-bootstrap] Navigating to ${target}`);
        await page.goto(target, {waitUntil: 'domcontentloaded', timeout: 60000});
        await page.waitForLoadState('networkidle').catch(() => {});
        log(`[instance-bootstrap] At: ${page.url()}`);
      }
    }

    log('[instance-bootstrap] ✓ Login complete');
    await persistAuthState({
      page,
      authFile,
      reason: impersonateAs ? 'impersonated' : 'plain-login'
    });

    return {browser, page};
  } catch (err) {
    if (page) {
      await takeScreenshot(page, failureScreenshotName).catch(() => {});
    }
    throw err;
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        // ignore
      }
    }
  }
}

module.exports = {instanceBootstrap};
