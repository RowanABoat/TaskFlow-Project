import { test, expect } from '../fixtures/taskflow.js';
import { SEED_TICKETS, buildTicket } from '../data/tickets.js';

/**
 * The board lives on the server, so these check two things: that a change
 * made in the UI survives a reload, and that what reached the server is
 * exactly what the user entered. The second half reads the board back with
 * the `api` fixture rather than trusting the screen.
 */

test.describe('Persistence across reloads', () => {
  test('a created ticket is still there after a reload', async ({ board, ticketDialog }) => {
    await board.goto();
    await board.openCreateDialog();
    await ticketDialog.submit({
      title: 'Survives a reload',
      status: 'review',
      priority: 'critical',
      assignee: 'Rowan',
    });

    await board.reload();

    await expect(board.cardTitle('TASK-6')).toHaveText('Survives a reload');
    await expect(board.cardPriority('TASK-6')).toHaveText('Critical');
    expect(await board.keysIn('review')).toContain('TASK-6');
  });

  test('a move is still there after a reload', async ({ board }) => {
    await board.goto();
    await board.moveTicket('TASK-2', 'done');

    await board.reload();

    expect(await board.statusOf('TASK-2')).toBe('done');
  });

  test('a deletion is still there after a reload', async ({ board }) => {
    await board.goto();
    await board.deleteTicket('TASK-4');

    await board.reload();

    await expect(board.card('TASK-4')).toHaveCount(0);
    await expect(board.cards).toHaveCount(4);
  });

  test('an edit is still there after a reload', async ({ board, ticketDialog }) => {
    await board.goto();
    await board.openEditDialog('TASK-1');
    await ticketDialog.submit({ title: 'Renamed before the reload' });

    await board.reload();

    await expect(board.cardTitle('TASK-1')).toHaveText('Renamed before the reload');
  });

  test('filters are page state and reset on reload', async ({ board }) => {
    await board.goto();
    await board.search('auth');
    await expect(board.cards).toHaveCount(1);

    await board.reload();

    await expect(board.searchInput).toHaveValue('');
    await expect(board.cards).toHaveCount(SEED_TICKETS.length);
  });
});

test.describe('What reaches the server', () => {
  test('a ticket created in the UI is stored field for field', async ({
    board,
    ticketDialog,
    api,
  }) => {
    await board.gotoWith([]);
    await board.openCreateDialog();
    await ticketDialog.submit({
      title: 'Written to the server',
      description: 'Every field round-trips.',
      status: 'in_progress',
      priority: 'low',
      assignee: 'Rowan',
    });

    expect(await api.list()).toEqual([
      {
        key: 'TASK-1',
        title: 'Written to the server',
        description: 'Every field round-trips.',
        status: 'in_progress',
        priority: 'low',
        assignee: 'Rowan',
      },
    ]);
  });

  test('a ticket deleted in the UI is gone from the server', async ({ board, api }) => {
    await board.goto();

    await board.deleteTicket('TASK-3');

    const keys = (await api.list()).map((ticket) => ticket.key);
    expect(keys).toEqual(['TASK-1', 'TASK-2', 'TASK-4', 'TASK-5']);
  });

  test('another test’s board is untouched', async ({ board, api, request }) => {
    await board.gotoWith([buildTicket({ key: 'TASK-1', title: 'Only on my board' })]);

    // The same server, without the board header: the default board.
    const { tickets } = await (await request.get('/api/tickets')).json();
    expect(tickets.map((ticket: { title: string }) => ticket.title)).not.toContain(
      'Only on my board',
    );
    expect(await api.list()).toHaveLength(1);
  });
});
