import { test, expect, expectSchema } from '../support/fixtures';
import {
  bookListSchema,
  bookSchema,
  errorSchema,
  validationErrorSchema,
} from '../../schemas/book.schema';

const NEW_BOOK = { title: 'Test Driven Development', author: 'Kent Beck', year: 2002 };

test.describe('GET /api/books', () => {
  test('returns the seeded collection matching the contract', async ({ api }) => {
    const response = await api.get('/api/books');

    expect(response.status()).toBe(200);
    const body = expectSchema(bookListSchema, await response.json(), 'Book list');
    expect(body.items).toHaveLength(3);
    expect(body.total).toBe(body.items.length);
  });

  test('filters by title fragment, case-insensitively', async ({ api }) => {
    const response = await api.get('/api/books', { params: { search: 'DOMAIN' } });

    const body = expectSchema(bookListSchema, await response.json());
    expect(body.items.map((b) => b.title)).toEqual(['Domain-Driven Design']);
  });

  test('filters by author as well as title', async ({ api }) => {
    const response = await api.get('/api/books', { params: { search: 'feathers' } });

    const body = expectSchema(bookListSchema, await response.json());
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.author).toBe('Michael Feathers');
  });

  test('returns an empty collection — not a 404 — when nothing matches', async ({ api }) => {
    const response = await api.get('/api/books', { params: { search: 'zzzz-no-such-book' } });

    expect(response.status()).toBe(200);
    const body = expectSchema(bookListSchema, await response.json());
    expect(body).toEqual({ items: [], total: 0 });
  });

  test('treats a whitespace-only search as no search at all', async ({ api }) => {
    const response = await api.get('/api/books', { params: { search: '   ' } });

    const body = expectSchema(bookListSchema, await response.json());
    expect(body.total).toBe(3);
  });
});

test.describe('GET /api/books/:id', () => {
  test('returns a single book', async ({ api }) => {
    const response = await api.get('/api/books/2');

    expect(response.status()).toBe(200);
    const book = expectSchema(bookSchema, await response.json(), 'Book');
    expect(book.title).toBe('Working Effectively with Legacy Code');
  });

  test('returns 404 for an id that does not exist', async ({ api }) => {
    const response = await api.get('/api/books/99999');

    expect(response.status()).toBe(404);
    expect(expectSchema(errorSchema, await response.json()).error).toBe('Book not found');
  });

  test('returns 400 for a non-numeric id', async ({ api }) => {
    const response = await api.get('/api/books/not-a-number');

    expect(response.status()).toBe(400);
    expectSchema(errorSchema, await response.json());
  });

  test('rejects an unsupported method with 405', async ({ authedApi }) => {
    const response = await authedApi.put('/api/books/1', { data: NEW_BOOK });

    expect(response.status()).toBe(405);
  });
});

