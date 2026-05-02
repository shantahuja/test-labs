'use strict';

/**
 * Build / version probe.
 *
 * Reads the deployed build version off an instance and returns a structured
 * shape — without asserting. Caller decides what to do with the value
 * (log it, compare against expected, gate the run, etc.).
 *
 * Default implementation hits a generic `/version` JSON endpoint that
 * returns `{ version, gitCommit, buildTime }`. Replace `BUILD_INFO_PATH`
 * and the parsing logic to match your platform's version surface (e.g.
 * `/_admin/status`, `/api/health`, an upgrade-monitor HTML page, etc.).
 *
 * Used by `scripts/check-versions.cjs` to print the active version
 * before every scheduled run, so the operator can confirm what was tested.
 */

const https = require('node:https');
const http = require('node:http');

const BUILD_INFO_PATH = '/version';

/**
 * Fetch JSON from `${baseUrl}${BUILD_INFO_PATH}` and return the parsed body.
 * Throws on network / parse errors.
 */
async function fetchBuildInfo(baseUrl, timeoutMs = 15000) {
  const fullUrl = `${String(baseUrl).replace(/\/$/, '')}${BUILD_INFO_PATH}`;
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(fullUrl);
    } catch (err) {
      reject(err);
      return;
    }
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname,
        method: 'GET',
        headers: {Accept: 'application/json'},
        rejectUnauthorized: false
      },
      res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString();
          if (res.statusCode < 200 || res.statusCode >= 300) {
            reject(
              new Error(
                `${fullUrl} returned HTTP ${res.statusCode}: ${body.slice(0, 200)}`
              )
            );
            return;
          }
          try {
            resolve(JSON.parse(body));
          } catch (err) {
            reject(
              new Error(
                `${fullUrl} returned non-JSON body: ${body.slice(0, 200)}`
              )
            );
          }
        });
      }
    );
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`${fullUrl} timed out after ${timeoutMs}ms`));
    });
    req.end();
  });
}

/**
 * Convenience: fetch + log a single line.
 *
 * Returns the parsed object on success, or null on failure.
 * Probe failures are non-fatal — the scheduled run is not gated on them.
 */
async function probeAndLog(baseUrl, label) {
  const tag = label || baseUrl;
  try {
    const info = await fetchBuildInfo(baseUrl);
    const version = info.version || info.buildVersion || 'unknown';
    const sha = info.gitCommit || info.commit || '';
    const time = info.buildTime || info.timestamp || '';
    console.log(
      `📡 [build-monitor] ${tag}: ${version}` +
        (sha ? ` (${String(sha).slice(0, 8)})` : '') +
        (time ? ` @ ${time}` : '')
    );
    return info;
  } catch (err) {
    console.log(`📡 [build-monitor] ${tag}: probe failed — ${err.message}`);
    console.log(
      `    (non-fatal; manual check: curl -sk ${baseUrl}${BUILD_INFO_PATH})`
    );
    return null;
  }
}

module.exports = {
  BUILD_INFO_PATH,
  fetchBuildInfo,
  probeAndLog
};
