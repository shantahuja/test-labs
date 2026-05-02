import {test, expect} from '../../../test-base.mjs';
import {ensureLoggedIn} from '../../../helpers/session-guard.mjs';

/**
 * Sample UI smoke test.
 *
 * Replaces the placeholder selectors and target path with values that
 * make sense for your app. The structure (beforeEach -> ensureLoggedIn,
 * page-level assertions) is what to keep.
 */
test.describe('home page smoke', () => {
  test.beforeEach(async ({page}, testInfo) => {
    await ensureLoggedIn(page, {
      origin: testInfo.project.use.baseURL,
      targetPath: '/app/home'
    });
  });

  test('home page returns 200 and renders body content', async ({
    page,
    annotation
  }) => {
    annotation('TICKET-1');

    const response = await page.goto('/app/home', {
      waitUntil: 'domcontentloaded',
      timeout: 60000
    });

    const status = response?.status();
    console.log(`[home] status=${status}, url=${page.url()}`);
    expect(status, 'home should return 200').toBe(200);

    // Wait for the page to settle, then assert body content is non-trivial.
    await page.waitForLoadState('networkidle').catch(() => {});
    const bodyText = await page.textContent('body');
    expect(
      bodyText?.length || 0,
      'home page should have substantive content'
    ).toBeGreaterThan(50);
  });

  test('no console errors during initial render', async ({page, annotation}) => {
    annotation('TICKET-1');
    const consoleErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/app/home', {waitUntil: 'networkidle'});

    // Filter known-noisy errors here if needed (third-party scripts, etc.)
    const realErrors = consoleErrors;
    expect(
      realErrors,
      `Console errors during render:\n${realErrors.join('\n')}`
    ).toHaveLength(0);
  });
});
