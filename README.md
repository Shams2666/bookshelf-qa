# Bookshelf QA

[![tests](https://github.com/shams2666/bookshelf-qa/actions/workflows/tests.yml/badge.svg)](https://github.com/shams2666/bookshelf-qa/actions/workflows/tests.yml)

A test suite, and a small application for it to test.

**58 tests** — 33 API contract tests and 25 UI tests — running as **133 executions** across five
projects (API, Chromium, Firefox, WebKit, and a mobile viewport) on every push. Playwright +
TypeScript, schema-validated API contracts, page objects, keyboard and screen-reader checks, and a
GitHub Actions pipeline that publishes its own HTML report.

The application under test (`app/`) is deliberately tiny and deliberately imperfect-shaped: token
auth, field-level validation, search, 404s, an empty state. It exists so the suite has something
real to assert against, with no external service to go down and no API key to expire.

---

## Running it

```bash
npm install
npx playwright install --with-deps   # first run only

npm test                # everything: API + four browser projects
npm run test:api        # contract tests only — a few seconds, no browser
npm run test:ui         # Chromium only
npm run test:headed     # watch it drive the browser
npm run report          # open the HTML report

npm run typecheck       # tsc --noEmit
npm run verify:app      # app checks with no browser and no port (see below)
npm run app             # just run the app at http://localhost:4173
```

`npm test` starts the application itself — the `webServer` block in `playwright.config.ts` owns its
lifecycle, so there is no separate "start the server first" step, locally or in CI.

---

## What is covered

**API contract** (`tests/api/`)

- Auth: token issue, wrong password, unknown email, empty body, malformed JSON, and a token proven
  to authorise a later write.
- Reads: collection shape, case-insensitive search on title *and* author, no-match returning an
  empty collection rather than a 404, whitespace-only search.
- Writes: 201 with a `Location` header, read-back confirmation, missing and malformed tokens,
  every-field-at-once validation, whitespace trimming.
- Boundaries: title at 120 characters and at 121; year at 1400, 2100, 1399, 2101; a fractional year.
- Characters that break naive escaping — quotes, angle brackets, an em dash, accents, CJK, a
  backslash, a SQL fragment — asserted to round-trip byte-for-byte.
- Deletes: 204 with an empty body, non-repeatability, and an unauthorised delete leaving the record
  in place.

**UI** (`tests/ui/`)

- The list, the count's singular/plural, search narrowing and clearing, the empty state.
- Adding a book: success path, per-field error messages, an error clearing once fixed, the form
  emptying so a double submit is not invited, and the new book being findable by search.
- Deleting: the row going, the count updating, and deleting everything landing on the empty state.
- Accessibility: every control reachable by its visible label, one `h1`, a complete
  keyboard-only add flow, tab order matching visual order, delete buttons that name their book,
  and live regions on the messages that change without a page load.
- States the real API will not produce on demand, reached by stubbing the request: a single result,
  fifty results, a 120-character unbroken title kept inside the viewport, markup-like text rendered
  as text, and a slow response resolved with no fixed wait.

---

## Design decisions

These are the parts worth reading.

**Tests run fully parallel against one server, with no reset between them.** Every request carries
an `x-test-tenant` header selecting its own in-memory store (`app/server.mjs`), and a fixture
derives that header from the test's own id. Browser traffic is tagged the same way, via
`page.route`. Nothing is shared, so nothing needs cleaning up, order never matters, and a retry
starts from a clean store instead of inheriting whatever the failed attempt left behind.

**The API contract is written down once.** `schemas/book.schema.ts` holds Zod schemas with
`.strict()`, and `expectSchema` asserts responses against them. A hand-written
`expect(body.title).toBe(...)` passes happily while the API grows three fields nobody agreed to;
this fails. Schema failures print the violations *and* the received body, because "expected true,
received false" helps nobody at 2am.

**No fixed waits anywhere.** The search box is debounced by 200ms and one stubbed response is
deliberately 1.5 seconds slow, both handled by web-first assertions that retry rather than by
`waitForTimeout`.

**Selectors live in one file.** `pages/BookshelfPage.ts` exposes intent — `addBook`,
`deleteBook`, `addBookByKeyboard` — so markup changes are a one-file fix. Accessibility assertions
deliberately go through roles and labels instead, since that is the thing being tested.

**Accessibility is behavioural, not a generic scan.** An axe pass reports contrast ratios; these
tests assert the form can be completed without a mouse, that tab order matches visual order, and
that a screen-reader user is told when the list changes. Those are the failures that matter and the
ones a scanner cannot see.

**The pipeline fails cheaply first.** A preflight job runs the typecheck and the socket-free app
checks in seconds, before any browser is downloaded. Browsers are cached per project and installed
one at a time. Traces, screenshots, and video are captured on failure only, and uploaded as
artefacts. `fail-fast` is off so one broken browser does not hide the other four.

**`npm run verify:app`** drives the app's exported request handler with stand-in `req`/`res`
objects — 43 checks over every endpoint, using the same Zod schemas as the Playwright suite. It
needs no browser and binds no port, which makes it the fastest possible signal that the application
itself is sound, and it runs in CI as the preflight gate. It is a supplement to the Playwright
suite, not a substitute for it: the suite is what exercises real HTTP and real browsers.

---

## Layout

```
app/
  server.mjs              the application: ~230 lines, no dependencies
  public/                 the UI under test
tests/
  api/                    contract tests — no browser
  ui/                     browser tests
  support/fixtures.ts     tenant isolation, authenticated contexts, expectSchema
pages/
  BookshelfPage.ts        page object
schemas/
  book.schema.ts          the API contract, as Zod schemas
tools/
  verify-app.mjs          socket-free app checks
.github/workflows/
  tests.yml               preflight, 5-project matrix, report publishing
playwright.config.ts
```

Requires Node 22.18 or newer (`tools/verify-app.mjs` imports a TypeScript module directly).
