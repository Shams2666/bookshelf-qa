import { test, expect } from '../support/fixtures';
import { BookshelfPage } from '../../pages/BookshelfPage';

/**
 * These checks are deliberately behavioural rather than a generic axe scan:
 * they assert the things a keyboard or screen-reader user actually depends on.
 */
test.describe('Accessibility', () => {
  test('every control is reachable by its visible label', async ({ page }) => {
    await new BookshelfPage(page).goto();

    await expect(page.getByLabel('Search by title or author')).toBeVisible();
    await expect(page.getByLabel('Title', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Author', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Year', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add book' })).toBeVisible();
  });

  test('has exactly one first-level heading and named sections', async ({ page }) => {
    await new BookshelfPage(page).goto();

    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bookshelf');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([
      'Find a book',
      'Books',
      'Add a book',
    ]);
  });

  test('a book can be added using only the keyboard', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await bookshelf.addBookByKeyboard({
      title: 'Keyboard Only',
      author: 'No Mouse Required',
      year: 2024,
    });

    await expect(bookshelf.row('Keyboard Only')).toBeVisible();
  });

  test('tab order follows the visual order of the form', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await bookshelf.titleInput.focus();
    await expect(bookshelf.titleInput).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(bookshelf.authorInput).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(bookshelf.yearInput).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(bookshelf.submitButton).toBeFocused();
  });

  test('each delete button says which book it deletes', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    // "Delete" three times over tells a screen-reader user nothing.
    for (const title of await bookshelf.visibleTitles()) {
      await expect(bookshelf.deleteButtonFor(title)).toBeVisible();
    }
  });

  test('status and empty-state messages live in polite live regions', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    // Without aria-live, these updates are silent for a screen-reader user.
    await expect(bookshelf.emptyState).toHaveAttribute('aria-live', 'polite');
    await expect(bookshelf.resultCount).toHaveAttribute('aria-live', 'polite');
    await expect(bookshelf.formStatus).toHaveAttribute('role', 'status');
    await expect(bookshelf.fieldError('title')).toHaveAttribute('aria-live', 'polite');
  });

  test('the page declares its language', async ({ page }) => {
    await new BookshelfPage(page).goto();

    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });
});
