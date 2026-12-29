import { beforeEach, describe, expect, it, vi } from 'vitest';
import { itemsOf, pollNow, reachedServer, resetServerData, rowVersion, whenSaved, writeItems } from './dataCollection';
import { requestAction } from './requestActions';
import { ServerError, serverJson } from './serverApi';

vi.mock('./serverApi', async original => ({ ...(await original<typeof import('./serverApi')>()), serverJson: vi.fn() }));

const server = vi.mocked(serverJson);
const changes = (accessKey: string, clock: number, rows: unknown[]) => ({ changes: { requests: rows }, clock: { requests: clock }, accessKey });
const row = (id: string, updatedAt: number, data: Record<string, unknown> = {}) => ({ id, updatedAt, _order: 1, data: { id, ...data } });
const sinceOf = (call: unknown[]) => JSON.parse(decodeURIComponent(String(call[1]).split('since=')[1]));
const ids = () => itemsOf('requests').map(r => r.id);
const load = async (...rows: unknown[]) => {
  server.mockResolvedValueOnce(changes('A', 10, rows));
  await pollNow();
};

beforeEach(() => {
  resetServerData();
  server.mockReset();
  // Any poll a test does not describe finds nothing new
  server.mockResolvedValue({ changes: {}, clock: {}, accessKey: 'A' });
});

describe('polling', () => {
  it('reads everything again when accessKey changes', async () => {
    await load(row('r1', 10));
    expect(ids()).toEqual(['r1']);
    server.mockResolvedValueOnce(changes('B', 10, []));
    server.mockResolvedValueOnce(changes('B', 10, [{ id: 'r1', deleted: true, updatedAt: 10 }]));
    await pollNow();
    await vi.waitFor(() => expect(server).toHaveBeenCalledTimes(3));
    expect(sinceOf(server.mock.calls[1])).toEqual({ requests: 10 });
    expect(sinceOf(server.mock.calls[2])).toEqual({ requests: 0 });
    await vi.waitFor(() => expect(ids()).toEqual([]));
  });

  it('an answer that is older than what is on screen does not replace it', async () => {
    await load(row('r1', 20, { title: 'new' }));
    server.mockResolvedValueOnce(changes('A', 20, [row('r1', 15, { title: 'old' })]));
    await pollNow();
    expect(itemsOf('requests')).toEqual([{ id: 'r1', title: 'new' }]);
  });
});

describe('whenSaved', () => {
  it('gives the number the server chose', async () => {
    server.mockResolvedValueOnce({ row: row('r1', 11, { code: 'VMR-2026-00007' }) });
    writeItems<{ id: string; code: string }>('requests', () => [{ id: 'r1', code: 'VMR-2026-00001' }], vi.fn());
    expect((await whenSaved<{ code: string }>('requests', 'r1'))?.code).toBe('VMR-2026-00007');
  });

  it('gives undefined when the server refused it', async () => {
    const onError = vi.fn();
    server.mockRejectedValueOnce(new ServerError(400, 'no'));
    writeItems('requests', () => [{ id: 'r1' }], onError);
    expect(await whenSaved('requests', 'r1')).toBeUndefined();
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(ids()).toEqual([]);
  });
});

describe('reachedServer', () => {
  it('finds a new item the server stored although its answer was lost', async () => {
    server.mockRejectedValueOnce(new ServerError(0, 'offline'));
    writeItems('requests', () => [{ id: 'r1' }], vi.fn());
    expect(await whenSaved('requests', 'r1')).toBeUndefined();
    server.mockResolvedValue(changes('A', 11, [row('r1', 11, { code: 'VMR-2026-00007' })]));
    expect((await reachedServer<{ code: string }>('requests', 'r1'))?.code).toBe('VMR-2026-00007');
  });

  it('gives undefined when the server never had it', async () => {
    expect(await reachedServer('requests', 'r1')).toBeUndefined();
  });
});

describe('requestAction', () => {
  it('sends the version on screen and shows the answer', async () => {
    await load(row('r1', 10, { status: 'in_review' }));
    server.mockResolvedValueOnce({ row: row('r1', 12, { status: 'approved' }) });
    const saved = await requestAction('r1', { action: 'approve', stepIndex: 1 });
    expect(server.mock.calls[1]).toEqual(['POST', '/api/requests/r1/actions', { action: 'approve', stepIndex: 1, expectedUpdatedAt: 10 }]);
    expect(saved.status).toBe('approved');
    expect(rowVersion('requests', 'r1')).toBe(12);
    expect(itemsOf('requests')).toEqual([{ id: 'r1', status: 'approved' }]);
  });

  it('shows the current row on 409, and still fails', async () => {
    await load(row('r1', 10, { status: 'in_review' }));
    server.mockRejectedValueOnce(new ServerError(409, 'decided', { reason: 'decided', current: row('r1', 13, { status: 'returned' }) }));
    await expect(requestAction('r1', { action: 'approve', stepIndex: 1 })).rejects.toThrow('decided');
    expect(itemsOf('requests')).toEqual([{ id: 'r1', status: 'returned' }]);
    expect(rowVersion('requests', 'r1')).toBe(13);
  });
});
