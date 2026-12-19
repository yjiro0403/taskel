import { describe, expect, it, beforeEach, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const fcmMock = vi.hoisted(() => ({
    alarmUpsertPush: vi.fn((alarm: { id: string }) => ({ type: 'alarm_upsert', id: alarm.id })),
    alarmDeletePush: vi.fn((alarmId: string) => ({ type: 'alarm_delete', id: alarmId })),
    sendAlarmPushToUser: vi.fn(async () => undefined),
    sendAlarmRingingToWatches: vi.fn(async () => undefined),
}));
vi.mock('@/lib/server/fcm', () => fcmMock);

const authMock = vi.hoisted(() => ({
    requireAuth: vi.fn(async () => ({ id: 'user-1' })),
}));
vi.mock('@/lib/api/auth', () => authMock);

const serverClientMock = vi.hoisted(() => ({
    createClient: vi.fn(),
}));
vi.mock('@/lib/supabase/server', () => serverClientMock);

// after() はリクエストスコープ外では使えないため、テストでは即時実行に差し替える。
vi.mock('next/server', async (importOriginal) => {
    const actual = await importOriginal<typeof import('next/server')>();
    return { ...actual, after: (task: () => unknown) => void task() };
});

import { PATCH } from './route';

type QueryResult = { data: unknown; error: unknown };

function createFakeClient(results: QueryResult[]) {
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

const alarmRow = {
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

function patch(body: unknown): Promise<Response> {
    const req = new Request('http://localhost/api/alarms/alarm-1', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    }) as unknown as NextRequest;
    return PATCH(req, { params: Promise.resolve({ id: 'alarm-1' }) });
}

beforeEach(() => {
    vi.clearAllMocks();
    authMock.requireAuth.mockResolvedValue({ id: 'user-1' });
});

describe('PATCH /api/alarms/[id] (ringing mark)', () => {
    it('pushes alarm_ringing to watches when the web marks a new ring', async () => {
        const ringingIso = '2026-12-19T01:11:02.000Z';
        const { client } = createFakeClient([
            { data: { status: 'scheduled', ringing_at: null }, error: null },
            { data: { ...alarmRow, ringing_at: ringingIso }, error: null },
        ]);
        serverClientMock.createClient.mockResolvedValue(client);

        const res = await patch({ ringing: true });

        expect(res.status).toBe(200);
        expect(fcmMock.sendAlarmPushToUser).not.toHaveBeenCalled();
        expect(fcmMock.sendAlarmRingingToWatches).toHaveBeenCalledTimes(1);
        expect(fcmMock.sendAlarmRingingToWatches).toHaveBeenCalledWith(
            client,
            'user-1',
            expect.objectContaining({ id: 'alarm-1', ringingAt: new Date(ringingIso).getTime() })
        );
    });

    it('does not push alarm_ringing when the alarm was already marked ringing', async () => {
        const ringingIso = '2026-12-19T01:11:02.000Z';
        const { client } = createFakeClient([
            { data: { status: 'scheduled', ringing_at: ringingIso }, error: null },
            { data: { ...alarmRow, ringing_at: ringingIso }, error: null },
        ]);
        serverClientMock.createClient.mockResolvedValue(client);

        const res = await patch({ ringing: true });

        expect(res.status).toBe(200);
        expect(fcmMock.sendAlarmRingingToWatches).not.toHaveBeenCalled();
        expect(fcmMock.sendAlarmPushToUser).not.toHaveBeenCalled();
    });

    it('pushes alarm_upsert (not alarm_ringing) when the alarm is dismissed', async () => {
        const { client } = createFakeClient([
            { data: { ...alarmRow, status: 'dismissed', ringing_at: null }, error: null },
        ]);
        serverClientMock.createClient.mockResolvedValue(client);

        const res = await patch({ status: 'dismissed' });

        expect(res.status).toBe(200);
        expect(fcmMock.sendAlarmRingingToWatches).not.toHaveBeenCalled();
        expect(fcmMock.sendAlarmPushToUser).toHaveBeenCalledWith(client, 'user-1', {
            type: 'alarm_upsert',
            id: 'alarm-1',
        });
    });

    it('returns 404 when marking a missing alarm as ringing', async () => {
        const { client } = createFakeClient([{ data: null, error: null }]);
        serverClientMock.createClient.mockResolvedValue(client);

        const res = await patch({ ringing: true });

        expect(res.status).toBe(404);
        expect(fcmMock.sendAlarmRingingToWatches).not.toHaveBeenCalled();
    });
});
