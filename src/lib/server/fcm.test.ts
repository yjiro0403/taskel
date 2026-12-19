import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { Alarm } from '@/types';

import { alarmRingingPush, alarmUpsertPush, sendAlarmPushToUser, sendAlarmRingingToWatches } from './fcm';

vi.mock('google-auth-library', () => ({
    JWT: class {
        async getAccessToken() {
            return { token: 'test-access-token' };
        }
    },
}));

type QueryResult = { data: unknown; error: unknown };

function createFakeSupabase(results: QueryResult[]) {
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
    return { calls, client: client as unknown as Parameters<typeof sendAlarmPushToUser>[0] };
}

const alarm: Alarm = {
    id: 'alarm-1',
    userId: 'user-1',
    taskId: 'task-1',
    label: 'バスに乗る',
    fireAt: 1766106660000,
    snoozeMinutes: 5,
    status: 'scheduled',
    ringingAt: 1766106661000,
    createdAt: 1766100000000,
    updatedAt: 1766100000000,
};

const fetchMock = vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({}),
}));

function sentMessages(): Array<{ token: string; data: Record<string, string> }> {
    return fetchMock.mock.calls.map((call) => {
        const body = JSON.parse((call as unknown as [string, { body: string }])[1].body) as {
            message: { token: string; data: Record<string, string> };
        };
        return body.message;
    });
}

beforeAll(() => {
    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
        project_id: 'taskel-test',
        client_email: 'fcm@test.invalid',
        private_key: 'test-key',
    });
    vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
    fetchMock.mockClear();
});

describe('alarmUpsertPush', () => {
    it('includes ringingAt so a watch can close its stop screen', () => {
        expect(alarmUpsertPush(alarm)).toEqual({
            type: 'alarm_upsert',
            id: 'alarm-1',
            fireAt: '1766106660000',
            label: 'バスに乗る',
            snoozeMinutes: '5',
            status: 'scheduled',
            ringingAt: '1766106661000',
        });
        expect(alarmUpsertPush({ ...alarm, ringingAt: undefined })).toMatchObject({ ringingAt: '' });
    });
});

describe('alarmRingingPush', () => {
    it('builds the wear_os ringing payload with string values (default snooze 5)', () => {
        expect(alarmRingingPush(alarm, '資料作成')).toEqual({
            type: 'alarm_ringing',
            id: 'alarm-1',
            label: 'バスに乗る',
            taskTitle: '資料作成',
            fireAt: '1766106660000',
            ringingAt: '1766106661000',
            snoozeMinutes: '5',
        });
    });

    it('carries a non-default snooze setting so the watch computes the right fireAt', () => {
        expect(alarmRingingPush({ ...alarm, snoozeMinutes: 15 }, '')).toMatchObject({
            snoozeMinutes: '15',
        });
    });
});

describe('sendAlarmPushToUser', () => {
    it('sends to every device of the user when no platform is given', async () => {
        const { calls, client } = createFakeSupabase([
            { data: [{ id: 't1', fcm_token: 'tok-1' }, { id: 't2', fcm_token: 'tok-2' }], error: null },
        ]);

        await sendAlarmPushToUser(client, 'user-1', alarmUpsertPush(alarm));

        expect(calls).toContainEqual({ table: 'device_tokens', op: 'eq', args: ['user_id', 'user-1'] });
        expect(calls.filter((call) => call.op === 'eq' && call.args[0] === 'platform')).toHaveLength(0);
        expect(sentMessages().map((message) => message.token).sort()).toEqual(['tok-1', 'tok-2']);
    });

    it('narrows to wear_os tokens when the platform option is set', async () => {
        const { calls, client } = createFakeSupabase([
            { data: [{ id: 't1', fcm_token: 'watch-token' }], error: null },
        ]);

        await sendAlarmPushToUser(client, 'user-1', alarmRingingPush(alarm, ''), { platform: 'wear_os' });

        expect(calls).toContainEqual({ table: 'device_tokens', op: 'eq', args: ['platform', 'wear_os'] });
        const messages = sentMessages();
        expect(messages).toHaveLength(1);
        expect(messages[0].token).toBe('watch-token');
        expect(messages[0].data.type).toBe('alarm_ringing');
    });
});

describe('sendAlarmRingingToWatches', () => {
    it('attaches the task title and sends only to wear_os devices', async () => {
        const { calls, client } = createFakeSupabase([
            { data: { title: '資料作成' }, error: null },
            { data: [{ id: 't1', fcm_token: 'watch-token' }], error: null },
        ]);

        await sendAlarmRingingToWatches(client, 'user-1', { ...alarm, snoozeMinutes: 10 });

        expect(calls).toContainEqual({ table: 'tasks', op: 'eq', args: ['id', 'task-1'] });
        expect(calls).toContainEqual({ table: 'device_tokens', op: 'eq', args: ['platform', 'wear_os'] });
        const messages = sentMessages();
        expect(messages).toHaveLength(1);
        expect(messages[0].data).toMatchObject({
            type: 'alarm_ringing',
            id: 'alarm-1',
            taskTitle: '資料作成',
            ringingAt: '1766106661000',
            snoozeMinutes: '10',
        });
    });

    it('skips the task lookup for an alarm without a task', async () => {
        const { calls, client } = createFakeSupabase([
            { data: [{ id: 't1', fcm_token: 'watch-token' }], error: null },
        ]);

        await sendAlarmRingingToWatches(client, 'user-1', { ...alarm, taskId: undefined });

        expect(calls.filter((call) => call.table === 'tasks')).toHaveLength(0);
        expect(sentMessages()[0].data.taskTitle).toBe('');
    });
});
