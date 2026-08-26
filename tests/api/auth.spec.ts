import { test, expect, expectSchema, CREDENTIALS } from '../support/fixtures';
import { errorSchema, loginSuccessSchema } from '../../schemas/book.schema';

test.describe('POST /api/auth/login', () => {
  test('returns a bearer token for valid credentials', async ({ api }) => {
    const response = await api.post('/api/auth/login', { data: CREDENTIALS });

    expect(response.status()).toBe(200);
    const body = expectSchema(loginSuccessSchema, await response.json(), 'Login response');
    expect(body.expiresIn).toBe(3600);
  });

  test('rejects a wrong password without revealing which field was wrong', async ({ api }) => {
    const response = await api.post('/api/auth/login', {
      data: { ...CREDENTIALS, password: 'wrong-password' },
    });

    expect(response.status()).toBe(401);
    const body = expectSchema(errorSchema, await response.json());
    // A message naming the field would help an attacker enumerate accounts.
    expect(body.error).toBe('Invalid email or password');
  });

  test('rejects an unknown email with the same message as a wrong password', async ({ api }) => {
    const response = await api.post('/api/auth/login', {
      data: { email: 'nobody@example.com', password: CREDENTIALS.password },
    });

    expect(response.status()).toBe(401);
    expect((await response.json()).error).toBe('Invalid email or password');
  });

  test('rejects an empty body', async ({ api }) => {
    const response = await api.post('/api/auth/login', { data: {} });

    expect(response.status()).toBe(401);
    expectSchema(errorSchema, await response.json());
  });

  test('answers 400 — not 500 — for a malformed JSON body', async ({ api }) => {
    const response = await api.post('/api/auth/login', {
      headers: { 'content-type': 'application/json' },
      data: '{"email": "qa@example.com", "password":',
    });

    expect(response.status()).toBe(400);
    expect((await response.json()).error).toBe('Malformed JSON body');
  });

  test('a token from login actually authorises a write', async ({ api }) => {
    const login = await api.post('/api/auth/login', { data: CREDENTIALS });
    const { token, tokenType } = loginSuccessSchema.parse(await login.json());

    const create = await api.post('/api/books', {
      headers: { authorization: `${tokenType} ${token}` },
      data: { title: 'Chained Auth', author: 'Test Suite', year: 2026 },
    });

    expect(create.status(), 'the issued token should be accepted downstream').toBe(201);
  });
});
