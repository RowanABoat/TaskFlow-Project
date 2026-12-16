import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';
import { BOARD_HEADER, type Ticket } from '../data/tickets.js';

/**
 * A small typed client for the ticket REST API, bound to one board.
 *
 * UI tests use it to arrange state before opening the page ("given these
 * tickets...") and to check what the UI actually stored ("...the server now
 * has"). Arranging through the API is much faster than clicking, and it keeps
 * a UI test focused on the one behaviour it is about.
 *
 * The helpers that return parsed bodies assert the status first, so a broken
 * setup step fails loudly where it happened instead of three steps later. The
 * `raw` helpers return the response untouched, for tests that are about the
 * status code or error body itself.
 */
export class TicketApi {
  constructor(
    readonly request: APIRequestContext,
    /** The board this client talks to; undefined means the server's default board. */
    readonly boardId?: string,
  ) {}

  /** Headers every call sends. Exposed so a test can make its own requests to the same board. */
  get headers(): Record<string, string> {
    return this.boardId ? { [BOARD_HEADER]: this.boardId } : {};
  }

  // -- Raw access ------------------------------------------------------------

  get raw() {
    const { request, headers } = this;
    return {
      list: (params?: Record<string, string>) => request.get('/api/tickets', { headers, params }),
      get: (key: string) => request.get(`/api/tickets/${key}`, { headers }),
      create: (body: unknown) => request.post('/api/tickets', { headers, data: body }),
      update: (key: string, body: unknown) =>
        request.patch(`/api/tickets/${key}`, { headers, data: body }),
      remove: (key: string) => request.delete(`/api/tickets/${key}`, { headers }),
      reset: (body?: unknown) =>
        request.post('/api/tickets/reset', { headers, data: body ?? {} }),
    };
  }

  // -- Checked helpers -------------------------------------------------------

  async list(params?: Record<string, string>): Promise<Ticket[]> {
    const body = await expectStatus(await this.raw.list(params), 200);
    return body.tickets as Ticket[];
  }

  async get(key: string): Promise<Ticket> {
    return (await expectStatus(await this.raw.get(key), 200)) as Ticket;
  }

  async create(body: Partial<Ticket>): Promise<Ticket> {
    return (await expectStatus(await this.raw.create(body), 201)) as Ticket;
  }

  async update(key: string, body: Partial<Ticket>): Promise<Ticket> {
    return (await expectStatus(await this.raw.update(key, body), 200)) as Ticket;
  }

  async remove(key: string): Promise<void> {
    await expectStatus(await this.raw.remove(key), 204);
  }

  /**
   * Replaces the board with exactly `tickets` (keys included), or restores the
   * seed board when called with no argument.
   */
  async reset(tickets?: Ticket[]): Promise<Ticket[]> {
    const body = await expectStatus(
      await this.raw.reset(tickets === undefined ? undefined : { tickets }),
      200,
    );
    return body.tickets as Ticket[];
  }
}

/** Asserts a status, printing the body on failure, and returns the parsed JSON (if any). */
async function expectStatus(response: APIResponse, status: number) {
  const text = await response.text();
  expect(response.status(), `${response.url()} answered: ${text}`).toBe(status);
  return text ? JSON.parse(text) : undefined;
}
