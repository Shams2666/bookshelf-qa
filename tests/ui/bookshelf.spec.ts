import { test, expect } from '../support/fixtures';
import { BookshelfPage } from '../../pages/BookshelfPage';

const NEW_BOOK = { title: 'Continuous Delivery', author: 'Humble & Farley', year: 2010 };

test.describe('Bookshelf list', () => {
  test('shows the seeded books with a matching count', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await expect(bookshelf.bookItems).toHaveCount(3);
    await expect(bookshelf.resultCount).toHaveText('3 books');
    await expect(bookshelf.emptyState).toBeHidden();
  });

  test('renders each book with its author and year', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await expect(bookshelf.row('Domain-Driven Design')).toContainText('Eric Evans · 2003');
  });
});

test.describe('Search', () => {
  test('narrows the list to matching books', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await bookshelf.search('legacy');

    await expect(bookshelf.bookItems).toHaveCount(1);
    await expect(bookshelf.bookItems.first()).toContainText('Working Effectively with Legacy Code');
  });

  test('matches on author too', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await bookshelf.search('Evans');

    await expect(bookshelf.bookItems).toHaveCount(1);
  });

  test('shows the empty state, and no count, when nothing matches', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await bookshelf.search('nothing-matches-this');

    await expect(bookshelf.emptyState).toBeVisible();
    await expect(bookshelf.emptyState).toHaveText(
      'No books match your search. Try a different title or author.',
    );
    await expect(bookshelf.bookItems).toHaveCount(0);
    await expect(bookshelf.resultCount).toBeEmpty();
  });

  test('restores the full list when the search is cleared', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await bookshelf.search('legacy');
    await expect(bookshelf.bookItems).toHaveCount(1);

    await bookshelf.search('');

    await expect(bookshelf.bookItems).toHaveCount(3);
    await expect(bookshelf.emptyState).toBeHidden();
  });
});

test.describe('Adding a book', () => {
  test('adds the book, confirms it, and clears the form', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await bookshelf.addBook(NEW_BOOK);

    await expect(bookshelf.formStatus).toHaveText(`Added “${NEW_BOOK.title}”.`);
    await expect(bookshelf.row(NEW_BOOK.title)).toBeVisible();
    await expect(bookshelf.bookItems).toHaveCount(4);
    await expect(bookshelf.resultCount).toHaveText('4 books');

    // A form that keeps its values invites accidental duplicate submissions.
    await expect(bookshelf.titleInput).toBeEmpty();
    await expect(bookshelf.authorInput).toBeEmpty();
    await expect(bookshelf.yearInput).toBeEmpty();
  });

  test('shows a message per invalid field and adds nothing', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await bookshelf.submitButton.click();

    await expect(bookshelf.fieldError('title')).toHaveText('Title is required');
    await expect(bookshelf.fieldError('author')).toHaveText('Author is required');
    await expect(bookshelf.fieldError('year')).toHaveText('Year must be a whole number');
    await expect(bookshelf.formStatus).toContainText('Could not add that book');
    await expect(bookshelf.bookItems).toHaveCount(3);
  });

  test('clears an earlier error once the field is fixed', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await bookshelf.addBook({ title: '', author: 'Someone', year: 2020 });
    await expect(bookshelf.fieldError('title')).toHaveText('Title is required');

    await bookshelf.addBook({ title: 'Now Provided', author: 'Someone', year: 2020 });

    await expect(bookshelf.fieldError('title')).toBeEmpty();
    await expect(bookshelf.row('Now Provided')).toBeVisible();
  });

  test('rejects a year outside the allowed range', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await bookshelf.addBook({ ...NEW_BOOK, year: 3025 });

    await expect(bookshelf.fieldError('year')).toHaveText('Year must be between 1400 and 2100');
    await expect(bookshelf.bookItems).toHaveCount(3);
  });

  test('a newly added book is findable by search', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await bookshelf.addBook(NEW_BOOK);
    await bookshelf.search('Farley');

    await expect(bookshelf.bookItems).toHaveCount(1);
    await expect(bookshelf.bookItems.first()).toContainText(NEW_BOOK.title);
  });
});

test.describe('Deleting a book', () => {
  test('removes the row and updates the count', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    await bookshelf.deleteBook('Domain-Driven Design');

    await expect(bookshelf.row('Domain-Driven Design')).toHaveCount(0);
    await expect(bookshelf.bookItems).toHaveCount(2);
    await expect(bookshelf.resultCount).toHaveText('2 books');
    await expect(bookshelf.formStatus).toHaveText('Book deleted.');
  });

  test('deleting every book leaves the empty state on screen', async ({ page }) => {
    const bookshelf = new BookshelfPage(page);
    await bookshelf.goto();

    for (const title of await bookshelf.visibleTitles()) {
      await bookshelf.deleteBook(title);
    }

    await expect(bookshelf.bookItems).toHaveCount(0);
    await expect(bookshelf.emptyState).toBeVisible();
  });
});
