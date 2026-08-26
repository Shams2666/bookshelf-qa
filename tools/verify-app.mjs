/**
 * Verifies the Bookshelf app without binding a socket, by driving its exported
 * request handler with stand-in req/res objects. This machine forbids
 * listen(2), so this is how the app gets exercised locally; the Playwright
 * suite itself runs the same behaviours over real HTTP in CI.
 */
import { Readable } from 'node:stream';
import { handleRequest } from '../app/server.mjs';
import {
  bookSchema,
  bookListSchema,
  loginSuccessSchema,
  errorSchema,
  validationErrorSchema,
} from '../schemas/book.schema.ts';

let pass = 0;
const failures = [];

function check(label, fn) {
  try {
    fn();
    pass++;
  } catch (error) {
    failures.push(`${label}\n    ${error.message}`);
  }
}

function eq(actual, expected, what) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${what}: expected ${e}, got ${a}`);
}

function schemaOk(schema, data, what) {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new Error(
      `${what} violates its schema: ${result.error.issues
        .map((i) => `${i.path.join('.') || '(root)'} ${i.message}`)
        .join('; ')}`,
    );
  }
}

async function call(tenant, method, url, { body, auth } = {}) {
  const headers = { 'x-test-tenant': tenant };
  if (auth) headers.authorization = auth;
  if (body !== undefined) headers['content-type'] = 'application/json';

  const payload =
    body === undefined
      ? []
      : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))];

  const req = Readable.from(payload);
  req.method = method;
  req.url = url;
  req.headers = headers;

  const res = {
    statusCode: null,
    headers: {},
    body: '',
    writeHead(status, extra = {}) {
      this.statusCode = status;
      for (const [k, v] of Object.entries(extra)) this.headers[k.toLowerCase()] = v;
    },
    end(chunk) {
      if (chunk) this.body += chunk.toString();
    },
  };

  await handleRequest(req, res);

  return {
    status: res.statusCode,
    headers: res.headers,
    text: res.body,
    json: () => (res.body ? JSON.parse(res.body) : undefined),
  };
}

const CREDENTIALS = { email: 'qa@example.com', password: 'Password123!' };
const BEARER = 'Bearer demo-token-9f2b7c';
const NEW_BOOK = { title: 'Test Driven Development', author: 'Kent Beck', year: 2002 };

let t = 0;
const tenant = () => `verify-${t++}`;

// ---------------------------------------------------------------- auth ------
{
  const n = tenant();
  const ok = await call(n, 'POST', '/api/auth/login', { body: CREDENTIALS });
  check('login: 200 + contract', () => {
    eq(ok.status, 200, 'status');
    schemaOk(loginSuccessSchema, ok.json(), 'login body');
    eq(ok.json().expiresIn, 3600, 'expiresIn');
  });

  const bad = await call(n, 'POST', '/api/auth/login', {
    body: { ...CREDENTIALS, password: 'wrong-password' },
  });
  check('login: wrong password → 401 generic message', () => {
    eq(bad.status, 401, 'status');
    schemaOk(errorSchema, bad.json(), 'error body');
    eq(bad.json().error, 'Invalid email or password', 'message');
  });

  const unknown = await call(n, 'POST', '/api/auth/login', {
    body: { email: 'nobody@example.com', password: CREDENTIALS.password },
  });
  check('login: unknown email → same message', () =>
    eq(unknown.json().error, 'Invalid email or password', 'message'));

  const empty = await call(n, 'POST', '/api/auth/login', { body: {} });
  check('login: empty body → 401', () => eq(empty.status, 401, 'status'));

  const malformed = await call(n, 'POST', '/api/auth/login', {
    body: '{"email": "qa@example.com", "password":',
  });
  check('login: malformed JSON → 400 not 500', () => {
    eq(malformed.status, 400, 'status');
    eq(malformed.json().error, 'Malformed JSON body', 'message');
  });

  const chained = await call(n, 'POST', '/api/books', {
    body: NEW_BOOK,
    auth: `${ok.json().tokenType} ${ok.json().token}`,
  });
  check('login: issued token authorises a write', () => eq(chained.status, 201, 'status'));
}

// --------------------------------------------------------------- list -------
{
  const n = tenant();
  const all = await call(n, 'GET', '/api/books');
  check('list: 200 + contract + 3 seeded', () => {
    eq(all.status, 200, 'status');
    schemaOk(bookListSchema, all.json(), 'list body');
    eq(all.json().items.length, 3, 'item count');
    eq(all.json().total, 3, 'total');
  });

  const byTitle = await call(n, 'GET', '/api/books?search=DOMAIN');
  check('list: case-insensitive title match', () =>
    eq(byTitle.json().items.map((b) => b.title), ['Domain-Driven Design'], 'titles'));

  const byAuthor = await call(n, 'GET', '/api/books?search=feathers');
  check('list: author match', () => {
    eq(byAuthor.json().items.length, 1, 'count');
    eq(byAuthor.json().items[0].author, 'Michael Feathers', 'author');
  });

  const none = await call(n, 'GET', '/api/books?search=zzzz-no-such-book');
  check('list: no match → 200 empty, not 404', () => {
    eq(none.status, 200, 'status');
    eq(none.json(), { items: [], total: 0 }, 'body');
  });

  const blank = await call(n, 'GET', '/api/books?search=%20%20%20');
  check('list: whitespace-only search ignored', () => eq(blank.json().total, 3, 'total'));
}

// ------------------------------------------------------------ single --------
{
  const n = tenant();
  const one = await call(n, 'GET', '/api/books/2');
  check('get by id: 200 + contract', () => {
    eq(one.status, 200, 'status');
    schemaOk(bookSchema, one.json(), 'book body');
    eq(one.json().title, 'Working Effectively with Legacy Code', 'title');
  });

  const missing = await call(n, 'GET', '/api/books/99999');
  check('get by id: unknown → 404', () => {
    eq(missing.status, 404, 'status');
    eq(missing.json().error, 'Book not found', 'message');
  });

  const bad = await call(n, 'GET', '/api/books/not-a-number');
  check('get by id: non-numeric → 400', () => {
    eq(bad.status, 400, 'status');
    schemaOk(errorSchema, bad.json(), 'error body');
  });

  const put = await call(n, 'PUT', '/api/books/1', { body: NEW_BOOK, auth: BEARER });
  check('unsupported method → 405', () => eq(put.status, 405, 'status'));
}

// ------------------------------------------------------------ create -------
{
  const n = tenant();
  const created = await call(n, 'POST', '/api/books', { body: NEW_BOOK, auth: BEARER });
  check('create: 201 + contract + Location header', () => {
    eq(created.status, 201, 'status');
    schemaOk(bookSchema, created.json(), 'created book');
    eq(created.headers['location'], `/api/books/${created.json().id}`, 'Location header');
  });

  const readBack = await call(n, 'GET', `/api/books/${created.json().id}`);
  check('create: readable afterwards', () => {
    eq(readBack.status, 200, 'status');
    eq(readBack.json(), created.json(), 'round-trip body');
  });

  const anon = await call(n, 'POST', '/api/books', { body: NEW_BOOK });
  check('create: no token → 401', () => {
    eq(anon.status, 401, 'status');
    eq(anon.json().error, 'Authentication required', 'message');
  });

  const badToken = await call(n, 'POST', '/api/books', {
    body: NEW_BOOK,
    auth: 'Bearer not-a-real-token',
  });
  check('create: bad token → 401', () => eq(badToken.status, 401, 'status'));

  const after = await call(n, 'GET', '/api/books');
  check('create: rejected writes changed nothing', () => eq(after.json().total, 4, 'total'));
}

// -------------------------------------------------------- validation -------
{
  const n = tenant();
  const allBad = await call(n, 'POST', '/api/books', {
    body: { title: '', author: '', year: 'nineteen ninety nine' },
    auth: BEARER,
  });
  check('validation: every bad field reported at once', () => {
    eq(allBad.status, 400, 'status');
    schemaOk(validationErrorSchema, allBad.json(), 'validation body');
    eq(allBad.json().errors.map((e) => e.field).sort(), ['author', 'title', 'year'], 'fields');
  });

  const blankTitle = await call(n, 'POST', '/api/books', {
    body: { ...NEW_BOOK, title: '     ' },
    auth: BEARER,
  });
  check('validation: whitespace-only title is missing', () =>
    eq(blankTitle.json().errors, [{ field: 'title', message: 'Title is required' }], 'errors'));

  const trimmed = await call(n, 'POST', '/api/books', {
    body: { ...NEW_BOOK, title: '  Refactoring  ', author: '  Martin Fowler  ' },
    auth: BEARER,
  });
  check('validation: values are trimmed before storing', () => {
    eq(trimmed.json().title, 'Refactoring', 'title');
    eq(trimmed.json().author, 'Martin Fowler', 'author');
  });

  const atLimit = await call(n, 'POST', '/api/books', {
    body: { ...NEW_BOOK, title: 'a'.repeat(120) },
    auth: BEARER,
  });
  check('validation: 120-char title accepted', () => eq(atLimit.status, 201, 'status'));

  const overLimit = await call(n, 'POST', '/api/books', {
    body: { ...NEW_BOOK, title: 'a'.repeat(121) },
    auth: BEARER,
  });
  check('validation: 121-char title rejected', () => {
    eq(overLimit.status, 400, 'status');
    eq(overLimit.json().errors[0].message, 'Title must be 120 characters or fewer', 'message');
  });

  for (const [year, status] of [
    [1400, 201],
    [2100, 201],
    [1399, 400],
    [2101, 400],
  ]) {
    const r = await call(n, 'POST', '/api/books', { body: { ...NEW_BOOK, year }, auth: BEARER });
    check(`validation: year ${year} → ${status}`, () => eq(r.status, status, 'status'));
  }

  const fractional = await call(n, 'POST', '/api/books', {
    body: { ...NEW_BOOK, year: 2002.5 },
    auth: BEARER,
  });
  check('validation: fractional year rejected', () => {
    eq(fractional.status, 400, 'status');
    eq(fractional.json().errors[0].message, 'Year must be a whole number', 'message');
  });

  const nullYear = await call(n, 'POST', '/api/books', {
    body: { ...NEW_BOOK, year: null },
    auth: BEARER,
  });
  check('validation: null year (empty form box) rejected as not-a-number', () => {
    eq(nullYear.status, 400, 'status');
    eq(nullYear.json().errors[0].message, 'Year must be a whole number', 'message');
  });

  const awkward = `O'Reilly & <Sons> "Ltd" 100% — ünïcodé 日本語 \\ ; DROP TABLE books;--`;
  const special = await call(n, 'POST', '/api/books', {
    body: { ...NEW_BOOK, title: awkward },
    auth: BEARER,
  });
  check('validation: awkward characters round-trip intact', () => {
    eq(special.status, 201, 'status');
    eq(special.json().title, awkward, 'title');
  });
}

