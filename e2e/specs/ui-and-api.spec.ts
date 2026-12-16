import { test, expect } from '../fixtures/taskflow.js';
import { buildTicket } from '../data/tickets.js';

/**
 * Worked examples of tests that use the browser and the API together.
 * docs/EXERCISES.md builds on these.
 */

test.describe('Arranging through the API, asserting in the UI', () => {
  test('a ticket created through the API shows up on the board', async ({ board, api }) => {
    await board.gotoWith([]);

    const ticket = await api.create({ title: 'Made by a script', assignee: 'CI Bot' });
    await board.reload();

    await expect(board.cardTitle(ticket.key)).toHaveText('Made by a script');
    await expect(board.summary).toHaveText('1 ticket');
  });

  test('the page shows the server’s copy until it reloads', async ({ board, api }) => {
    await board.goto();

    await api.update('TASK-1', { title: 'Renamed behind the page’s back' });

    // No live updates: the open page still shows what it loaded...
    await expect(board.cardTitle('TASK-1')).toHaveText('Set up authentication service');
    // ...and catches up on reload.
    await board.reload();
    await expect(board.cardTitle('TASK-1')).toHaveText('Renamed behind the page’s back');
  });
});

test.describe('Watching the requests the UI sends', () => {
  test('moving a card sends a PATCH with only the new status', async ({ board, page }) => {
    await board.goto();

    const patch = page.waitForRequest(
      (request) => request.method() === 'PATCH' && request.url().endsWith('/api/tickets/TASK-2'),
    );
    await board.moveTicket('TASK-2', 'review');

    const request = await patch;
    expect(request.postDataJSON()).toEqual({ status: 'review' });
  });

  test('every API call carries this test’s board id', async ({ board, page, boardId }) => {
    const boards = new Set<string | undefined>();
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/')) {
        boards.add(request.headers()['x-taskflow-board']);
      }
    });

    await board.goto();
    await board.moveTicket('TASK-4', 'done');

    expect([...boards]).toEqual([boardId]);
  });
});

test.describe('When the API fails', () => {
  // The browser itself logs failed requests to the console. Here they are the
  // point of the test, so the console guard is told to expect them.
  test.use({ allowedConsoleErrors: [/Failed to load resource/] });

  test('a board that cannot be loaded says so', async ({ board, page }) => {
    await page.route('**/api/tickets', (route) =>
      route.fulfill({ status: 503, json: { error: 'Service unavailable' } }),
    );

    await page.goto(board.url);

    await expect(board.main).toHaveAttribute('data-state', 'error');
    await expect(board.summary).toHaveText('Could not load tickets: Service unavailable');
  });

  test('a failed move reports the error and leaves the card where it was', async ({
    board,
    page,
    api,
  }) => {
    await board.goto();
    await page.route('**/api/tickets/TASK-2', (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({ status: 500, json: { error: 'Internal server error' } })
        : route.fallback(),
    );

    await page
      .getByRole('combobox', { name: 'Move TASK-2 to another column' })
      .selectOption('done');

    await expect(board.toast).toHaveText('Could not move TASK-2: Internal server error');
    await expect(board.card('TASK-2')).toHaveAttribute('data-status', 'backlog');
    expect((await api.get('TASK-2')).status).toBe('backlog');
  });

  test('the dialog shows field errors the server sends back', async ({
    board,
    ticketDialog,
    page,
  }) => {
    await board.goto();
    // Pretend the server has a rule the browser does not know about.
    await page.route('**/api/tickets', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            status: 400,
            json: {
              error: 'Ticket is not valid',
              fields: { assignee: 'Nobody called Ghost works here' },
            },
          })
        : route.fallback(),
    );

    await board.openCreateDialog();
    await ticketDialog.submitExpectingErrors({ title: 'Haunted ticket', assignee: 'Ghost' });

    await expect(ticketDialog.assigneeError).toHaveText('Nobody called Ghost works here');
    await expect(page.getByTestId('form-error')).toHaveText('Ticket is not valid');
  });

  test('editing a ticket someone else deleted refreshes the board', async ({
    board,
    ticketDialog,
    api,
  }) => {
    await board.gotoWith([
      buildTicket({ key: 'TASK-1', title: 'About to vanish' }),
      buildTicket({ key: 'TASK-2', title: 'Stays put' }),
    ]);
    await board.openEditDialog('TASK-1');

    await api.remove('TASK-1');
    await ticketDialog.fill({ title: 'Too late' });
    await ticketDialog.save();

    await expect(board.toast).toHaveText('Could not save: Ticket TASK-1 not found');
    await ticketDialog.expectClosed();
    await expect(board.card('TASK-1')).toHaveCount(0);
    await expect(board.cards).toHaveCount(1);
  });
});
