import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';
import type { ZodType } from 'zod';
import { loginSuccessSchema } from '../../schemas/book.schema';

export const CREDENTIALS = { email: 'qa@example.com', password: 'Password123!' } as const;

type Fixtures = {
  /** A store name unique to this test, so nothing it writes can leak sideways. */
  tenant: string;
  /** Request context scoped to this test's store, with no credentials. */
  api: APIRequestContext;
  /** Same, but pre-authenticated — the write endpoints need a bearer token. */
  authedApi: APIRequestContext;
};

export const test = base.extend<Fixtures>({
  tenant: async ({}, use, testInfo) => {
    // Retries get a clean store too, so a retry never inherits the state that
    // the failed attempt left behind.
    await use(`${testInfo.project.name}-${testInfo.testId}-${testInfo.retry}`);
  },

  api: async ({ playwright, baseURL, tenant }, use) => {
    const context = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { 'x-test-tenant': tenant },
    });
    await use(context);
    await context.dispose();
  },

  authedApi: async ({ playwright, baseURL, tenant }, use) => {
    const anonymous = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { 'x-test-tenant': tenant },
    });
    const response = await anonymous.post('/api/auth/login', { data: CREDENTIALS });
    expect(response.status(), 'login during setup should succeed').toBe(200);
    const { token } = loginSuccessSchema.parse(await response.json());
    await anonymous.dispose();

    const context = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: {
        'x-test-tenant': tenant,
        authorization: `Bearer ${token}`,
      },
    });
    await use(context);
    await context.dispose();
  },

  // Browser traffic is tagged with the same tenant, so a UI test and an API
  // test can run at the same instant without seeing each other's books.
  page: async ({ page, tenant }, use) => {
    await page.route('**/api/**', (route) =>
      route.continue({
        headers: { ...route.request().headers(), 'x-test-tenant': tenant },
      }),
    );
    await use(page);
  },
});

/**
 * Validates a payload against its schema and returns it typed.
 *
 * Failure messages include both the schema violations and the actual body,
 * because "expected true, received false" tells a reviewer nothing at 2am.
 */
export function expectSchema<T>(schema: ZodType<T>, data: unknown, label = 'Response'): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new Error(
      [
        `${label} did not match its contract.`,
        '',
        'Violations:',
        ...result.error.issues.map((i) => `  • ${i.path.join('.') || '(root)'}: ${i.message}`),
        '',
        `Received: ${JSON.stringify(data, null, 2)}`,
      ].join('\n'),
    );
  }
  return result.data;
}

export { expect };
export type { Page };
