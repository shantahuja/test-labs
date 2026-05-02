# Test template — turning a ticket into a spec

A repeatable five-phase process for going from a defect / story / feature
ticket to a committed Playwright test.

> Borrowed from the `playwright-labs` `def-story-test-template.md`,
> stripped of company-specific tooling references.

## Phase 1 — Ticket context

Capture the **why** before writing any test code. Skip this and you'll
end up with a flaky behavioral test that asserts the wrong invariant.

Fields to fill in (copy this into a per-ticket scratch file under
`docs-sandbox/<TICKET-ID>.md` — the directory is gitignored):

```markdown
# TICKET-<id>

**Title**:
**Severity / Priority**:
**State**:
**Target release**:
**Assigned to**:

## Customer-visible description

## Engineering description

## Steps to reproduce
1.
2.

## Related work items
- Parent epic:
- Related defects:
- Related stories:
```

Sources to pull from:

- The ticket record itself (description, comments, reproducer)
- Any linked design doc / RFC
- Slack threads where the bug was triaged

If something is unclear, **ask**. A bad Phase 1 produces a useless test.

## Phase 2 — Code review

Read the actual diff before writing the test.

Steps:

1. Find the commit(s) attached to the ticket (PR link, commit SHA).
2. Walk the diff file by file. Note:
   - What functions / classes / modules changed
   - What the before/after behavior is
   - Whether the change is at the API layer, UI layer, or both
3. Document gaps / open questions:

```markdown
## Code changes

| File | Before | After |
|---|---|---|
| ... | ... | ... |

### Open questions
-
```

If the fix isn't deployed yet, note that — your tests will skip until
the deploy lands.

## Phase 3 — Playwright tests

Decide where the test lives based on **what it asserts**:

| What you're testing | Folder | Batch |
|---|---|---|
| Browser-rendered DOM, console errors, navigation | `tests/.../ui/` | `ui` |
| Backend records / configuration via API | `tests/.../config/` | `config` |
| Raw HTTP endpoints (no browser) | `tests/.../endpoints/` | `endpoints` |

Test plan template:

```markdown
## Test plan

| # | Test | What it asserts | Annotates |
|---|---|---|---|
| 1 | Happy path | Feature works as designed | TICKET-1 |
| 2 | Edge case | Bad input is rejected | TICKET-1 |
| 3 | Regression guard | The exact scenario from the ticket | TICKET-1 |
```

Spec skeleton:

```js
import {test, expect} from '../../../test-base.mjs';
import {ensureLoggedIn} from '../../../helpers/session-guard.mjs';

test.describe('TICKET-X: <one-line summary>', () => {
  test.beforeEach(async ({page}, testInfo) => {
    await ensureLoggedIn(page, {
      origin: testInfo.project.use.baseURL,
      targetPath: '/app/home'
    });
  });

  test('happy path renders without errors', async ({page, annotation}) => {
    annotation('TICKET-X');
    // ...
  });
});
```

Add the ticket to `coverage-matrix.json` `covered.<release>.tickets` so
`pnpm check:coverage` enforces the annotation:

```json
"TICKET-X": ["tests/shared/dom/your-feature.spec.js"]
```

## Phase 4 — Manual API steps (if applicable)

Some changes are server-side only (config gates, ACLs, sysprops). Use
this phase to document the manual steps a reviewer would take to confirm
the fix on the instance:

```markdown
## Manual API verification

1. POST /api/.../endpoint with payload {...}
2. Expected: 200 with shape {...}
3. Without the fix: 200 with shape {...} (sensitive data leaked)
```

Mark `N/A` if there's no server-side surface to verify.

## Phase 5 — Manual UI steps (if applicable)

For changes that are hard to express as Playwright assertions (visual
diffs, animation timing, accessibility tree shape), document the manual
clickthrough:

```markdown
## Manual UI verification

1. Navigate to /app/feature
2. Click the foo button
3. Expected: bar dialog appears within 500ms
4. Without the fix: dialog never appears
```

The Playwright tests give the regression guard; the manual steps give
the human-in-the-loop check for the things automation can't see.

## Auth path quick reference

| Scenario | Strategy |
|---|---|
| Test runs as the configured admin user | `ensureLoggedIn(page, {targetPath: '/app/...'})` — default |
| Test needs a non-admin role | Set `IMPERSONATE_USER` in `targets.cjs` and pass `impersonate: true` |
| Test exercises a logged-out flow | Use `browser.newContext()` with empty `storageState` |
| Test hits raw HTTP endpoint | Use `httpsGet` / `httpsPost` from `helpers/api-query.mjs` (no browser) |

## Checklist

- [ ] Phase 1 ticket context filled in
- [ ] Phase 2 code review documented
- [ ] Phase 3 test plan written
- [ ] Phase 3 tests passing locally
- [ ] Phase 3 tests annotated with `TICKET-X` numbers
- [ ] `coverage-matrix.json` updated with the ticket -> spec mapping
- [ ] `pnpm check:coverage` passes
- [ ] Phase 4 manual steps documented (or N/A)
- [ ] Phase 5 manual steps documented (or N/A)
- [ ] PR opened with the spec + coverage-matrix.json change in the same commit
