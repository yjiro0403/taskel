import { describe, expect, it, beforeEach, vi } from 'vitest';

const watchAuthMock = vi.hoisted(() => ({
    requireWatchUser: vi.fn<(req: Request) => Promise<string | null>>(async () => null),
}));
vi.mock('@/lib/server/watchAuth', () => watchAuthMock);

const adminMock = vi.hoisted(() => ({
    createAdminClient: vi.fn(),
}));
vi.mock('@/lib/supabase/admin', () => adminMock);

import { GET } from './route';

type QueryResult = { data: unknown; error: unknown };

function createFakeAdmin(results: QueryResult[]) {
    let index = 0;
    const next = () => results[index++] ?? { data: null, error: null };
    return {
        from() {
            const builder: Record<string, unknown> = {};
            const chain = () => builder;
            for (const name of ['select', 'eq', 'is', 'not', 'in', 'order']) {
                builder[name] = chain;
            }
            builder.maybeSingle = () => Promise.resolve(next());
            builder.then = (resolve: (value: QueryResult) => unknown, reject: (reason: unknown) => unknown) =>
                Promise.resolve(next()).then(resolve, reject);
            return builder;
        },
    };
}

function get(): Promise<Response> {
    return GET(
        new Request('http://localhost/api/watch/alarms/ringing', {
            headers: { 'x-taskel-device-secret': 'w'.repeat(64) },
        })
    );
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe('GET /api/watch/alarms/ringing', () => {
    it('rejects an unpaired or revoked watch', async () => {
        watchAuthMock.requireWatchUser.mockResolvedValue(null);

        const res = await get();

        expect(res.status).toBe(401);
        expect(adminMock.createAdminClient).not.toHaveBeenCalled();
    });

    it('returns ringing alarms with epoch ms times, task titles, and the stored snooze', async () => {
        watchAuthMock.requireWatchUser.mockResolvedValue('user-1');
        adminMock.createAdminClient.mockReturnValue(
            createFakeAdmin([
                {
                    data: [
                        {
                            id: 'alarm-1',
                            user_id: 'user-1',
                            task_id: 'task-1',
                            label: 'バスに乗る',
                            fire_at: '2026-12-19T01:11:00.000Z',
                            offset_minutes: null,
                            // 既定の 5 分ではない設定が、そのまま時計へ届くこと。
                            snooze_minutes: 7,
                            status: 'scheduled',
                            ringing_at: '2026-12-19T01:11:01.000Z',
                            created_at: '2026-12-19T00:00:00.000Z',
                            updated_at: '2026-12-19T00:00:00.000Z',
                        },
                    ],
                    error: null,
                },
                { data: [{ id: 'task-1', title: '資料作成' }], error: null },
            ])
        );

        const res = await get();

        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-store');
        await expect(res.json()).resolves.toEqual({
            alarms: [
                {
                    id: 'alarm-1',
                    label: 'バスに乗る',
                    taskTitle: '資料作成',
                    fireAt: new Date('2026-12-19T01:11:00.000Z').getTime(),
                    ringingAt: new Date('2026-12-19T01:11:01.000Z').getTime(),
                    snoozeMinutes: 7,
                },
            ],
        });
    });

    it('returns an empty list when nothing is ringing', async () => {
        watchAuthMock.requireWatchUser.mockResolvedValue('user-1');
        adminMock.createAdminClient.mockReturnValue(createFakeAdmin([{ data: [], error: null }]));

        const res = await get();

        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({ alarms: [] });
    });
});
