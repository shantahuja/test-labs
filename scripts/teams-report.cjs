'use strict';

/**
 * Teams adaptive-card reporter for test-labs.
 *
 * Reads target/batch-results/summary.json (produced by runner/build-summary.cjs)
 * and POSTs an adaptive card to a Microsoft Teams incoming webhook.
 *
 * Webhook URL resolution (in order):
 *   1. TEAMS_WEBHOOK_URL env var  (export TEAMS_WEBHOOK_URL=https://... locally)
 *   2. Otherwise: skip silently (PR builds, missing creds, etc.)
 *
 * Summary path resolution:
 *   1. SUMMARY_FILE env var (used for dry-run testing with a fixture file)
 *   2. target/batch-results/summary.json (default after a real run)
 *
 * Dry-run (no real test needed):
 *   SUMMARY_FILE=scripts/teams-report.fixture.json \
 *   TEAMS_WEBHOOK_URL=https://... \
 *   node scripts/teams-report.cjs
 */

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_SUMMARY = path.resolve(
  __dirname,
  '../target/batch-results/summary.json'
);

const TRUNCATE_ERROR_LEN = 400;

function formatDuration(ms) {
  const totalSeconds = Math.floor((ms || 0) / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return `${h}h ${m}m ${s}s`;
}

function truncate(text, max = TRUNCATE_ERROR_LEN) {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)} ...[truncated]` : text;
}

function jenkinsBuildNumber(buildUrl) {
  if (!buildUrl) return null;
  const m = buildUrl.match(/\/(\d+)\/?$/);
  return m ? m[1] : null;
}

function shortTimestamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const month = d.toLocaleString('en-US', {month: 'short', timeZone: 'UTC'});
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${month} ${day} ${hh}:${mm} UTC`;
}

function buildAdaptiveCard(summary) {
  const passed = summary.stats.failed === 0;
  const status = passed ? '✅ PASSED' : '❌ FAILED';
  const buildNum = jenkinsBuildNumber(summary.buildUrl);
  const buildLabel = buildNum ? `#${buildNum}` : 'build';
  const buildLink = summary.buildUrl
    ? `[${buildLabel}](${summary.buildUrl})`
    : buildLabel;
  const duration = formatDuration(summary.duration);
  const when = shortTimestamp(summary.timestamp);

  const headerLine = `**Test Labs** ${status} • ${buildLink} • \`${summary.branch}\``;
  const subLine = `${when} • ${duration} • ${summary.commitAuthor}: _${truncate(summary.commitMessage, 120)}_`;

  const statColumns = [
    {label: 'Passed', value: summary.stats.passed, icon: '✅'},
    {label: 'Failed', value: summary.stats.failed, icon: '❌'},
    {label: 'Skipped', value: summary.stats.skipped, icon: '⏭️'},
    {label: 'Flaky', value: summary.stats.flaky, icon: '🔄'},
    {label: 'Rate', value: `${summary.stats.successRate}%`, icon: ''}
  ];
  const statStrip = {
    type: 'ColumnSet',
    spacing: 'Small',
    columns: statColumns.map(c => ({
      type: 'Column',
      width: 'stretch',
      items: [
        {type: 'TextBlock', text: `${c.icon} **${c.value}**`.trim(), wrap: false, spacing: 'None'},
        {type: 'TextBlock', text: c.label, size: 'Small', isSubtle: true, wrap: false, spacing: 'None'}
      ]
    }))
  };

  // Suites grouped by folder label into mini-trees:
  //
  //   baseline
  //     ↳ ✅ home 2/2
  //     ↳ ❌ health 0/1
  //         ↳ ❌ GET /version returns 200
  //            error detail (health.spec.js:12)
  //
  //   next
  //     ↳ ✅ sample-config 1/1
  const suiteRows = [];
  const folderGroups = new Map();
  (summary.suites || []).forEach(s => {
    const key = s.folder || '';
    if (!folderGroups.has(key)) folderGroups.set(key, []);
    folderGroups.get(key).push(s);
  });

  let firstGroup = true;
  for (const [folder, suites] of folderGroups) {
    if (folder) {
      suiteRows.push({
        type: 'TextBlock',
        text: `**${folder}**`,
        wrap: false,
        spacing: firstGroup ? 'Small' : 'Medium'
      });
      firstGroup = false;
    }

    suites.forEach(s => {
      const icon = s.failed > 0 ? '❌' : (s.skipped > 0 || s.retried > 0 ? '⚠️' : '✅');
      const tail = [];
      if (s.skipped > 0) tail.push(`${s.skipped} skip`);
      if (s.retried > 0) tail.push(`${s.retried} retry`);
      const tailStr = tail.length ? ` (${tail.join(', ')})` : '';
      const displayName = s.specName || s.name;
      const prefix = folder ? '  ↳ ' : '';

      suiteRows.push({
        type: 'TextBlock',
        text: `${prefix}${icon} **${displayName}** ${s.passed}/${s.total}${tailStr}`,
        wrap: true,
        spacing: 'None'
      });

      const failPrefix = folder ? '      ↳ ' : '   ↳ ';
      const errPrefix  = folder ? '         ' : '      ';
      (s.failures || []).forEach(f => {
        suiteRows.push({
          type: 'TextBlock',
          text: `${failPrefix}❌ ${f.title}`,
          size: 'Small', wrap: true, spacing: 'None'
        });
        suiteRows.push({
          type: 'TextBlock',
          text: `${errPrefix}${truncate(f.error, 300)} _(${path.basename(f.file)}:${f.line})_`,
          size: 'Small', isSubtle: true, wrap: true, spacing: 'None'
        });
      });
      (s.retries || []).forEach(r => {
        suiteRows.push({
          type: 'TextBlock',
          text: `${failPrefix}🔄 ${r.title} — ${r.attempts}× (${r.finalStatus})`,
          size: 'Small', isSubtle: true, wrap: true, spacing: 'None'
        });
      });
    });
  }

  const slowRows = (summary.slowTests || []).slice(0, 5).map(t => ({
    type: 'TextBlock',
    text: `🐢 ${formatDuration(t.duration)} — ${t.title} _(${t.project || ''})_`,
    size: 'Small', isSubtle: true, wrap: true, spacing: 'None'
  }));

  const skipRows = [];
  (summary.suites || []).forEach(s => {
    (s.skips || []).forEach(k => {
      skipRows.push({
        type: 'TextBlock',
        text: `⏭️ \`${s.specName || s.name}\` ${k.title}`,
        size: 'Small', wrap: true, spacing: 'Small'
      });
      skipRows.push({
        type: 'TextBlock',
        text: truncate(k.reason || 'no reason given', 280),
        size: 'Small', isSubtle: true, wrap: true, spacing: 'None'
      });
    });
  });

  const body = [
    {type: 'TextBlock', text: headerLine, wrap: true, spacing: 'None'},
    {type: 'TextBlock', text: subLine, size: 'Small', isSubtle: true, wrap: true, spacing: 'None'},
    statStrip,
    ...suiteRows
  ];

  if (skipRows.length > 0) {
    body.push({type: 'TextBlock', text: `**Skipped tests (${summary.stats.skipped})**`, size: 'Small', wrap: false, spacing: 'Medium'});
    body.push(...skipRows);
  }

  if (slowRows.length > 0) {
    body.push({type: 'TextBlock', text: '**Slow tests (>5s)**', size: 'Small', wrap: false, spacing: 'Medium'});
    body.push(...slowRows);
  }

  return {
    type: 'message',
    attachments: [{
      contentType: 'application/vnd.microsoft.card.adaptive',
      content: {
        type: 'AdaptiveCard',
        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
        version: '1.4',
        body,
        actions: summary.buildUrl ? [{
          type: 'Action.OpenUrl',
          title: `Open ${buildLabel} in Jenkins`,
          url: summary.buildUrl
        }] : []
      }
    }]
  };
}

