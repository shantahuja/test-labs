# test-labs

Agnostic Playwright E2E test scaffold. Batched per-domain test runs, multi-instance failover, cadence-based scheduling, and release-scoped folder selection.

This repo is a **template** — it doesn't ship product tests. Fork it, point `INSTANCES` in `targets.cjs` at your environments, and start writing specs under `tests/<release-folder>/<batch>/`.

```bash
pnpm install
npx playwright install chromium
pnpm test:batch
```

## What's here

| Path | Purpose |
|---|---|
| `tests/shared/dom/` | Browser-driven page rendering tests |
| `tests/shared/records/` | Backend config / record gates (table API, sysprops, ACLs) |
| `tests/shared/http/` | Raw HTTP endpoint tests (no browser DOM) |
| `tests/<release>/` | Release-scoped folders — see [`docs/releases.md`](docs/releases.md) |
| `runner/` | Sequential group orchestrator (`pnpm test:batch`) |
| `helpers/` | Shared session, auth, query helpers |
| `pages/` | Page object models (login, app-shell) |
| `targets.cjs` | Instance + credential config (the only file you usually edit) |
| `playwright.config.cjs` | Project definitions (one per group) |
| `Jenkinsfile` | Sample CI pipeline (runs `pnpm test:batch`) |

## Common commands

```bash
pnpm test:batch                    # Run all groups sequentially (recommended)
pnpm test:dom                      # Run just one group
pnpm test:records
pnpm test:http

pnpm test:unit                     # Vitest unit tests (fast, no instance)
pnpm doctor                        # Preflight: ping each instance, check creds
pnpm test:scheduled                # Run schedule-selected folders (nightly cron)

pnpm inspect                       # Headed browser for ad-hoc inspection
pnpm check:versions                # Print active instance build/version info
```

## Architecture overview

```
                                          runner/launcher.cjs
                                                 |
                              +------------------+------------------+
                              |                                     |
                          authOnce()                          for each group:
                        (bootstrap)                            spawn `playwright test`
                              |                                     |
                              v                                     v
                         .auth/user.json                       results_<group>.json
                                                                    |
                                                                    v
                                                              mergeResults() ->
                                                              final_results.json +
                                                              summary.json
```

Each group runs in its own Playwright subprocess, so a crash in one group never poisons the next. The active instance URL + auth state are passed via env vars (`E2E_INSTANCE_URL`, `.auth/user.json`).

## Adapting to your app

1. **Edit `targets.cjs`** — set `INSTANCES`, the `IMPERSONATE_USER` (if your auth flow needs it), and the `SESSION_COOKIE_NAME` for your platform.
2. **Edit `pages/login.page.cjs`** — adjust selectors to match your login form. Defaults assume a generic `#username` / `#password` / `#submit` setup.
3. **Edit `pages/shell.page.cjs`** if your app embeds the unit-under-test in a wrapper shell that needs navigation/impersonation.
4. **Edit `helpers/session-guard.mjs`** — change the post-login navigation target from `/app/home` to wherever your tests start.
5. **Edit `runner/groups.cjs`** if you want different group names than `dom` / `records` / `http`.
6. **Add specs** under `tests/shared/<group>/`. Use `import {test, expect} from '../../../test-base.mjs'` for SDLC-friendly annotations.

See [`docs/getting-started.md`](docs/getting-started.md) for the full walkthrough.

## How this fits with `playwright-batch-runner` and `apptest77`

```
playwright-batch-runner          test-labs                 apptest77
─────────────────────           ─────────                 ──────────
Multi-domain runner             Single-app E2E scaffold   Test governance linter
Spawns local services on        Hits a remote/staged      Consumes coverage data
  isolated ports                  instance directly         from any runner
Isolation by service            Isolation by spec group   Health-score + rules
```

`test-labs` is the lighter, single-instance cousin of `playwright-batch-runner`. Use `test-labs` when you have one app deployed somewhere reachable; use `playwright-batch-runner` when you're integration-testing a monorepo with services to spin up.

## License

MIT
