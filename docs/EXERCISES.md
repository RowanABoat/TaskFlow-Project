# Playwright and API testing exercises

Hands-on practice built on this repo. The exercises get harder as you go, and
each one says where to start and how you'll know you're done. Hints are folded
away so you can try without them first.

Before you start:

```bash
npm install
npx playwright install --with-deps chromium
npm test
```

Everything should pass. Put new tests in new files (for example
`e2e/specs/practice.spec.ts` or `e2e/api/practice.spec.ts`) so your work stays
separate from the existing suite. Import `test` and `expect` from
`../fixtures/taskflow.js` in UI specs and from `@playwright/test` in API specs.

Some useful commands:

```bash
npm run test:ui                                   # watch mode: the best way to work
npx playwright test e2e/specs/practice.spec.ts    # just one file
npx playwright test -g "dialog"                   # just tests whose title matches
npx playwright test --project=chromium --headed   # watch the browser
npx playwright test --trace on                    # then: npm run report
```

---

## Level 1 — Read and run

### 1. Follow one test all the way down

Pick `moves a card into the chosen column` in `e2e/specs/board-workflow.spec.ts`
and trace every line: from the spec, into `e2e/fixtures/taskflow.ts` (where do
`board` and `api` come from?), into `e2e/pages/BoardPage.ts`, and finally into
the app code (`app/src/board.js`, `app/src/store.js`, `app/src/api-client.js`)
and the server (`server/api.js`).

**Done when** you can explain which HTTP requests that test causes and which
board on the server they hit. Check your answer by running it with
`--trace on` and opening the **Network** tab in the trace viewer.

<details><summary>Hint</summary>

The `boardId` fixture makes a fresh id; `board.goto()` puts it in the URL as
`?board=...`; `main.js` reads it and `HttpBackend` sends it as the
`x-taskflow-board` header on every request.
</details>

### 2. Break the app on purpose

Make each change below in turn, run `npm test`, read what fails, then undo it.

1. In `app/src/model.js`, change the minimum title length from 4 to 3.
2. In `app/src/board.js`, change the toast text `moved to` to `moved into`.
3. In `server/api.js`, make `DELETE` answer `200` instead of `204`.
4. In `app/src/store.js`, delete the line `this.#tickets.push(ticket);` in `create`.

**Done when** you can say, for each one, whether the UI tests, the API tests,
or both caught it, and why. (Number 1 is interesting: the UI and the API share
one validation function.)

---

## Level 2 — UI tests

### 3. Cover the card description

Cards show a description paragraph (`data-testid="ticket-description"`), but
only when the ticket has one. No test checks this.

Write two tests: one where a seeded ticket has a description and it shows, and
one where the description is empty and the paragraph is not there at all.

<details><summary>Hint</summary>

`board.gotoWith([buildTicket({ key: 'TASK-1', description: '' })])` gives you
exact control. For "not there at all", use `toHaveCount(0)`, not `toBeHidden()`.
</details>

### 4. Dialog keyboard behaviour

Test that opening the dialog puts focus in the **Title** field, and that
pressing <kbd>Escape</kbd> closes it without saving anything.

**Done when** the Escape test also proves nothing was saved, by checking the
board through `api.list()` rather than only the screen.

### 5. A screenshot test

`playwright.config.ts` already sets a `snapshotDir`. Write a visual test with
`await expect(page).toHaveScreenshot()` for a board seeded with three known
tickets.

Run it once with `--update-snapshots` to record the baseline, then change a
colour in `app/styles.css` and watch it fail. Open the report to see the diff.

<details><summary>Hint</summary>

Seed the board so the screenshot doesn't depend on the seed data, and pass
`mask: [board.toast]` in case a toast is showing. Screenshots differ between
operating systems, which is why teams often record them in CI only.
</details>

---

## Level 3 — API tests

Use the `request` fixture. The `TicketApi` class in `e2e/clients/TicketApi.ts`
is there to borrow from, but write at least one exercise with raw
`request.get` / `request.post` calls so you see what it does for you.

### 6. Validate the seeding endpoint

`POST /api/tickets/reset` with `{ "tickets": [...] }` replaces a board. Its
error handling has no tests. Write tests that check the status and the exact
error body for:

- `tickets` that is not an array,
- a ticket whose key is not like `TASK-123`,
- two tickets with the same key,
- a ticket with a title that is too short (look at how the field name is
  reported),

and that a rejected reset leaves the board as it was.

<details><summary>Hint</summary>

Try each one with `curl` first (see the README) to see the response. Send the
header `x-taskflow-board` with a unique id so these tests don't need the shared
default board.
</details>

### 7. Health is per board

`GET /api/health` reports `tickets`, the number of tickets on the board you
asked about. Prove it: create two boards with different numbers of tickets and
check that each health response matches its own board.

### 8. Oversized and odd bodies

The server refuses request bodies over 1 MB with `413`. Test it. Then test what
happens when a `PATCH` body contains fields the API doesn't know about (for
example `{ "colour": "red" }`). Decide what the right behaviour is, then write
the test that pins it down.

<details><summary>Hint</summary>

`Buffer.alloc(1_000_001, 'a')` makes a body that is too big. Pass a `Buffer` as
`data`, otherwise Playwright JSON-encodes it.
</details>

