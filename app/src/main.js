/**
 * App entry point: connects to the ticket API, builds the store, wires the
 * header controls to it and keeps the board and dialog in sync with store
 * state.
 *
 * `?board=<id>` in the page URL picks which server-side board to use, so two
 * tabs (or two tests) can work on separate boards. Without it you get the
 * server's default board. When no API answers at all, as on the static
 * GitHub Pages demo, the app falls back to an offline board in localStorage.
 */

import { connect } from './api-client.js';
import { Board, el } from './board.js';
import { TicketDialog } from './dialog.js';
import { TicketStore } from './store.js';

const boardId = new URLSearchParams(window.location.search).get('board') ?? undefined;
const backend = await connect({ board: boardId }).catch((error) => {
  // Only a board id the server refuses gets here; show it rather than guess.
  document.querySelector('#result-summary').textContent = `Could not open the board: ${error.message}`;
  document.querySelector('#board').dataset.state = 'error';
  throw error;
});
const store = new TicketStore(backend);
const boardRoot = document.querySelector('#board');

const searchInput = document.querySelector('#search');
const priorityFilter = document.querySelector('#filter-priority');
const assigneeFilter = document.querySelector('#filter-assignee');
const clearFiltersButton = document.querySelector('#clear-filters');
const newTicketButton = document.querySelector('#new-ticket');
const summary = document.querySelector('#result-summary');
const toast = document.querySelector('#toast');

let toastTimer;
function notify(message) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
    toast.textContent = '';
  }, 4000);
}

const dialog = new TicketDialog({
  dialog: document.querySelector('#ticket-dialog'),
  store,
  async onSubmit(draft, editingKey) {
    const result = editingKey ? await store.update(editingKey, draft) : await store.create(draft);
    if (result.ok) {
      notify(editingKey ? `${editingKey} updated` : `${result.ticket.key} created`);
    } else if (result.error.status !== 400) {
      notify(`Could not save: ${result.error.message}`);
    }
    return result;
  },
});

const board = new Board({
  root: boardRoot,
  store,
  onEdit: (ticket) => dialog.openForEdit(ticket),
  onNotify: notify,
});

function renderFilterControls() {
  const { search, priority, assignee } = store.filters;

  assigneeFilter.replaceChildren(
    el('option', { value: '' }, 'All assignees'),
    ...store.assignees.map((name) => el('option', { value: name }, name)),
  );

  // The store prunes filters that no longer match any ticket, so the controls
  // are always a straight read of store state.
  if (searchInput.value !== search) searchInput.value = search;
  if (priorityFilter.value !== priority) priorityFilter.value = priority;
  assigneeFilter.value = assignee;
}

function renderSummary() {
  clearFiltersButton.disabled = !store.hasActiveFilters;
  if (store.state === 'loading') {
    summary.textContent = '';
    return;
  }
  if (store.state === 'error') {
    summary.textContent = `Could not load tickets: ${store.loadError.message}`;
    return;
  }
  const visible = store.visibleTickets.length;
  const total = store.tickets.length;
  summary.textContent = store.hasActiveFilters
    ? `Showing ${visible} of ${total} tickets`
    : `${total} ${total === 1 ? 'ticket' : 'tickets'}`;
}

function render() {
  boardRoot.dataset.state = store.state;
  boardRoot.setAttribute('aria-busy', String(store.state === 'loading'));
  board.render();
  renderFilterControls();
  renderSummary();
  dialog.syncAssigneeOptions();
}

searchInput.addEventListener('input', () => store.setFilter('search', searchInput.value));
priorityFilter.addEventListener('change', () => store.setFilter('priority', priorityFilter.value));
assigneeFilter.addEventListener('change', () => store.setFilter('assignee', assigneeFilter.value));

clearFiltersButton.addEventListener('click', () => store.clearFilters());

newTicketButton.addEventListener('click', () => dialog.openForCreate());

document.addEventListener('keydown', (event) => {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if (typing || event.metaKey || event.ctrlKey || event.altKey) return;

  if (event.key === 'c') {
    event.preventDefault();
    dialog.openForCreate();
  } else if (event.key === '/') {
    event.preventDefault();
    searchInput.focus();
  }
});

document.querySelector('#backend-note').hidden = backend.kind !== 'local';

store.subscribe(render);
render();
await store.load();

// Handy from the devtools console: `taskflow.reset()` puts the board back.
globalThis.taskflow = { store, reset: () => store.reset() };
