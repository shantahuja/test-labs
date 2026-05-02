#!/usr/bin/env node
'use strict';

/**
 * inspect.cjs — Headed browser investigation helper.
 *
 * Launches a visible Chromium, logs in, navigates to a target page,
 * and waits for you to inspect the browser. Press Enter in the
 * terminal to close.
 *
 * Usage:
 *   node scripts/inspect.cjs --target home
 *   node scripts/inspect.cjs --target home --user impersonate
 *   node scripts/inspect.cjs --target login --instance secondary
 *   node scripts/inspect.cjs --target custom --url /admin/health
 *
 * Targets:
 *   home       — postLoginPath from instance-bootstrap (default: /app/home)
 *   login      — Just the login page
 *   custom     — Provide --url for any path
 *
 * Users:
 *   self          — Login with the configured credentials, no impersonation (default)
 *   impersonate   — Login + impersonate IMPERSONATE_USER from targets.cjs
 *
 * Instance type: passed as --instance <type-name>. Defaults to 'primary'.
 */

const {chromium} = require('@playwright/test');
const readline = require('node:readline');
const {
  INSTANCES,
  IMPERSONATE_USER
} = require('../targets.cjs');
const {loginPage} = require('../pages/login.page.cjs');
const {hostShellPage} = require('../pages/shell.page.cjs');

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {
    target: 'home',
    user: 'self',
    instance: 'primary',
    url: null,
    message: null,
    ticket: null
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--target' && args[i + 1]) opts.target = args[++i];
    else if (arg === '--user' && args[i + 1]) opts.user = args[++i];
    else if (arg === '--instance' && args[i + 1]) opts.instance = args[++i];
    else if (arg === '--url' && args[i + 1]) opts.url = args[++i];
    else if (arg === '--message' && args[i + 1]) opts.message = args[++i];
    else if (arg === '--ticket' && args[i + 1]) opts.ticket = args[++i];
    else if (arg === '--help' || arg === '-h') {
      console.log(`
Usage: node scripts/inspect.cjs [options]

Options:
  --target <name>     Target page: home, login, custom
  --user <name>       Auth path: self (default) or impersonate
  --instance <type>   Instance type from targets.cjs (default: primary)
  --url <path>        Custom URL path (use with --target custom)
  --message <text>    What to inspect — printed when browser is ready
  --ticket <id>       Ticket number for context
  --help              Show this help
      `);
      process.exit(0);
    }
  }
  return opts;
}

function resolveTarget(target, origin, customUrl) {
  const targets = {
    home: `${origin}${hostShellPage.shellHomePath}`,
    login: `${origin}${loginPage.loginPath}`,
    custom: customUrl ? `${origin}${customUrl}` : `${origin}/`
  };
  return targets[target] || targets.home;
}

function waitForEnter(prompt) {
  return new Promise(resolve => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });
    rl.question(prompt, () => {
      rl.close();
      resolve();
    });
  });
}

async function main() {
  const opts = parseArgs();

  const inst = INSTANCES.find(i => i.type === opts.instance);
  if (!inst) {
    console.error(
      `❌ No instance of type "${opts.instance}" configured.\n` +
        `   Available types: ${[
          ...new Set(INSTANCES.map(i => i.type))
        ].join(', ') || '(none)'}`
    );
    process.exit(1);
  }
  const origin = inst.url;
  const {username, password} = inst.credentials;

  console.log('');
  console.log('╔══════════════════════════════════════════════════════════╗');
  console.log('║                  🔍 INVESTIGATE MODE                    ║');
  console.log('╠══════════════════════════════════════════════════════════╣');
  if (opts.ticket) {
    console.log(`║  ${opts.ticket.padEnd(55)}║`);
  }
  console.log(`║  Instance: ${inst.label.padEnd(44)}║`);
  console.log(`║  Target:   ${opts.target.padEnd(44)}║`);
  console.log(`║  User:     ${opts.user.padEnd(44)}║`);
  console.log('╚══════════════════════════════════════════════════════════╝');
  console.log('');

  const browser = await chromium.launch({
    headless: false,
    slowMo: 50,
    args: ['--start-maximized']
  });
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: null
  });
  const page = await context.newPage();

  try {
    console.log(`[investigate] Logging in as ${username} on ${origin}...`);
    await page.goto(`${origin}${loginPage.loginPath}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000
    });

    if (await loginPage.shouldAuthenticate(page, page.url())) {
      await loginPage.assertReady(page);
      await loginPage.fillCredentials(page, {username, password});
      await loginPage.submit(page);
      console.log(`[investigate] Logged in. At: ${page.url()}`);
    } else {
      console.log(`[investigate] Already authenticated. At: ${page.url()}`);
    }

    if (opts.user === 'impersonate' && IMPERSONATE_USER) {
      if (!page.url().includes(hostShellPage.shellPathSegment)) {
        await page.goto(`${origin}${hostShellPage.shellHomePath}`, {
          waitUntil: 'networkidle',
          timeout: 60000
        });
      }
      console.log(`[investigate] Impersonating ${IMPERSONATE_USER}...`);
      await hostShellPage.impersonateUser(page, IMPERSONATE_USER);
      console.log(`[investigate] Impersonated as ${IMPERSONATE_USER}`);
    }

    const targetUrl = resolveTarget(opts.target, origin, opts.url);
    console.log(`[investigate] Navigating to: ${targetUrl}`);
    await page.goto(targetUrl, {waitUntil: 'networkidle', timeout: 60000});
    console.log(`[investigate] At: ${page.url()}`);

    console.log('');
    console.log('┌──────────────────────────────────────────────────────────┐');
    console.log('│                    BROWSER IS READY                      │');
    console.log('├──────────────────────────────────────────────────────────┤');
    if (opts.ticket) {
      console.log(`│  ${opts.ticket.padEnd(55)}│`);
    }
    if (opts.message) {
      const words = opts.message.split(' ');
      let line = '│  ';
      for (const word of words) {
        if (line.length + word.length > 55) {
          console.log(line.padEnd(58) + '│');
          line = '│  ';
        }
        line += word + ' ';
      }
      if (line.trim() !== '│') {
        console.log(line.padEnd(58) + '│');
      }
    } else {
      console.log('│  Inspect the browser. The page is loaded and ready.     │');
    }
    console.log('│                                                          │');
    console.log('│  Press Enter in this terminal to close the browser.      │');
    console.log('└──────────────────────────────────────────────────────────┘');
    console.log('');

    await waitForEnter('  → Press Enter to close browser... ');
  } catch (err) {
    console.error(`[investigate] Error: ${err.message}`);
    console.log('');
    console.log('  Browser is still open. Inspect the error state.');
    console.log('');
    await waitForEnter('  → Press Enter to close browser... ');
  } finally {
    await browser.close();
    console.log('[investigate] Browser closed.');
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
