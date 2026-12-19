import { describe, expect, it, beforeEach, vi } from 'vitest';

const fcmMock = vi.hoisted(() => ({
    alarmUpsertPush: vi.fn((alarm: { id: string }) => ({ type: 'alarm_upsert', id: alarm.id })),
    sendAlarmPushToUser: vi.fn(async () => undefined),
    sendAlarmRingingToWatches: vi.fn(async () => undefined),
}));
vi.mock('@/lib/server/fcm', () => fcmMock);

const watchAuthMock = vi.hoisted(() => ({
    requireWatchUser: vi.fn<(req: Request) => Promise<string | null>>(async () => null),
}));
vi.mock('@/lib/server/watchAuth', () => watchAuthMock);

const adminMock = vi.hoisted(() => ({
    createAdminClient: vi.fn(),
}));
vi.mock('@/lib/supabase/admin', () => adminMock);

// after() はリクエストスコープ外では使えないため、テストでは即時実行に差し替える。
vi.mock('next/server', async (importOriginal) => {
    const actual = await importOriginal<typeof import('next/server')>();
    return { ...actual, after: (task: () => unknown) => void task() };
});

import { POST } from './route';

type QueryResult = { data: unknown; error: unknown };

function createFakeAdmin(results: QueryResult[]) {
    const calls: Array<{ table: string; op: string; args: unknown[] }> = [];
    let index = 0;
    const next = () => results[index++] ?? { data: null, error: null };
    const client = {
        from(table: string) {
            const builder: Record<string, unknown> = {};
            const chain =
                (name: string) =>
                (...args: unknown[]) => {
                    calls.push({ table, op: name, args });
                    return builder;
                };
            for (const name of ['select', 'eq', 'is', 'not', 'in', 'update', 'delete', 'order']) {
                builder[name] = chain(name);
            }
            builder.maybeSingle = () => {
                calls.push({ table, op: 'maybeSingle', args: [] });
                return Promise.resolve(next());
            };
            builder.then = (resolve: (value: QueryResult) => unknown, reject: (reason: unknown) => unknown) =>
                Promise.resolve(next()).then(resolve, reject);
            return builder;
        },
    };
    return { calls, client };
}

const SECRET = 'w'.repeat(64);

const scheduledRow = {
    id: 'alarm-1',
    user_id: 'user-1',
    task_id: 'task-1',
    label: 'バスに乗る',
    fire_at: '2026-12-19T01:11:00.000Z',
    offset_minutes: null,
    snooze_minutes: 5,
    status: 'scheduled',
    ringing_at: null,
    created_at: '2026-12-19T00:00:00.000Z',
    updated_at: '2026-12-19T00:00:00.000Z',
};

function post(body: unknown, secret: string | null = SECRET): Promise<Response> {
    const headers = new Headers({ 'content-type': 'application/json' });
    if (secret) {
        headers.set('x-taskel-device-secret', secret);
    }
    return POST(
        new Request('http://localhost/api/device-alarms/report', {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
        })
    );
}

beforeEach(() => {
    vi.clearAllMocks();
    watchAuthMock.requireWatchUser.mockResolvedValue(null);
});

