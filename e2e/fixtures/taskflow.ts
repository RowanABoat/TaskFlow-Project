import { randomUUID } from 'node:crypto';
import { test as base, expect } from '@playwright/test';
import { TicketApi } from '../clients/TicketApi.js';
import { BoardPage } from '../pages/BoardPage.js';
import { TicketDialogPage } from '../pages/TicketDialogPage.js';

/**
 * The suite's entry point. Import `test` and `expect` from here rather than
 * from `@playwright/test` so every spec gets the page objects, its own board
 * on the server and the shared console-error guard.
 *
 * Isolation: the app and the API share one server, but each test gets a
 * board id nobody else uses. The `api` client and the browser page (through
 * `?board=<id>`) both talk to that board, so tests can run fully in parallel
 * and still seed or inspect state through the API.
 */

interface TaskFlowFixtures {
  /** A unique server-side board for this test. */
  boardId: string;
  /** REST client bound to this test's board. */
  api: TicketApi;
  board: BoardPage;
  ticketDialog: TicketDialogPage;
}

interface TaskFlowOptions {
  /**
   * Console errors this test expects, e.g. the browser's own
   * "Failed to load resource" line when a test makes the API fail on purpose.
   * Set it with `test.use({ allowedConsoleErrors: [/.../] })`.
   */
  allowedConsoleErrors: RegExp[];
}

export const test = base.extend<TaskFlowFixtures & TaskFlowOptions>({
  allowedConsoleErrors: [[], { option: true }],

  boardId: async ({}, use) => {
    await use(`test-${randomUUID()}`);
  },

  api: async ({ request, boardId }, use) => {
    await use(new TicketApi(request, boardId));
  },

  board: async ({ page, api }, use) => {
    await use(new BoardPage(page, api));
  },

  ticketDialog: async ({ page }, use) => {
    await use(new TicketDialogPage(page));
  },

  // Overrides `page`: a test that trips a page error or a console error is a
  // bug, even when its assertions happen to pass.
  page: async ({ page, allowedConsoleErrors }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      if (allowedConsoleErrors.some((pattern) => pattern.test(message.text()))) return;
      problems.push(`console.error: ${message.text()}`);
    });

    await use(page);

    expect(problems, 'the page logged errors during this test').toEqual([]);
  },
});

export { expect };
export { BoardPage, TicketApi, TicketDialogPage };
