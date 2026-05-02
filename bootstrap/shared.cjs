'use strict';

const path = require('node:path');
const fs = require('node:fs');
const {chromium} = require('@playwright/test');

const REPO_ROOT = path.resolve(__dirname, '..');
const LOG_FILE = path.join(REPO_ROOT, 'target/e2e-logs/test-labs.log');
const AUTH_FILE = path.join(REPO_ROOT, '.auth/user.json');
const SCREENSHOTS_DIR = path.join(REPO_ROOT, 'target/e2e-screenshots');
const BROWSER_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--disable-accelerated-2d-canvas',
  '--no-first-run',
  '--no-zygote',
  '--single-process',
  '--disable-gpu'
];

function log(msg) {
  const taggedMessage = `[e2e] ${msg}`;
  console.log(taggedMessage);
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), {recursive: true});
    fs.appendFileSync(LOG_FILE, taggedMessage + '\n');
  } catch {
    // log file is best-effort; never fail setup over it
  }
}

function ensureAuthDir() {
  const authDir = path.dirname(AUTH_FILE);
  fs.mkdirSync(authDir, {recursive: true});
  return authDir;
}

async function launchBrowser(opts = {}) {
  return chromium.launch({headless: true, args: BROWSER_ARGS, ...opts});
}

async function takeScreenshot(page, name) {
  await fs.promises.mkdir(SCREENSHOTS_DIR, {recursive: true});
  const filepath = path.join(SCREENSHOTS_DIR, name);
  await page.screenshot({path: filepath, fullPage: true});
  console.log(`[screenshot] ${filepath}`);
  return filepath;
}

module.exports = {
  REPO_ROOT,
  LOG_FILE,
  AUTH_FILE,
  SCREENSHOTS_DIR,
  BROWSER_ARGS,
  log,
  ensureAuthDir,
  launchBrowser,
  takeScreenshot
};
