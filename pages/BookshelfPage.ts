import type { Locator, Page } from '@playwright/test';

export type BookInput = {
  title: string;
  author: string;
  year: string | number;
};

type FieldName = 'title' | 'author' | 'year';

/**
 * The Bookshelf screen. Tests describe intent ("add this book"); every
 * selector and wait lives here, so a markup change is a one-file fix.
 */
export class BookshelfPage {
  readonly searchInput: Locator;
  readonly bookList: Locator;
  readonly bookItems: Locator;
  readonly emptyState: Locator;
  readonly resultCount: Locator;
  readonly titleInput: Locator;
  readonly authorInput: Locator;
  readonly yearInput: Locator;
  readonly submitButton: Locator;
  readonly formStatus: Locator;

  constructor(private readonly page: Page) {
    this.searchInput = page.getByTestId('search-input');
    this.bookList = page.getByTestId('book-list');
    this.bookItems = page.getByTestId('book-item');
    this.emptyState = page.getByTestId('empty-state');
    this.resultCount = page.getByTestId('result-count');
    this.titleInput = page.getByTestId('title-input');
    this.authorInput = page.getByTestId('author-input');
    this.yearInput = page.getByTestId('year-input');
    this.submitButton = page.getByTestId('submit-button');
    this.formStatus = page.getByTestId('form-status');
  }

  async goto(): Promise<void> {
    await this.page.goto('/');
    // The list is painted by a fetch, so "loaded" means the first row exists —
    // not that navigation finished.
    await this.bookList.waitFor();
  }

  async search(term: string): Promise<void> {
    await this.searchInput.fill(term);
  }

  async addBook({ title, author, year }: BookInput): Promise<void> {
    await this.titleInput.fill(title);
    await this.authorInput.fill(author);
    await this.yearInput.fill(String(year));
    await this.submitButton.click();
  }

  /** Fills the form using only the keyboard, following the visual tab order. */
  async addBookByKeyboard({ title, author, year }: BookInput): Promise<void> {
    await this.titleInput.focus();
    await this.page.keyboard.type(title);
    await this.page.keyboard.press('Tab');
    await this.page.keyboard.type(author);
    await this.page.keyboard.press('Tab');
    await this.page.keyboard.type(String(year));
    await this.page.keyboard.press('Tab');
    await this.page.keyboard.press('Enter');
  }

  fieldError(field: FieldName): Locator {
    return this.page.getByTestId(`${field}-error`);
  }

  row(title: string): Locator {
    return this.bookItems.filter({ hasText: title });
  }

  deleteButtonFor(title: string): Locator {
    return this.page.getByRole('button', { name: `Delete ${title}` });
  }

  async deleteBook(title: string): Promise<void> {
    await this.deleteButtonFor(title).click();
  }

  async visibleTitles(): Promise<string[]> {
    return this.page.getByTestId('book-title').allInnerTexts();
  }
}
