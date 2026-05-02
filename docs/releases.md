# Releases, cadence, and folder structure

How `tests/<release-folder>/<batch>/*.spec.js` maps to CI runs.

## Folder layout

```
tests/
  shared/                evergreen specs — run on every release
    ui/                  ── batch 1
    config/              ── batch 2
    endpoints/           ── batch 3
  next/                  one release-specific folder per release
    ui/
    config/
    endpoints/
  zurich-patch9/         backport patch streams (optional pattern)
    ui/
    ...
```

Two axes:

- **Release axis** (top-level): `shared` is always-run; everything else is opt-in via `--<release>` or cadence config.
- **Batch axis** (sub-folder): `ui` / `config` / `endpoints` defined in `runner/groups.cjs`. Each batch runs in its own Playwright project, sequentially.

## Three trigger modes

### 1. PR / push runs — `pnpm test:batch`

Folder selection comes from `coverage-matrix.json` `ci.folders`:

```json
"ci": {
  "folders": ["shared", "next"]
}
```

This is the default for PR builds. Keep it light — only folders whose tests are reasonable to gate every commit on.

### 2. Scheduled runs — `pnpm test:scheduled`

Folder selection is computed by `runner/schedule.cjs` from the date and three blocks in `coverage-matrix.json`:

```json
"nightlyFolders":  { "folders": ["shared"] },
"weeklyFolders":   { "folders": ["next"] },
"biweeklyFolders": { "folders": ["zurich-patch9", "zurich-patch10"] }
```

Resolution rules:

- `nightly`  → every night
- `weekly`   → additionally on Mondays
- `biweekly` → additionally on Mondays in **odd ISO weeks**

The Jenkins cron triggers `pnpm test:scheduled` every night. The resolver figures out which folders to run based on `new Date()`. Wire your CI's cron to the same shape.

Override the parity by editing `BIWEEKLY_PARITY` in `schedule.cjs` (1 = odd, 0 = even).

### 3. Per-release runs — `pnpm test --<release>`

Each entry in `runner/releases.cjs` defines a release name + folder list + (optional) instance binding:

```js
const RELEASES = {
  next: {
    description: 'Next release validation',
    folders: ['shared', 'next']
  },
  'zurich-patch9': {
    description: 'Zurich Patch 9 backport validation',
    instance: 'zp9-staging',     // bind to a specific instance label
    folders: ['zurich-patch9']
  }
};
```

Invoke with the matching CLI flag:

```bash
pnpm test --next
pnpm test --zurich-patch9
```

When `instance` is set, the launcher resolves it from `INSTANCES` in `targets.cjs` and pins `TEST_INSTANCE` for the run, bypassing the normal cascade.

## Why duplicate specs across folders?

Some teams put **byte-identical copies** of a spec into multiple folders (e.g. `tests/zurich-patch9/<batch>/foo.spec.js` AND `tests/janus/<batch>/foo.spec.js`).

Rationale: family parity by construction. The same assertion has to hold on every supported patch stream AND on the active dev family; drift on one without the other = a real regression.

Each scheduled run executes the spec once per included folder against that family's instance, so duplication on disk is zero extra runs against any single instance.

To stop running on a family: remove the folder from the relevant cadence block (`biweeklyFolders.folders` etc.). Don't delete the spec file — keeping it lets you reactivate the family later by adding the folder back.

## Coverage tracking — `coverage-matrix.json`

The `covered` block in `coverage-matrix.json` is the source of truth for "which work items have automation coverage":

```json
"covered": {
  "next": {
    "tickets": {
      "TICKET-1": ["tests/shared/dom/home.spec.js"],
      "TICKET-2": ["tests/shared/http/health.spec.js"]
    }
  }
}
```

`pnpm check:coverage` cross-checks every entry against actual `annotation('TICKET-X')` calls in the listed spec source. CI runs this before tests start and fails fast on drift.

This is what apptest77 consumes (in spirit) — a flat ticket → spec map. If you wire apptest77 in, point its config at the spec files this index references.