describe('POST /api/device-alarms/report', () => {
    it('rejects a request without a device secret', async () => {
        const res = await post({ alarmId: scheduledRow.id, action: 'ring' }, null);
        expect(res.status).toBe(401);
    });

    it('pushes alarm_ringing to watches when a phone newly reports ringing', async () => {
        const { calls, client } = createFakeAdmin([
            { data: { user_id: 'user-1', platform: 'android' }, error: null },
            { data: scheduledRow, error: null },
            { data: { id: 'alarm-1' }, error: null },
        ]);
        adminMock.createAdminClient.mockReturnValue(client);

        const res = await post({ alarmId: scheduledRow.id, action: 'ring' });

        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({ outcome: 'ringing' });
        expect(watchAuthMock.requireWatchUser).not.toHaveBeenCalled();
        expect(calls).toContainEqual({ table: 'alarms', op: 'is', args: ['ringing_at', null] });
        expect(fcmMock.sendAlarmRingingToWatches).toHaveBeenCalledTimes(1);
        expect(fcmMock.sendAlarmRingingToWatches).toHaveBeenCalledWith(
            client,
            'user-1',
            expect.objectContaining({ id: 'alarm-1', taskId: 'task-1', ringingAt: expect.any(Number) })
        );
    });

    it('does not push alarm_ringing again when the alarm is already ringing', async () => {
        const { client } = createFakeAdmin([
            { data: { user_id: 'user-1', platform: 'android' }, error: null },
            { data: { ...scheduledRow, ringing_at: '2026-12-19T01:11:01.000Z' }, error: null },
        ]);
        adminMock.createAdminClient.mockReturnValue(client);

        const res = await post({ alarmId: scheduledRow.id, action: 'ring' });

        await expect(res.json()).resolves.toEqual({ outcome: 'ringing' });
        expect(fcmMock.sendAlarmRingingToWatches).not.toHaveBeenCalled();
    });

    it('does not push alarm_ringing when another device won the ringing race', async () => {
        const { client } = createFakeAdmin([
            { data: { user_id: 'user-1', platform: 'android' }, error: null },
            { data: scheduledRow, error: null },
            { data: null, error: null },
            { data: { status: 'scheduled', ringing_at: '2026-12-19T01:11:01.000Z' }, error: null },
        ]);
        adminMock.createAdminClient.mockReturnValue(client);

        const res = await post({ alarmId: scheduledRow.id, action: 'ring' });

        await expect(res.json()).resolves.toEqual({ outcome: 'ringing' });
        expect(fcmMock.sendAlarmRingingToWatches).not.toHaveBeenCalled();
    });

    it('lets a watch without a device_tokens row dismiss through watch_pairings auth', async () => {
        watchAuthMock.requireWatchUser.mockResolvedValue('user-1');
        const dismissedRow = { ...scheduledRow, status: 'dismissed', ringing_at: null };
        const { calls, client } = createFakeAdmin([
            { data: null, error: null },
            { data: { ...scheduledRow, ringing_at: '2026-12-19T01:11:01.000Z' }, error: null },
            { data: dismissedRow, error: null },
        ]);
        adminMock.createAdminClient.mockReturnValue(client);

        const res = await post({ alarmId: scheduledRow.id, action: 'dismiss' });

        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({ outcome: 'stop' });
        expect(calls).toContainEqual({ table: 'alarms', op: 'eq', args: ['user_id', 'user-1'] });
        expect(fcmMock.sendAlarmPushToUser).toHaveBeenCalledWith(client, 'user-1', {
            type: 'alarm_upsert',
            id: 'alarm-1',
        });
    });

    it('lets a watch snooze through watch_pairings auth', async () => {
        watchAuthMock.requireWatchUser.mockResolvedValue('user-1');
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-19T01:11:10.000Z'));
        try {
            const fireAt = Date.now() + 5 * 60 * 1000;
            const snoozedRow = { ...scheduledRow, fire_at: new Date(fireAt).toISOString(), ringing_at: null };
            const { client } = createFakeAdmin([
                { data: null, error: null },
                { data: { ...scheduledRow, ringing_at: '2026-12-19T01:11:01.000Z' }, error: null },
                { data: snoozedRow, error: null },
            ]);
            adminMock.createAdminClient.mockReturnValue(client);

            const res = await post({ alarmId: scheduledRow.id, action: 'snooze', fireAt });

            await expect(res.json()).resolves.toEqual({ outcome: 'snoozed' });
            expect(fcmMock.sendAlarmPushToUser).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('rejects a revoked watch even when a stale wear_os device token remains', async () => {
        watchAuthMock.requireWatchUser.mockResolvedValue(null);
        const { client } = createFakeAdmin([
            { data: { user_id: 'user-1', platform: 'wear_os' }, error: null },
        ]);
        adminMock.createAdminClient.mockReturnValue(client);

        const res = await post({ alarmId: scheduledRow.id, action: 'dismiss' });

        expect(res.status).toBe(401);
        expect(watchAuthMock.requireWatchUser).toHaveBeenCalledTimes(1);
        expect(fcmMock.sendAlarmPushToUser).not.toHaveBeenCalled();
    });

    it('rejects an unknown secret that is in neither device_tokens nor watch_pairings', async () => {
        const { client } = createFakeAdmin([{ data: null, error: null }]);
        adminMock.createAdminClient.mockReturnValue(client);

        const res = await post({ alarmId: scheduledRow.id, action: 'ring' });

        expect(res.status).toBe(401);
    });
});
