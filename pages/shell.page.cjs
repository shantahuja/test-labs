'use strict';

/**
 * Host-shell page object.
 *
 * "Host shell" = the parent application chrome that wraps the unit under
 * test (e.g. an admin console, a workspace navigator, a dashboard frame).
 * If your app has a top-level shell with its own user menu / impersonation
 * UI / nav, model it here.
 *
 * If your app DOES NOT have an embedding shell (the unit under test is the
 * whole site), you can leave the impersonation methods unimplemented and
 * set `IMPERSONATE_USER` to '' in `targets.cjs`. The bootstrap will
 * skip impersonation entirely.
 *
 * Locator strategy:
 *   - Prefer role / aria-label / semantic text over brittle CSS chains.
 *   - For shadow-DOM web components, pierce with Playwright's locator
 *     chaining rather than deep CSS.
 *
 * Adapt the selectors block to match your shell. The placeholder values
 * are conservative defaults that won't match anything specific.
 */

const hostShellPage = {
  /** Path on the origin where the shell home lives. */
  shellHomePath: '/app/home',

  /**
   * Substring used to detect "are we currently in the shell?" — lets
   * instance-bootstrap skip a redundant navigation if the post-login
   * URL already lives under the shell.
   */
  shellPathSegment: '/app/',

  selectors: {
    // Header utility bar — user avatar / menu trigger
    userMenuButton: '[data-test="user-menu"], [aria-label="User menu"]',

    // Inside the user menu dropdown — clickable label that opens
    // an "impersonate user" modal.
    impersonateUserLabel:
      '[data-test="impersonate-user"], [role="menuitem"]:has-text("Impersonate")',

    modal: {
      searchInput:
        '[data-test="impersonate-search"], input[placeholder*="user"]',
      cancelButton:
        '[data-test="impersonate-cancel"], button:has-text("Cancel")',
      confirmButton:
        '[data-test="impersonate-confirm"], button:has-text("Impersonate")'
    },

    dropdownList: '[data-test="impersonate-dropdown"], [role="listbox"]',
    dropdownItem: '[data-test="impersonate-option"], [role="option"]'
  },

  /**
   * Wait for the shell home page to hydrate. Looks for the user menu
   * avatar in the header. Throws if we got bounced to a session-timeout
   * page (caller can catch + re-auth).
   */
  async assertHomeHydrated(page, timeout = 30000) {
    if (
      page.url().includes('session_timeout') ||
      page.url().includes('/login')
    ) {
      throw new Error(
        '[assertHomeHydrated] Redirected back to login (session expired)'
      );
    }
    await page
      .locator(this.selectors.userMenuButton)
      .waitFor({state: 'visible', timeout});
  },

  async openUserMenu(page) {
    const avatar = page.locator(this.selectors.userMenuButton);
    await avatar.waitFor({state: 'visible', timeout: 10000});
    await avatar.click();
  },

  async clickImpersonateUser(page) {
    const label = page.locator(this.selectors.impersonateUserLabel);
    await label.waitFor({state: 'visible', timeout: 10000});
    await label.click();
  },

  async assertImpersonateModalVisible(page, timeout = 10000) {
    await page
      .locator(this.selectors.modal.searchInput)
      .waitFor({state: 'visible', timeout});
  },

  async searchAndSelectUser(page, displayName) {
    const input = page.locator(this.selectors.modal.searchInput);
    await input.fill(displayName);

    const item = page.locator(this.selectors.dropdownItem).filter({
      hasText: displayName
    });
    await item.first().waitFor({state: 'visible', timeout: 15000});
    await item.first().click();
  },

  async confirmImpersonation(page) {
    const btn = page.locator(this.selectors.modal.confirmButton);
    await btn.waitFor({state: 'visible', timeout: 10000});
    await btn.click();
  },

  /**
   * Full impersonation flow: open menu -> click impersonate -> search user
   * -> select -> confirm. Waits for page to settle after impersonation
   * (the platform typically rotates the session cookie at this point).
   */
  async impersonateUser(page, displayName) {
    await this.openUserMenu(page);
    await this.clickImpersonateUser(page);
    await this.assertImpersonateModalVisible(page);
    await this.searchAndSelectUser(page, displayName);
    await this.confirmImpersonation(page);

    await page.waitForLoadState('domcontentloaded', {timeout: 30000});
    await this.assertHomeHydrated(page);
  },

  /**
   * End the current impersonation session. Same menu as "Impersonate" —
   * the label flips to "End impersonation" while one is active. Adapt
   * the selector if your shell uses different copy.
   */
  async endImpersonation(page) {
    await this.openUserMenu(page);
    const endLabel = page.locator(
      '[data-test="end-impersonation"], [role="menuitem"]:has-text("End impersonation")'
    );
    await endLabel.first().waitFor({state: 'visible', timeout: 10000});
    await endLabel.first().click();
    await page.waitForLoadState('domcontentloaded', {timeout: 30000});
    await this.assertHomeHydrated(page);
  }
};

module.exports = {hostShellPage};
