const listEl = document.querySelector('[data-testid="book-list"]');
const emptyEl = document.querySelector('[data-testid="empty-state"]');
const countEl = document.querySelector('[data-testid="result-count"]');
const searchEl = document.querySelector('[data-testid="search-input"]');
const formEl = document.querySelector('[data-testid="add-form"]');
const statusEl = document.querySelector('[data-testid="form-status"]');

const FIELDS = ['title', 'author', 'year'];

let token = null;

/**
 * The demo app signs itself in so the write endpoints are reachable from the
 * browser. A real app would have a login screen; here the interesting auth
 * behaviour is covered at the API layer instead, where it is cheaper to test.
 */
async function ensureToken() {
  if (token) return token;
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'qa@example.com', password: 'Password123!' }),
  });
  const body = await response.json();
  token = body.token;
  return token;
}

function render(books) {
  listEl.replaceChildren();

  for (const book of books) {
    const li = document.createElement('li');
    li.dataset.testid = 'book-item';
    li.dataset.bookId = String(book.id);

    const title = document.createElement('span');
    title.className = 'title';
    title.dataset.testid = 'book-title';
    title.textContent = book.title;

    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = `${book.author} · ${book.year}`;

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.dataset.testid = 'delete-button';
    remove.setAttribute('aria-label', `Delete ${book.title}`);
    remove.textContent = 'Delete';
    remove.addEventListener('click', () => deleteBook(book.id));

    li.append(title, meta, remove);
    listEl.append(li);
  }

  const isEmpty = books.length === 0;
  emptyEl.hidden = !isEmpty;
  countEl.textContent = isEmpty
    ? ''
    : `${books.length} ${books.length === 1 ? 'book' : 'books'}`;
}

async function loadBooks() {
  const search = searchEl.value.trim();
  const query = search ? `?search=${encodeURIComponent(search)}` : '';
  const response = await fetch(`/api/books${query}`);
  const body = await response.json();
  render(body.items);
}

function clearFieldErrors() {
  for (const field of FIELDS) {
    document.querySelector(`[data-testid="${field}-error"]`).textContent = '';
  }
}

function showFieldErrors(errors = []) {
  for (const { field, message } of errors) {
    const target = document.querySelector(`[data-testid="${field}-error"]`);
    if (target) target.textContent = message;
  }
}

async function deleteBook(id) {
  const bearer = await ensureToken();
  const response = await fetch(`/api/books/${id}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${bearer}` },
  });

  if (response.status === 204) {
    statusEl.textContent = 'Book deleted.';
    await loadBooks();
  } else {
    statusEl.textContent = 'Could not delete that book.';
  }
}

formEl.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFieldErrors();
  statusEl.textContent = '';

  const raw = new FormData(formEl);
  const yearValue = String(raw.get('year') ?? '').trim();

  const payload = {
    title: String(raw.get('title') ?? ''),
    author: String(raw.get('author') ?? ''),
    // An empty box must reach the API as "not a number", not as 0.
    year: yearValue === '' ? null : Number(yearValue),
  };

  const bearer = await ensureToken();
  const response = await fetch('/api/books', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
    body: JSON.stringify(payload),
  });

  if (response.status === 201) {
    const created = await response.json();
    formEl.reset();
    statusEl.textContent = `Added “${created.title}”.`;
    searchEl.value = '';
    await loadBooks();
    return;
  }

  const body = await response.json().catch(() => ({}));
  showFieldErrors(body.errors);
  statusEl.textContent = 'Could not add that book. Please fix the errors above.';
});

// Debounced so typing does not fire a request per keystroke. Tests rely on
// Playwright's auto-waiting assertions rather than sleeps to ride this out.
let debounce;
searchEl.addEventListener('input', () => {
  clearTimeout(debounce);
  debounce = setTimeout(loadBooks, 200);
});

loadBooks();
