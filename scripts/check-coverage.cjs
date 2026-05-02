#!/usr/bin/env node
'use strict';

/**
 * Audit the `coverage-matrix.json` against actual annotation() calls in
 * spec files, and validate the structural integrity of the config itself.
 *
 * Validation rules:
 *   1. ci.folders is a non-empty array of strings, each must exist as a
 *      real directory under tests/.
 *   2. nightlyFolders / weeklyFolders / biweeklyFolders — same directory
 *      check if present.
 *   3. covered.<release>.tickets: each ticket ID maps to spec file(s).
 *      Every listed spec must exist on disk AND contain an
 *      annotation('<ticket-id>') call somewhere in its source.
 *   4. Pending entries (covered.<release>.pending) are reported but not
 *      enforced — intentional backlog.
 *
 * Exit codes:
 *   0 — all checks pass
 *   1 — any check fails (CI fails the build)
 */

const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(REPO_ROOT, 'coverage-matrix.json');

const C = process.stdout.isTTY
  ? {red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', dim: '\x1b[2m', reset: '\x1b[0m'}
  : {red: '', green: '', yellow: '', dim: '', reset: ''};

function fail(msg) {
  console.error(`${C.red}✗${C.reset} ${msg}`);
  return false;
}

function ok(msg) {
  console.log(`${C.green}✓${C.reset} ${msg}`);
}

function warn(msg) {
  console.warn(`${C.yellow}⚠${C.reset} ${msg}`);
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    throw new Error(`coverage-matrix.json not found at ${CONFIG_PATH}`);
  }
  const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`coverage-matrix.json is not valid JSON: ${err.message}`);
  }
}

function normaliseSpecs(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') return [value];
  return null;
}

function specAnnotatesTicket(specPath, ticketId) {
  const absPath = path.join(REPO_ROOT, specPath);
  if (!fs.existsSync(absPath)) return {exists: false, annotated: false};
  const src = fs.readFileSync(absPath, 'utf8');
  const escaped = ticketId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `annotation\\s*\\([^)]*['"\`]${escaped}['"\`]`,
    'm'
  );
  return {exists: true, annotated: re.test(src)};
}

function validateFolderBlock(blockName, cfg, errors) {
  if (!cfg || typeof cfg !== 'object') {
    errors.push(`${blockName} must be an object with a "folders" array`);
    return;
  }
  const folders = cfg.folders;
  if (!Array.isArray(folders)) {
    errors.push(`${blockName}.folders must be an array`);
    return;
  }
  for (const f of folders) {
    if (typeof f !== 'string' || f.length === 0) {
      errors.push(`${blockName}.folders contains invalid entry: ${JSON.stringify(f)}`);
      continue;
    }
    const dir = path.join(REPO_ROOT, 'tests', f);
    if (!fs.existsSync(dir)) {
      errors.push(`${blockName}.folders references missing directory: tests/${f}/`);
    } else if (!fs.statSync(dir).isDirectory()) {
      errors.push(`tests/${f} (referenced by ${blockName}.folders) is not a directory`);
    }
  }
}

function validateCi(config, errors) {
  if (!config.ci || typeof config.ci !== 'object') {
    errors.push('ci block is missing or not an object');
    return;
  }
  const folders = config.ci.folders;
  if (!Array.isArray(folders) || folders.length === 0) {
    errors.push('ci.folders must be a non-empty array');
    return;
  }
  for (const f of folders) {
    if (typeof f !== 'string' || f.length === 0) {
      errors.push(`ci.folders contains invalid entry: ${JSON.stringify(f)}`);
      continue;
    }
    const dir = path.join(REPO_ROOT, 'tests', f);
    if (!fs.existsSync(dir)) {
      errors.push(`ci.folders references missing directory: tests/${f}/`);
    } else if (!fs.statSync(dir).isDirectory()) {
      errors.push(`tests/${f} is not a directory`);
    }
  }
}

function validateCadenceFolders(config, errors) {
  for (const block of ['nightlyFolders', 'weeklyFolders', 'biweeklyFolders']) {
    if (config[block] === undefined) continue;
    validateFolderBlock(block, config[block], errors);
  }
}

function validateCovered(config, errors) {
  const covered = config.covered;
  if (covered === undefined) {
    warn('covered block is absent — no coverage claims to validate');
    return;
  }
  if (!covered || typeof covered !== 'object') {
    errors.push('covered must be an object keyed by release name');
    return;
  }

  for (const [release, releaseCfg] of Object.entries(covered)) {
    if (release.startsWith('$')) continue;
    if (!releaseCfg || typeof releaseCfg !== 'object') {
      errors.push(`covered.${release} must be an object`);
      continue;
    }

    const tickets = releaseCfg.tickets;
    if (tickets === undefined) continue;
    if (!tickets || typeof tickets !== 'object' || Array.isArray(tickets)) {
      errors.push(`covered.${release}.tickets must be an object map`);
      continue;
    }

    for (const [ticketId, specs] of Object.entries(tickets)) {
      if (ticketId.startsWith('$')) continue;
      const specList = normaliseSpecs(specs);
      if (!specList) {
        errors.push(`covered.${release}.tickets.${ticketId} must be a string or array of strings`);
        continue;
      }
      if (specList.length === 0) {
        errors.push(`covered.${release}.tickets.${ticketId} has no spec files listed`);
        continue;
      }
      for (const spec of specList) {
        if (typeof spec !== 'string') {
          errors.push(`covered.${release}.tickets.${ticketId} entry is not a string: ${JSON.stringify(spec)}`);
          continue;
        }
        const result = specAnnotatesTicket(spec, ticketId);
        if (!result.exists) {
          errors.push(`${ticketId}: listed spec does not exist on disk: ${spec}`);
          continue;
        }
        if (!result.annotated) {
          errors.push(`${ticketId}: spec ${spec} has no annotation('${ticketId}') call`);
          continue;
        }
        ok(`${ticketId.padEnd(16)} → ${spec}`);
      }
    }

    const pending = releaseCfg.pending;
    if (pending && typeof pending === 'object' && !Array.isArray(pending)) {
      const keys = Object.keys(pending).filter(k => !k.startsWith('$'));
      if (keys.length > 0) {
        warn(`covered.${release}.pending has ${keys.length} unannotated item(s): ${keys.join(', ')}`);
      }
    }
  }
}

function main() {
  console.log(`${C.dim}check-coverage: ${path.relative(REPO_ROOT, CONFIG_PATH)}${C.reset}\n`);

  let config;
  try {
    config = loadConfig();
  } catch (err) {
    fail(err.message);
    process.exit(1);
  }

  const errors = [];
  validateCi(config, errors);
  validateCadenceFolders(config, errors);
  validateCovered(config, errors);

  console.log('');
  if (errors.length === 0) {
    ok(`coverage check passed (ci folders: ${config.ci?.folders?.join(', ')})`);
    process.exit(0);
  }

  for (const e of errors) fail(e);
  console.error(`\n${C.red}coverage check failed: ${errors.length} error(s)${C.reset}`);
  process.exit(1);
}

main();
