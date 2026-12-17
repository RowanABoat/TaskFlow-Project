/**
 * Talks to the ticket REST API, and stands in for it when there is none.
 *
 * Both backends offer the same async methods, so the store does not care
 * which one it was given:
 *
 *   list()                 -> Ticket[]
 *   create(draft)          -> Ticket
 *   update(key, changes)   -> Ticket
 *   remove(key)            -> void
 *   reset()                -> Ticket[]
 *
 * Failures reject with an ApiError carrying the HTTP status and, for
 * validation failures, the server's per-field messages.
 */

import { SEED_TICKETS, isPriority, isStatus, validateTicket } from './model.js';

export const BOARD_HEADER = 'x-taskflow-board';

export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, fields?: Record<string, string> }} [details]
   */
  constructor(message, { status = 0, fields = {} } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fields = fields;
  }
}

/**
 * The real backend. Paths are relative to the page, so the app works whether
 * it is served from `/` or from a sub-path.
 */
export class HttpBackend {
  kind = 'api';

  /**
   * @param {{ board?: string, baseUrl?: string, fetch?: typeof fetch }} [options]
   *   board: which server-side board to use; omit for the default board.
   */
  constructor({ board, baseUrl = new URL('api/', document.baseURI).href, fetch: fetchImpl } = {}) {
    this.board = board || undefined;
    this.baseUrl = baseUrl;
    this.fetch = fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  async #request(method, path, body) {
    const headers = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (this.board) headers[BOARD_HEADER] = this.board;

    let response;
    try {
      response = await this.fetch(new URL(path, this.baseUrl), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError('Could not reach the server');
    }

    if (response.status === 204) return undefined;

    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new ApiError(`Unexpected response from the server (${response.status})`, {
        status: response.status,
      });
    }

    if (!response.ok) {
      throw new ApiError(payload?.error ?? `Request failed (${response.status})`, {
        status: response.status,
        fields: payload?.fields ?? {},
      });
    }
    return payload;
  }

  /** Resolves when the API answers its health check, rejects otherwise. */
  async health() {
    const payload = await this.#request('GET', 'health');
    if (payload?.status !== 'ok') throw new ApiError('The API is not healthy');
    return payload;
  }

  async list() {
    return (await this.#request('GET', 'tickets')).tickets;
  }

  create(draft) {
    return this.#request('POST', 'tickets', draft);
  }

  update(key, changes) {
    return this.#request('PATCH', `tickets/${encodeURIComponent(key)}`, changes);
  }

  async remove(key) {
    await this.#request('DELETE', `tickets/${encodeURIComponent(key)}`);
  }

  async reset() {
    return (await this.#request('POST', 'tickets/reset')).tickets;
  }
}

/** Node < 17 and some older browsers lack structuredClone; tickets are plain JSON. */
const clone = (value) => JSON.parse(JSON.stringify(value));

const STORAGE_KEY = 'taskflow.tickets.v1';

/**
 * Offline stand-in used when no API answers, e.g. on the static GitHub Pages
 * demo. Keeps the board in localStorage and mimics the API's rules.
 */
export class LocalBackend {
  kind = 'local';
  #tickets;

  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.#tickets = this.#load();
  }

  #load() {
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      if (!raw) return clone(SEED_TICKETS);
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return clone(SEED_TICKETS);
      return parsed.filter(
        (t) => t && typeof t.key === 'string' && isStatus(t.status) && isPriority(t.priority),
      );
    } catch {
      return clone(SEED_TICKETS);
    }
  }

  #save() {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.#tickets));
    } catch {
      // Storage may be full or blocked; the in-memory board still works.
    }
  }

  #find(key) {
    const ticket = this.#tickets.find((t) => t.key === key);
    if (!ticket) throw new ApiError(`Ticket ${key} not found`, { status: 404 });
    return ticket;
  }

  #validated(record) {
    const fields = validateTicket(record);
    if (!isStatus(record.status)) fields.status = `Unknown status: ${record.status}`;
    if (!isPriority(record.priority)) fields.priority = `Unknown priority: ${record.priority}`;
    if (Object.keys(fields).length > 0) {
      throw new ApiError('Ticket is not valid', { status: 400, fields });
    }
    return {
      ...record,
      title: record.title.trim(),
      description: (record.description ?? '').trim(),
      assignee: record.assignee.trim(),
    };
  }

  async list() {
    return clone(this.#tickets);
  }

  async create(draft) {
    const highest = this.#tickets.reduce((max, t) => {
      const n = Number.parseInt(t.key.replace(/^TASK-/, ''), 10);
      return Number.isFinite(n) && n > max ? n : max;
    }, 0);
    const ticket = this.#validated({
      key: `TASK-${highest + 1}`,
      title: draft.title ?? '',
      description: draft.description ?? '',
      status: draft.status ?? 'backlog',
      priority: draft.priority ?? 'medium',
      assignee: draft.assignee ?? '',
    });
    this.#tickets.push(ticket);
    this.#save();
    return clone(ticket);
  }

  async update(key, changes) {
    const existing = this.#find(key);
    const next = this.#validated({ ...existing, ...changes, key });
    Object.assign(existing, next);
    this.#save();
    return clone(existing);
  }

  async remove(key) {
    this.#find(key);
    this.#tickets = this.#tickets.filter((t) => t.key !== key);
    this.#save();
  }

  async reset() {
    this.#tickets = clone(SEED_TICKETS);
    this.#save();
    return clone(this.#tickets);
  }
}

/**
 * Picks the backend for this page: the API when it answers, otherwise the
 * offline localStorage board.
 *
 * @param {{ board?: string }} options
 */
export async function connect({ board } = {}) {
  const http = new HttpBackend({ board });
  try {
    await http.health();
    return http;
  } catch (error) {
    // A board id the server refuses is a real error, not a missing server.
    if (error instanceof ApiError && error.status === 400) throw error;
    return new LocalBackend();
  }
}
