/**
 * Bookshelf — a deliberately small application that exists to be tested.
 *
 * It has just enough real behaviour to make the test suite meaningful:
 * token auth, validation, 404s, search, and an empty state. No frameworks,
 * no database, no network calls — so the suite is fast and deterministic
 * both locally and in CI.
 *
 * Test isolation: every request carries an optional `x-test-tenant` header
 * that selects its own in-memory store. That is what lets the whole suite run
 * fully parallel across five browser projects against one server process —
 * no shared mutable state, so no reset-between-tests and no flakiness.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join, normalize, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, 'public');
const PORT = Number(process.env.PORT ?? 4173);

const CREDENTIALS = { email: 'qa@example.com', password: 'Password123!' };
const TOKEN = 'demo-token-9f2b7c';
const FIRST_FREE_ID = 4;

const SEED_BOOKS = [
  { id: 1, title: 'The Pragmatic Programmer', author: 'Hunt & Thomas', year: 1999 },
  { id: 2, title: 'Working Effectively with Legacy Code', author: 'Michael Feathers', year: 2004 },
  { id: 3, title: 'Domain-Driven Design', author: 'Eric Evans', year: 2003 },
];

/** tenant name -> { books, nextId }. Lazily seeded on first use. */
const stores = new Map();

function freshStore() {
  return { books: structuredClone(SEED_BOOKS), nextId: FIRST_FREE_ID };
}

function storeFor(req) {
  const tenant = req.headers['x-test-tenant'] ?? 'default';
  if (!stores.has(tenant)) stores.set(tenant, freshStore());
  return stores.get(tenant);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

function send(res, status, body, headers = {}) {
  if (body === undefined) {
    res.writeHead(status, headers);
    res.end();
    return;
  }
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    ...headers,
  });
  res.end(payload);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null; // signals malformed JSON to the caller
  }
}

function isAuthorised(req) {
  return req.headers.authorization === `Bearer ${TOKEN}`;
}

/**
 * Field-level validation. Returns every problem at once rather than only the
 * first — which is what a usable form needs, and what the negative tests
 * assert on.
 */
function validateBook(input) {
  const errors = [];
  const { title, author, year } = input ?? {};

  if (typeof title !== 'string' || title.trim() === '') {
    errors.push({ field: 'title', message: 'Title is required' });
  } else if (title.length > 120) {
    errors.push({ field: 'title', message: 'Title must be 120 characters or fewer' });
  }

  if (typeof author !== 'string' || author.trim() === '') {
    errors.push({ field: 'author', message: 'Author is required' });
  }

  if (!Number.isInteger(year)) {
    errors.push({ field: 'year', message: 'Year must be a whole number' });
  } else if (year < 1400 || year > 2100) {
    errors.push({ field: 'year', message: 'Year must be between 1400 and 2100' });
  }

  return errors;
}

async function serveStatic(res, urlPath) {
  const relative = urlPath === '/' ? 'index.html' : urlPath.slice(1);
  const filePath = join(PUBLIC_DIR, normalize(relative));

  // Refuse anything that escapes the public directory.
  if (!filePath.startsWith(PUBLIC_DIR)) {
    send(res, 403, { error: 'Forbidden' });
    return;
  }

  try {
    const file = await readFile(filePath);
    res.writeHead(200, {
      'content-type': MIME[extname(filePath)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(file);
  } catch {
    send(res, 404, { error: 'Not found' });
  }
}

/**
 * The whole application, as one request handler. Exported separately from the
 * server so it can be exercised directly without binding a port.
 */
export async function handleRequest(req, res) {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  const path = url.pathname;
  const method = req.method ?? 'GET';

  // --- Test hooks: put this tenant's app into a known state --------------
  if (path === '/api/test/reset' && method === 'POST') {
    stores.set(req.headers['x-test-tenant'] ?? 'default', freshStore());
    return send(res, 204, undefined);
  }
  if (path === '/api/test/clear' && method === 'POST') {
    storeFor(req).books = [];
    return send(res, 204, undefined);
  }

  // --- Auth --------------------------------------------------------------
  if (path === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody(req);
    if (body === null) return send(res, 400, { error: 'Malformed JSON body' });
    if (body.email === CREDENTIALS.email && body.password === CREDENTIALS.password) {
      return send(res, 200, { token: TOKEN, tokenType: 'Bearer', expiresIn: 3600 });
    }
    return send(res, 401, { error: 'Invalid email or password' });
  }

  // --- Books collection --------------------------------------------------
  if (path === '/api/books' && method === 'GET') {
    const { books } = storeFor(req);
    const search = (url.searchParams.get('search') ?? '').trim().toLowerCase();
    const items = search
      ? books.filter(
          (b) =>
            b.title.toLowerCase().includes(search) || b.author.toLowerCase().includes(search),
        )
      : books;
    return send(res, 200, { items, total: items.length });
  }

  if (path === '/api/books' && method === 'POST') {
    if (!isAuthorised(req)) return send(res, 401, { error: 'Authentication required' });

    const body = await readJsonBody(req);
    if (body === null) return send(res, 400, { error: 'Malformed JSON body' });

    const errors = validateBook(body);
    if (errors.length > 0) return send(res, 400, { error: 'Validation failed', errors });

    const store = storeFor(req);
    const book = {
      id: store.nextId++,
      title: body.title.trim(),
      author: body.author.trim(),
      year: body.year,
    };
    store.books.push(book);
    return send(res, 201, book, { location: `/api/books/${book.id}` });
  }

  // --- Single book -------------------------------------------------------
  const single = path.match(/^\/api\/books\/(.+)$/);
  if (single) {
    const id = Number(single[1]);

    if (!Number.isInteger(id)) {
      return send(res, 400, { error: 'Book id must be an integer' });
    }

    const store = storeFor(req);

    if (method === 'GET') {
      const book = store.books.find((b) => b.id === id);
      return book ? send(res, 200, book) : send(res, 404, { error: 'Book not found' });
    }

    if (method === 'DELETE') {
      if (!isAuthorised(req)) return send(res, 401, { error: 'Authentication required' });
      const index = store.books.findIndex((b) => b.id === id);
      if (index === -1) return send(res, 404, { error: 'Book not found' });
      store.books.splice(index, 1);
      return send(res, 204, undefined);
    }

    return send(res, 405, { error: `Method ${method} not allowed` });
  }

  // --- Anything else is the UI ------------------------------------------
  if (method === 'GET') return serveStatic(res, path);

  send(res, 404, { error: 'Not found' });
}

/** Wipes every tenant's store. Used by the in-process checks. */
export function resetAllStores() {
  stores.clear();
}

const HOST = process.env.HOST ?? '127.0.0.1';

// Only listen when started as a program, so importing this file is side-effect free.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createServer(handleRequest).listen(PORT, HOST, () => {
    console.log(`Bookshelf running at http://${HOST}:${PORT}`);
  });
}