test.describe('POST /api/books', () => {
  test('creates a book, returns 201 and a Location header, and it is then readable', async ({
    authedApi,
  }) => {
    const response = await authedApi.post('/api/books', { data: NEW_BOOK });

    expect(response.status()).toBe(201);
    const created = expectSchema(bookSchema, await response.json(), 'Created book');
    expect(created).toMatchObject(NEW_BOOK);
    expect(response.headers()['location']).toBe(`/api/books/${created.id}`);

    // The write is only real if a subsequent read sees it.
    const readBack = await authedApi.get(`/api/books/${created.id}`);
    expect(readBack.status()).toBe(200);
    expect(await readBack.json()).toEqual(created);
  });

  test('requires authentication', async ({ api }) => {
    const response = await api.post('/api/books', { data: NEW_BOOK });

    expect(response.status()).toBe(401);
    expect(expectSchema(errorSchema, await response.json()).error).toBe('Authentication required');
  });

  test('rejects a malformed bearer token', async ({ api }) => {
    const response = await api.post('/api/books', {
      headers: { authorization: 'Bearer not-a-real-token' },
      data: NEW_BOOK,
    });

    expect(response.status()).toBe(401);
  });

  test('does not create anything when authentication fails', async ({ api }) => {
    await api.post('/api/books', { data: NEW_BOOK });

    const list = expectSchema(bookListSchema, await (await api.get('/api/books')).json());
    expect(list.total, 'a rejected write must not change state').toBe(3);
  });

  test('reports every invalid field at once, not just the first', async ({ authedApi }) => {
    const response = await authedApi.post('/api/books', {
      data: { title: '', author: '', year: 'nineteen ninety nine' },
    });

    expect(response.status()).toBe(400);
    const body = expectSchema(validationErrorSchema, await response.json(), 'Validation error');
    expect(body.errors.map((e) => e.field).sort()).toEqual(['author', 'title', 'year']);
  });

  test('treats a whitespace-only title as missing', async ({ authedApi }) => {
    const response = await authedApi.post('/api/books', {
      data: { ...NEW_BOOK, title: '     ' },
    });

    expect(response.status()).toBe(400);
    const body = expectSchema(validationErrorSchema, await response.json());
    expect(body.errors).toEqual([{ field: 'title', message: 'Title is required' }]);
  });

  test('trims surrounding whitespace before storing', async ({ authedApi }) => {
    const response = await authedApi.post('/api/books', {
      data: { ...NEW_BOOK, title: '  Refactoring  ', author: '  Martin Fowler  ' },
    });

    const created = expectSchema(bookSchema, await response.json());
    expect(created.title).toBe('Refactoring');
    expect(created.author).toBe('Martin Fowler');
  });

  test('accepts a title at the 120-character limit', async ({ authedApi }) => {
    const response = await authedApi.post('/api/books', {
      data: { ...NEW_BOOK, title: 'a'.repeat(120) },
    });

    expect(response.status(), 'the boundary value itself must be allowed').toBe(201);
  });

  test('rejects a title one character over the limit', async ({ authedApi }) => {
    const response = await authedApi.post('/api/books', {
      data: { ...NEW_BOOK, title: 'a'.repeat(121) },
    });

    expect(response.status()).toBe(400);
    const body = expectSchema(validationErrorSchema, await response.json());
    expect(body.errors[0]?.message).toBe('Title must be 120 characters or fewer');
  });

  // Both ends of the accepted range, plus the first value outside each end.
  for (const { year, status, label } of [
    { year: 1400, status: 201, label: 'the earliest allowed year' },
    { year: 2100, status: 201, label: 'the latest allowed year' },
    { year: 1399, status: 400, label: 'one year too early' },
    { year: 2101, status: 400, label: 'one year too late' },
  ]) {
    test(`year ${year} — ${label} — answers ${status}`, async ({ authedApi }) => {
      const response = await authedApi.post('/api/books', { data: { ...NEW_BOOK, year } });
      expect(response.status()).toBe(status);
    });
  }

  test('rejects a fractional year', async ({ authedApi }) => {
    const response = await authedApi.post('/api/books', {
      data: { ...NEW_BOOK, year: 2002.5 },
    });

    expect(response.status()).toBe(400);
    const body = expectSchema(validationErrorSchema, await response.json());
    expect(body.errors[0]?.message).toBe('Year must be a whole number');
  });

  test('stores characters that commonly break naive escaping', async ({ authedApi }) => {
    const awkward = `O'Reilly & <Sons> "Ltd" 100% — ünïcodé 日本語 \\ ; DROP TABLE books;--`;

    const response = await authedApi.post('/api/books', {
      data: { ...NEW_BOOK, title: awkward },
    });

    expect(response.status()).toBe(201);
    const created = expectSchema(bookSchema, await response.json());
    expect(created.title, 'the value must round-trip byte-for-byte').toBe(awkward);
  });
});

test.describe('DELETE /api/books/:id', () => {
  test('removes the book and returns 204 with no body', async ({ authedApi }) => {
    const response = await authedApi.delete('/api/books/1');

    expect(response.status()).toBe(204);
    expect(await response.text()).toBe('');

    const readBack = await authedApi.get('/api/books/1');
    expect(readBack.status(), 'the book should be gone afterwards').toBe(404);
  });

  test('is not repeatable — a second delete is a 404', async ({ authedApi }) => {
    expect((await authedApi.delete('/api/books/3')).status()).toBe(204);
    expect((await authedApi.delete('/api/books/3')).status()).toBe(404);
  });

  test('requires authentication and leaves the book in place', async ({ api }) => {
    const response = await api.delete('/api/books/1');

    expect(response.status()).toBe(401);
    expect((await api.get('/api/books/1')).status(), 'the book must survive').toBe(200);
  });
});
