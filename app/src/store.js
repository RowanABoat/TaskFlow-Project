/**
 * Ticket store. Holds the board as last read from the backend, plus the
 * active filters, and notifies subscribers after every change so the UI layer
 * can stay a pure render of this state.
 *
 * Writes go to the backend first and only change local state once it has
 * answered, so the board never shows something the server has refused. Every
 * write resolves to a result rather than throwing:
 *
 *   { ok: true, ticket }                 the write was stored
 *   { ok: false, error: ApiError }       it was not; the board is unchanged
 *
 * Filters are page state and never leave the browser.
 */

import { ApiError } from './api-client.js';

const EMPTY_FILTERS = { search: '', priority: '', assignee: '' };

export class TicketStore {
  #backend;
  #tickets = [];
  #filters = { ...EMPTY_FILTERS };
  #listeners = new Set();
  /** 'loading' until the first read lands, then 'ready'; 'error' if it failed. */
  #state = 'loading';
  #loadError = null;

  /** @param {import('./api-client.js').HttpBackend | import('./api-client.js').LocalBackend} backend */
  constructor(backend) {
    this.#backend = backend;
  }

  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit() {
    this.#pruneFilters();
    for (const listener of this.#listeners) listener();
  }

  /** Drops an assignee filter whose last ticket has just left the board. */
  #pruneFilters() {
    const { assignee } = this.#filters;
    if (assignee && !this.#tickets.some((ticket) => ticket.assignee === assignee)) {
      this.#filters.assignee = '';
    }
  }

  get backendKind() {
    return this.#backend.kind;
  }

  get state() {
    return this.#state;
  }

  get loadError() {
    return this.#loadError;
  }

  /** (Re)reads the whole board from the backend. */
  async load() {
    try {
      this.#tickets = await this.#backend.list();
      this.#state = 'ready';
      this.#loadError = null;
    } catch (error) {
      this.#state = 'error';
      this.#loadError = error instanceof ApiError ? error : new ApiError(String(error));
    }
    this.#emit();
    return this.#state === 'ready';
  }

  /**
   * Runs a backend write. On failure the board is re-read, because a refusal
   * (a 404 for a ticket someone else deleted, say) usually means our copy is
   * stale.
   */
  async #write(operation) {
    try {
      const result = await operation();
      this.#emit();
      return { ok: true, ticket: result };
    } catch (error) {
      const apiError = error instanceof ApiError ? error : new ApiError(String(error));
      if (apiError.status !== 400) await this.#refresh();
      this.#emit();
      return { ok: false, error: apiError };
    }
  }

  /** Re-reads the board, keeping what we have if the backend is unreachable. */
  async #refresh() {
    try {
      this.#tickets = await this.#backend.list();
    } catch {
      // Keep showing the last good board; the failed write is reported anyway.
    }
  }

  /** Every ticket, in board order, regardless of filters. */
  get tickets() {
    return [...this.#tickets];
  }

  get filters() {
    return { ...this.#filters };
  }

  get assignees() {
    return [...new Set(this.#tickets.map((t) => t.assignee))].sort((a, b) =>
      a.localeCompare(b),
    );
  }

  get hasActiveFilters() {
    const { search, priority, assignee } = this.#filters;
    return Boolean(search || priority || assignee);
  }

  setFilter(name, value) {
    if (!(name in this.#filters)) throw new Error(`Unknown filter: ${name}`);
    this.#filters[name] = value;
    this.#emit();
  }

  clearFilters() {
    this.#filters = { ...EMPTY_FILTERS };
    this.#emit();
  }

  /** Tickets matching the active filters, in board order. */
  get visibleTickets() {
    const { search, priority, assignee } = this.#filters;
    const needle = search.trim().toLowerCase();

    return this.#tickets.filter((ticket) => {
      if (priority && ticket.priority !== priority) return false;
      if (assignee && ticket.assignee !== assignee) return false;
      if (!needle) return true;
      return [ticket.key, ticket.title, ticket.description]
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
  }

  ticketsByStatus(status) {
    return this.visibleTickets.filter((ticket) => ticket.status === status);
  }

  find(key) {
    return this.#tickets.find((ticket) => ticket.key === key);
  }

  #replace(ticket) {
    const index = this.#tickets.findIndex((t) => t.key === ticket.key);
    if (index === -1) this.#tickets.push(ticket);
    else this.#tickets[index] = ticket;
    return ticket;
  }

  create(draft) {
    return this.#write(async () => {
      const ticket = await this.#backend.create(draft);
      this.#tickets.push(ticket);
      return ticket;
    });
  }

  update(key, changes) {
    return this.#write(async () => this.#replace(await this.#backend.update(key, changes)));
  }

  /**
   * Moves a ticket to another column. Moving to the column it is already in
   * is a no-op that never reaches the backend: `{ ok: true, changed: false }`.
   */
  async move(key, status) {
    const ticket = this.find(key);
    if (!ticket || ticket.status === status) return { ok: true, changed: false, ticket };
    const result = await this.update(key, { status });
    return { ...result, changed: result.ok };
  }

  remove(key) {
    return this.#write(async () => {
      await this.#backend.remove(key);
      const removed = this.find(key);
      this.#tickets = this.#tickets.filter((t) => t.key !== key);
      return removed;
    });
  }

  /** Demo helper: put the board back to its seed and clear the filters. */
  async reset() {
    this.#filters = { ...EMPTY_FILTERS };
    return this.#write(async () => {
      this.#tickets = await this.#backend.reset();
    });
  }
}