// ------------------------------------------------------------ delete -------
{
  const n = tenant();
  const gone = await call(n, 'DELETE', '/api/books/1', { auth: BEARER });
  check('delete: 204 with empty body', () => {
    eq(gone.status, 204, 'status');
    eq(gone.text, '', 'body');
  });

  const after = await call(n, 'GET', '/api/books/1');
  check('delete: book is gone', () => eq(after.status, 404, 'status'));

  const again = await call(n, 'DELETE', '/api/books/1', { auth: BEARER });
  check('delete: not repeatable → 404', () => eq(again.status, 404, 'status'));

  const anon = await call(n, 'DELETE', '/api/books/2');
  check('delete: no token → 401', () => eq(anon.status, 401, 'status'));

  const survived = await call(n, 'GET', '/api/books/2');
  check('delete: unauthorised delete left the book', () => eq(survived.status, 200, 'status'));
}

// -------------------------------------------------------- isolation --------
{
  const a = tenant();
  const b = tenant();
  await call(a, 'DELETE', '/api/books/1', { auth: BEARER });
  const other = await call(b, 'GET', '/api/books');
  check('isolation: one tenant\'s delete is invisible to another', () =>
    eq(other.json().total, 3, 'total'));

  const reset = await call(a, 'POST', '/api/test/reset');
  const afterReset = await call(a, 'GET', '/api/books');
  check('isolation: reset hook restores the seed', () => {
    eq(reset.status, 204, 'status');
    eq(afterReset.json().total, 3, 'total');
  });

  const cleared = await call(a, 'POST', '/api/test/clear');
  const afterClear = await call(a, 'GET', '/api/books');
  check('isolation: clear hook empties the store', () => {
    eq(cleared.status, 204, 'status');
    eq(afterClear.json(), { items: [], total: 0 }, 'body');
  });
}

// ----------------------------------------------------------- static --------
{
  const n = tenant();
  const page = await call(n, 'GET', '/');
  check('static: / serves the UI', () => {
    eq(page.status, 200, 'status');
    if (!page.text.includes('data-testid="add-form"')) throw new Error('index.html not served');
    eq(page.headers['content-type'], 'text/html; charset=utf-8', 'content-type');
  });

  const script = await call(n, 'GET', '/app.js');
  check('static: /app.js serves JavaScript', () =>
    eq(script.headers['content-type'], 'text/javascript; charset=utf-8', 'content-type'));

  const escape = await call(n, 'GET', '/../../etc/passwd');
  check('static: path traversal refused', () => {
    if (escape.status === 200) throw new Error('traversal served a file');
  });
}

console.log(`\n${pass} checks passed, ${failures.length} failed`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