function applyEnvOverrides(summary) {
  const isUnset = v => !v || v === 'Unknown' || v === 'unknown';
  if (isUnset(summary.buildUrl) && process.env.BUILD_URL) {
    summary.buildUrl = decodeURIComponent(process.env.BUILD_URL);
  }
  if (isUnset(summary.branch) && process.env.BRANCH_NAME) {
    summary.branch = process.env.BRANCH_NAME;
  }
  if (isUnset(summary.commitAuthor) && process.env.COMMIT_AUTHOR) {
    summary.commitAuthor = process.env.COMMIT_AUTHOR;
  }
  if (isUnset(summary.commitMessage) && process.env.COMMIT_MESSAGE) {
    summary.commitMessage = process.env.COMMIT_MESSAGE.slice(0, 500);
  }
  return summary;
}

async function main() {
  const summaryPath = process.env.SUMMARY_FILE || DEFAULT_SUMMARY;
  if (!fs.existsSync(summaryPath)) {
    console.warn(`[teams-report] No summary.json at ${summaryPath} — skipping.`);
    return;
  }

  const summary = applyEnvOverrides(JSON.parse(fs.readFileSync(summaryPath, 'utf8')));
  console.log(
    `[teams-report] ${summary.stats.passed}/${summary.stats.total} passed, ` +
    `${summary.stats.failed} failed, ${summary.stats.skipped} skipped`
  );

  const webhook = process.env.TEAMS_WEBHOOK_URL?.trim();
  if (!webhook) {
    console.log('[teams-report] No TEAMS_WEBHOOK_URL set — skipping (export it locally or inject in CI).');
    return;
  }

  const card = buildAdaptiveCard(summary);
  try {
    const res = await fetch(webhook, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(card),
      signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${body.slice(0, 300)}`);
    }
    console.log('[teams-report] Adaptive card posted to Teams');
  } catch (err) {
    console.error('[teams-report] Failed to POST to webhook:', err.message);
    // Non-fatal — never let the report stage fail the build.
  }
}

main().catch(err => {
  console.error('[teams-report] Unexpected error:', err);
  process.exit(0);
});
