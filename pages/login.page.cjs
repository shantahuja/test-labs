'use strict';

/**
 * Login page object — generic web app login form.
 *
 * Defaults assume:
 *   - Login lives at `/login` (override `loginPath`)
 *   - Username field selector: '#username'
 *   - Password field selector: '#password'
 *   - Submit button selector:  '#submit'
 *
 * Adjust the selectors object to match your platform. The methods below
 * (assertReady, fillCredentials, submit, isFormVisible) work against any
 * form that exposes username/password/submit nodes.
 */

const loginPage = {
  /** Path on the origin where the login form lives. */
  loginPath: '/login',

  selectors: {
    username: '#username',
    password: '#password',
    submit: '#submit',
    // Optional: a "remember me" checkbox if your form has one.
    rememberMe: '#remember_me',
    // Optional: MFA / 2FA gate selectors.
    mfaContainer: '[data-test="mfa"], #mfa',
    mfaHeader: 'h1:has-text("Multi-factor"), h1:has-text("MFA")'
  },

  /**
   * Heuristic: should we attempt authentication on the current URL?
   * URL contains any of these path fragments => yes, login flow expected.
   */
  isLoginUrl(url) {
    const href = String(url ?? '');
    return (
      href.includes('/login') ||
      href.includes('/signin') ||
      href.includes('session_timeout') ||
      href.includes('saml') ||
      href.includes('oauth_redirect')
    );
  },

  async shouldAuthenticate(page, url) {
    if (this.isLoginUrl(url)) return true;
    return this.isFormVisible(page);
  },

  async assertReady(page, timeout = 15000) {
    await page
      .locator(this.selectors.username)
      .waitFor({state: 'visible', timeout});
    await page
      .locator(this.selectors.password)
      .waitFor({state: 'visible', timeout});
    await page
      .locator(this.selectors.submit)
      .waitFor({state: 'visible', timeout});
  },

  async hasRememberMe(page) {
    return page
      .locator(this.selectors.rememberMe)
      .isVisible()
      .catch(() => false);
  },

  async fillCredentials(page, {username, password}) {
    await page.locator(this.selectors.username).fill(username);
    await page.locator(this.selectors.password).fill(password);
  },

  async submit(page) {
    await page.locator(this.selectors.submit).click();
  },

  async isFormVisible(page) {
    return page
      .locator(this.selectors.username)
      .isVisible()
      .catch(() => false);
  },

  async isMfaVisible(page) {
    return (
      (await page
        .locator(this.selectors.mfaContainer)
        .isVisible()
        .catch(() => false)) ||
      (await page
        .locator(this.selectors.mfaHeader)
        .isVisible()
        .catch(() => false))
    );
  }
};

module.exports = {loginPage};
