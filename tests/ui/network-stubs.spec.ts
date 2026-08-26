import { test, expect } from '../support/fixtures';
import { BookshelfPage } from '../../pages/BookshelfPage';

/**
 * States the real API will not produce on demand — a single result, fifty
 * results, a pathological title — are reached by intercepting the request
 * instead of by contorting the backend.
 */
function stubList(items: Array<{ id: number; title: string; author: string; year: number }>) {
  return {
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items, total: items.length }),
  };
}

test.describe('Rendering, against a stubbed API', () => {
  test('says "1 book", not "1 books"', async ({ page }) => {
    await page.route('**/api/books*', (route) =>
      route.fulfill(stubList([{ id: 1, title: 'Alone', author: 'Solo', year: 2001 }])),
    );

    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await expect(bookshelf.resultCount).toHaveText('1 book');
  });

  test('renders a long list without dropping rows', async ({ page }) => {
    const many = Array.from({ length: 50 }, (_, i) => ({
      id: i + 1,
      title: `Book number ${i + 1}`,
      author: 'Prolific Author',
      year: 2000 + (i % 20),
    }));
    await page.route('**/api/books*', (route) => route.fulfill(stubList(many)));

    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await expect(bookshelf.bookItems).toHaveCount(50);
    await expect(bookshelf.resultCount).toHaveText('50 books');
  });

  test('a very long title stays inside the viewport', async ({ page }) => {
    await page.route('**/api/books*', (route) =>
      route.fulfill(
        stubList([
          { id: 1, title: 'Supercalifragilistic'.repeat(6), author: 'Verbose', year: 1999 },
        ]),
      ),
    );

    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    const row = bookshelf.bookItems.first();
    await expect(row).toBeVisible();

    const overflow = await row.evaluate(
      (el) => el.getBoundingClientRect().right - document.documentElement.clientWidth,
    );
    expect(overflow, 'the row should not push past the right edge of the page').toBeLessThanOrEqual(
      1,
    );
  });

  test('renders markup-like text as text, never as markup', async ({ page }) => {
    await page.route('**/api/books*', (route) =>
      route.fulfill(
        stubList([
          { id: 1, title: '<img src=x onerror="window.__xss=1">', author: 'Injected', year: 2020 },
        ]),
      ),
    );

    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await expect(bookshelf.bookItems.first()).toContainText('<img src=x');
    await expect(page.locator('[data-testid="book-list"] img')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__xss)).toBe(
      undefined,
    );
  });

  test('a slow response resolves without any fixed waits', async ({ page }) => {
    await page.route('**/api/books*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      await route.fulfill(stubList([{ id: 1, title: 'Eventually', author: 'Patience', year: 2011 }]));
    });

    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    // Web-first assertions retry until the timeout, so no sleep is needed here.
    await expect(bookshelf.bookItems).toHaveCount(1);
    await expect(bookshelf.bookItems.first()).toContainText('Eventually');
  });
});
