# Getting started with test-labs

A 10-minute walkthrough from clone to first passing test.

## Prerequisites

- Node.js 20+
- pnpm 10.33.0+ (`corepack enable && corepack prepare pnpm@10.33.0 --activate`)
- A reachable web app to test against (or use `localhost:8080` with the default config)

## 1. Install

```bash
git clone <your-fork>
cd test-labs
pnpm install
npx playwright install chromium
```

## 2. Configure your instance

Open `targets.cjs` and edit the `INSTANCES` array. The default config has three placeholder entries; replace with your real environments. At minimum:

```js
const INSTANCES = [
  {
    label: 'staging',
    url: 'https://staging.example.com',
    type: 'primary',
    credentials: {username: 'your-user', password: 'your-pass'}
  }
];
```

Type taxonomy is convention only. The default cascade order in `bootstrap/main.cjs` is:

```
primary -> secondary -> tertiary
```

Pick names that match how YOUR ops team labels environments. Adapt the `candidates` array in `bootstrap/main.cjs` if you need a different order.

## 3. Adjust the login flow

The default login page object (`pages/login.page.cjs`) assumes a generic form with these selectors:

```
#username
#password
#submit
```

If your form uses different selectors / paths / cookie names, update:

- `pages/login.page.cjs` — selectors, `loginPath`, `isLoginUrl()`
- `pages/shell.page.cjs` — only if your app has an embedding shell with impersonation
- `targets.cjs` — `SESSION_COOKIE_NAME`, `IMPERSONATE_USER`
- `bootstrap/instance-bootstrap.cjs` — `DEFAULT_POST_LOGIN_PATH`

## 4. Run the preflight check

```bash
pnpm doctor
```

This pings each configured instance, probes its build version, and confirms credentials are present. Fix any failures before moving on.

## 5. Run the smoke tests

```bash
pnpm test:batch
```

This runs all three default batches (`ui`, `config`, `endpoints`) sequentially, each in its own Playwright subprocess.

## 6. Open the HTML report

```bash
pnpm test:batch --report
```

## 7. Investigate a failing test

```bash
pnpm inspect --target home --message "see why home page is empty"
```

Opens a visible Chromium with a fresh login, navigates to your target, and waits for you to inspect.

## 8. Add your own tests

Create `tests/shared/<batch>/your-feature.spec.js`:

```js
import {test, expect} from '../../../test-base.mjs';
import {ensureLoggedIn} from '../../../helpers/session-guard.mjs';

test.describe('your feature', () => {
  test.beforeEach(async ({page}, testInfo) => {
    await ensureLoggedIn(page, {
      origin: testInfo.project.use.baseURL,
      targetPath: '/app/home'
    });
  });

  test('your assertion', async ({page, annotation}) => {
    annotation('TICKET-42');
    // ...
    expect(true).toBe(true);
  });
});
```

Run just that spec:

```bash
pnpm test:batch --spec your-feature
```

## 9. Wire up CI

The `Jenkinsfile` is a generic template. Adapt:

1. The `agent any` line — point at your build agent / pod label
2. The Docker registry references in `Dockerfile`
3. Replace `env.SN_USERNAME` / `env.SN_PASSWORD` with `withCredentials([...])` blocks bound to your secret store
4. Un-comment the `Notify` stage if you want Teams/Slack cards

For non-Jenkins CI (GitHub Actions, GitLab, CircleCI), the only commands you need to wire are:

```bash
pnpm install --frozen-lockfile
pnpm test:unit                              # vitest, fast
pnpm check:coverage                         # gate on coverage-matrix.json drift
pnpm test:batch                             # the actual E2E run
```

## 10. Releases & cadence

- **PR/push runs**: Use `ci.folders` in `coverage-matrix.json` to scope the test folders.
- **Nightly cron runs**: Use `pnpm test:scheduled`. Folder selection is computed by `runner/schedule.cjs` from `nightlyFolders` / `weeklyFolders` / `biweeklyFolders` in `coverage-matrix.json`.
- **Per-release runs**: Use `--<release-name>` flag, defined in `runner/releases.cjs`.

See [`docs/releases.md`](releases.md) for the cadence rationale.

## Common issues

| Symptom | Cause | Fix |
|---|---|---|
| `No reachable test instance` | VPN / DNS / wrong URL | `pnpm check:versions --all` to see which instances are pingable |
| `401 Unauthorized` during global-setup | Stale credentials | Refresh in `targets.cjs` (or rotate secret in your store) |
| `MFA / 2FA challenge` during login | Account requires a TOTP / WebAuthn factor | Use a service account that bypasses MFA, or extend `pages/login.page.cjs` to handle MFA |
| Tests pass locally but fail on CI | Missing `--with-deps` Chromium libs | The `Dockerfile` already runs `playwright install --with-deps chromium`; confirm CI uses the prebuilt image |
| `SIGSEGV` / browser crashes between batches | Memory pressure on `/dev/shm` | Already mitigated: `BROWSER_ARGS` in `bootstrap/shared.cjs` includes `--disable-dev-shm-usage` |
