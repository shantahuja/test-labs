'use strict';

const fs = require('node:fs');
const {SESSION_COOKIE_NAME} = require('../targets.cjs');
const {log} = require('./shared.cjs');

async function persistAuthState({page, authFile, reason}) {
  await page.context().storageState({path: authFile});
  try {
    const state = JSON.parse(fs.readFileSync(authFile, 'utf8'));
    const hasSession = (state.cookies || []).some(
      c => c.name === SESSION_COOKIE_NAME
    );
    const mtime = fs.statSync(authFile).mtimeMs;
    log(
      `Session state saved to .auth/user.json (${reason}); ` +
        `cookies=${state.cookies?.length || 0} ` +
        `${SESSION_COOKIE_NAME}=${hasSession ? 'present' : 'missing'} ` +
        `mtime=${mtime ?? 'unknown'}`
    );
  } catch {
    log(`Session state saved to .auth/user.json (${reason})`);
  }
}

module.exports = {
  SESSION_COOKIE_NAME,
  persistAuthState
};