### 9. Make the API tests run in parallel

The API tests in `e2e/api/tickets.spec.ts` all share the server's **default**
board, which is why they reset it before each test and run one at a time. See
what goes wrong:

```bash
npx playwright test --project=api --repeat-each=5 --workers=4
```

Fix it the way the UI suite does: give each test its own board. Then turn on
`fullyParallel: true` for the `api` project in `playwright.config.ts`.

**Done when** the command above passes every time and no test calls `reset`
on the default board any more.

<details><summary>Hint</summary>

Override the `request` fixture with `test.extend` so it always sends
`x-taskflow-board`: create it with
`playwright.request.newContext({ baseURL, extraHTTPHeaders: { ... } })`, and
dispose of it afterwards. `baseURL` is available as a fixture too.
</details>

### 10. Data-driven tests

Generate one test for every status, and one for every priority, checking that
`GET /api/tickets?status=...` (or `?priority=...`) returns only matching
tickets. Use `TICKET_STATUSES` and `TICKET_PRIORITIES` from
`e2e/data/tickets.ts` and a `for` loop around `test(...)`, so each value shows
up as its own test in the report.

---

## Level 4 — UI and API together

Read `e2e/specs/ui-and-api.spec.ts` first: it has a worked example of each
pattern used below.

### 11. Arrange in the API, act in the UI, assert in the API

Write a test that seeds a ticket through `api`, changes its priority and
assignee through the edit dialog, and then checks with `api.get()` that exactly
those fields changed on the server and nothing else did.

Do the same for dragging a card (desktop only: copy the `test.skip` line from
`board-workflow.spec.ts`).

### 12. Check the response the UI received

When you create a ticket in the UI, the server answers `201` with a `Location`
header. Use `page.waitForResponse` to catch that response and check its status,
its `Location` header and that its JSON key matches the card that appears.

<details><summary>Hint</summary>

Start waiting **before** you click save:
`const created = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/tickets'));`
then `await` it afterwards.
</details>

### 13. Slow network and double submits

While a save is in flight, the dialog's button reads **Saving…** and is
disabled. Use `page.route` to hold the `POST` for a moment, then:

1. assert the button text and disabled state while the request is held;
2. click save twice quickly and prove that only **one** `POST` reached the
   server (count the requests, and check `api.list()` too).

<details><summary>Hint</summary>

`await page.route('**/api/tickets', async (route) => { await new Promise((r) => setTimeout(r, 1000)); await route.fallback(); });`
A test that sleeps is usually a smell, but here the delay is inside the fake
network, not in the test.

For the double submit: Playwright waits for a button to be enabled before
clicking it, so a second `click()` on **Saving…** will just time out. Press
<kbd>Enter</kbd> in the Title field twice instead; that submits the form
without going through the button.
</details>

### 14. Offline mode

When `/api/health` doesn't answer, the app switches to an offline board kept in
`localStorage` and shows "Offline demo" in the header. That's how the GitHub
Pages demo works, and nothing tests it.

Use `page.route('**/api/health', ...)` to make the health check fail, then test
that:

- the offline note is visible;
- changes survive a reload (from `localStorage`, not the server: check that
  `api.list()` didn't change);
- corrupt data in `localStorage` (not JSON, or not a list) falls back to the
  seed board.

<details><summary>Hint</summary>

Before this repo had an API, the app always used `localStorage`, and
`e2e/specs/persistence.spec.ts` tested it. Run
`git show 24775b8:e2e/specs/persistence.spec.ts` to see those tests, including
how they used `page.addInitScript` to plant data before the app loaded. You'll
need `allowedConsoleErrors` (see `ui-and-api.spec.ts`) because a failed health
check logs a console error.
</details>

### 15. Two tabs, one board

Open two pages on the **same** board (`const second = await context.newPage()`,
then `second.goto(board.url)`). Delete a ticket in the first page, then try to
move that same ticket in the second page.

**Done when** your test checks what the user sees in the second page (the toast
and the board) and you've decided whether the app's behaviour is good enough.
If it isn't, change the app and keep the test.

---

## Level 5 — Stretch

### 16. A custom matcher

Add `expect.extend` to the fixtures with a matcher such as
`await expect(board).toHaveTicketsIn('backlog', ['TASK-2', 'TASK-4'])` that
retries like a built-in matcher and prints a helpful message when it fails.

<details><summary>Hint</summary>

Inside the matcher, `await expect.poll(() => board.keysIn(status)).toEqual(keys)`
gives you the retrying. Look up "Add custom matchers using expect.extend" in
the Playwright docs.
</details>

### 17. Build a feature test-first

Add sorting to the API: `GET /api/tickets?sort=priority` returns the most urgent
tickets first. Write the API tests first and watch them fail, then implement it
in `server/ticket-repository.js` and `server/api.js` until they pass. Decide
and test what an unknown `sort` value should do.

### 18. Run the whole suite across browsers

Install all three browsers (`npx playwright install --with-deps`) and run
`PW_ALL_BROWSERS=1 npm test`. If anything fails only in Firefox or WebKit, find
out why. Then open `.github/workflows/e2e.yml` and work out what CI does to
make browser installs fast.
