/**
 * Thin delegator for Playwright globalSetup.
 *
 * All logic lives in ./bootstrap/ modules:
 *   shared.cjs              - constants, log(), takeScreenshot()
 *   session.cjs             - persistAuthState
 *   instance-bootstrap.cjs  - login + optional impersonation + save session
 *   main.cjs                - chronological orchestrator
 */
'use strict';

const globalSetup = require('./bootstrap/main.cjs');

module.exports = globalSetup;
