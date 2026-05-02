/**
 * Generic API query helper.
 *
 * Hits the configured instance directly via HTTPS + Basic Auth. Resolves
 * origin + credentials from `targets.cjs` (or env overrides).
 *
 * If your platform uses a different auth scheme (Bearer tokens, OAuth,
 * cookie-based sessions), replace `Authorization: Basic ...` in
 * `httpsRequest()` below with whatever your API expects.
 */

import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import nodePath from 'node:path';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);

let _instance, _username, _password, _logged;

/**
 * Lazy-init config: resolves instance + credentials from targets helpers.
 * Honors TEST_INSTANCE / E2E_USERNAME / E2E_PASSWORD env overrides.
 */
function getConfig() {
  if (!_instance) {
    const {getDefaultOrigin, getCredentialsForOrigin} = require(
      '../targets.cjs'
    );
    _instance =
      process.env.TEST_INSTANCE ||
      process.env.E2E_INSTANCE_URL ||
      getDefaultOrigin();
    const creds = getCredentialsForOrigin(_instance);
    _username = creds.username;
    _password = creds.password;
  }
  return {instance: _instance, username: _username, password: _password};
}

function buildAuthHeader(username, password) {
  // Default: HTTP Basic. Replace with your scheme if different.
  return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
}

function httpsRequest(method, reqPath, body, extraHeaders = {}) {
  const {instance, username, password} = getConfig();
  const fullUrl = new URL(reqPath, instance);
  const client = fullUrl.protocol === 'https:' ? https : http;
  const payload =
    body == null ? null : typeof body === 'string' ? body : JSON.stringify(body);

  return new Promise((resolve, reject) => {
    const headers = {
      Accept: 'application/json',
      Authorization: buildAuthHeader(username, password),
      ...extraHeaders
    };
    if (payload != null) {
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    const req = client.request(
      {
        hostname: fullUrl.hostname,
        port: fullUrl.port || (fullUrl.protocol === 'https:' ? 443 : 80),
        path: `${fullUrl.pathname}${fullUrl.search}`,
        method,
        headers,
        rejectUnauthorized: false
      },
      res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString()
          })
        );
      }
    );
    req.on('error', reject);
    req.setTimeout(15000, () => {
      req.destroy(new Error(`HTTP ${method} timeout`));
    });
    if (payload != null) req.write(payload);
    req.end();
  });
}

export function httpsGet(reqPath, extraHeaders = {}) {
  return httpsRequest('GET', reqPath, null, extraHeaders);
}

export function httpsPost(reqPath, jsonBody, extraHeaders = {}) {
  return httpsRequest('POST', reqPath, jsonBody, extraHeaders);
}

/**
 * Query a generic REST endpoint and return parsed `result` array.
 *
 * Default path shape: `/api/now/table/<table>?sysparm_query=...` — this is
 * a placeholder that works with REST Table APIs. Replace `reqPath` below
 * with whatever your platform's record-query endpoint looks like.
 */
export async function queryTable(table, query, fields = null) {
  const {instance} = getConfig();
  if (!_logged) {
    console.log(
      `[api-query] instance=${instance} (direct HTTPS + Basic Auth)`
    );
    _logged = true;
  }

  const fieldsParam = fields ? `&sysparm_fields=${fields}` : '';
  const reqPath =
    `/api/now/table/${table}` +
    `?sysparm_query=${encodeURIComponent(query)}` +
    `&sysparm_display_value=false${fieldsParam}`;

  const {status, body} = await httpsGet(reqPath);

  if (status >= 200 && status < 300) {
    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      throw new Error(
        `API ${status} returned non-JSON body (instance=${instance}, ` +
          `table=${table}, query=${query})`
      );
    }
    const results = parsed.result || [];
    if (results.length === 0) {
      console.warn(
        `[api-query] ${status} EMPTY table=${table} query=${query}`
      );
    } else {
      console.log(
        `[api-query] ${status} ${results.length} row(s) table=${table}`
      );
    }
    return results;
  }

  throw new Error(
    `API ${status} (instance=${instance}, table=${table}, query=${query})`
  );
}

/** Read cookies from auth file for browser-context requests. */
export function getAuthCookieHeader() {
  const authPath = nodePath.join(import.meta.dirname, '../.auth/user.json');
  try {
    const auth = JSON.parse(fs.readFileSync(authPath, 'utf8'));
    const cookies = auth.cookies || [];
    if (cookies.length === 0) return null;
    return cookies.map(c => `${c.name}=${c.value}`).join('; ');
  } catch {
    return null;
  }
}

export function getInstanceUrl() {
  return getConfig().instance;
}
