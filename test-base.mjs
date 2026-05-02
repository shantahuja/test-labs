import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test as base} from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCREENSHOTS_DIR = path.join(__dirname, 'target/e2e-screenshots');

/**
 * Extended test fixtures for traceability + local debugging.
 *
 * Usage in specs:
 *   import {test, expect} from '../test-base.mjs';
 *
 *   test('home page renders', async ({page, annotation, snap}) => {
 *     annotation('TICKET-123');
 *     await snap('take');  // saves to target/e2e-screenshots/
 *     // test body
 *   });
 *
 * annotation: marks a test with a ticket number for traceability. Default
 *             implementation is a no-op that just appends to the test info
 *             title — replace with your own SDLC reporter integration if
 *             you have one (Xray, TestRail, Allure, etc.).
 * snap:       one-liner troubleshooting capture — auto-names by test title
 *             + label + timestamp. Output dir is gitignored — local only.
 */
export const test = base.extend({
  snap: [
    async ({page}, use, testInfo) => {
      const snap = async (label = 'debug') => {
        await fs.promises.mkdir(SCREENSHOTS_DIR, {recursive: true});
        const slug = testInfo.title
          .replace(/\s+/g, '-')
          .replace(/[^a-z0-9-]/gi, '')
          .toLowerCase()
          .slice(0, 60);
        const filename = `${slug}-${label}-${Date.now()}.png`;
        const filepath = path.join(SCREENSHOTS_DIR, filename);
        await page.screenshot({path: filepath, fullPage: true});
        console.log(`[screenshot] ${filepath}`);
      };
      await use(snap);
    },
    {auto: false}
  ],
  annotation: [
    async ({}, use, testInfo) => {
      // Default: append the ticket number(s) to the testInfo annotations
      // list. Playwright's HTML reporter renders these inline, and JUnit
      // reporters can pick them up too. Replace with your SDLC reporter's
      // `annotation()` if you wire one in.
      await use((...ticketIds) => {
        for (const id of ticketIds) {
          testInfo.annotations.push({type: 'ticket', description: String(id)});
        }
      });
    },
    {auto: false}
  ]
});

export {expect} from '@playwright/test';
