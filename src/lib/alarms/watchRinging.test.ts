import { describe, expect, it } from 'vitest';

import type { Alarm } from '@/types';

import { fetchWatchRingingAlarms, toWatchRingingAlarm } from './watchRinging';

type QueryResult = { data: unknown; error: unknown };

/** 呼ばれた順に results を返す、チェーン可能な Supabase クライアントの代役。 */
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

const baseAlarm: Alarm = {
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

describe('toWatchRingingAlarm', () => {
    it('maps epoch ms times, the task title, and the default snooze of 5', () => {
        const titles = new Map([['task-1', '資料作成']]);
        expect(toWatchRingingAlarm(baseAlarm, titles)).toEqual({
            id: 'alarm-1',
            label: 'バスに乗る',
            taskTitle: '資料作成',
            fireAt: 1766106660000,
            ringingAt: 1766106661000,
            snoozeMinutes: 5,
        });
    });

    it('keeps a non-default snooze setting', () => {
        expect(toWatchRingingAlarm({ ...baseAlarm, snoozeMinutes: 20 }, new Map())).toMatchObject({
            snoozeMinutes: 20,
        });
    });

    it('falls back to empty strings without a label or a known task', () => {
        const alarm: Alarm = { ...baseAlarm, label: undefined, taskId: undefined };
        expect(toWatchRingingAlarm(alarm, new Map())).toEqual({
            id: 'alarm-1',
            label: '',
            taskTitle: '',
            fireAt: 1766106660000,
            ringingAt: 1766106661000,
            snoozeMinutes: 5,
        });
    });
});

describe('fetchWatchRingingAlarms', () => {
    const ringingRow = {
        id: 'alarm-1',
        user_id: 'user-1',
        task_id: 'task-1',
        label: 'バスに乗る',
        fire_at: '2026-12-19T01:11:00.000Z',
        offset_minutes: null,
        snooze_minutes: 5,
        status: 'scheduled',
        ringing_at: '2026-12-19T01:11:01.000Z',
        created_at: '2026-12-19T00:00:00.000Z',
        updated_at: '2026-12-19T00:00:00.000Z',
    };

    it('returns ringing alarms with task titles and the stored snooze, scoped to the user', async () => {
        const { calls, client } = createFakeAdmin([
            { data: [{ ...ringingRow, snooze_minutes: 10 }], error: null },
            { data: [{ id: 'task-1', title: '資料作成' }], error: null },
        ]);

        const alarms = await fetchWatchRingingAlarms(
            client as unknown as Parameters<typeof fetchWatchRingingAlarms>[0],
            'user-1'
        );

        expect(alarms).toEqual([
            {
                id: 'alarm-1',
                label: 'バスに乗る',
                taskTitle: '資料作成',
                fireAt: new Date(ringingRow.fire_at).getTime(),
                ringingAt: new Date(ringingRow.ringing_at).getTime(),
                snoozeMinutes: 10,
            },
        ]);
        expect(calls).toContainEqual({ table: 'alarms', op: 'eq', args: ['user_id', 'user-1'] });
        expect(calls).toContainEqual({ table: 'alarms', op: 'eq', args: ['status', 'scheduled'] });
        expect(calls).toContainEqual({ table: 'alarms', op: 'not', args: ['ringing_at', 'is', null] });
        expect(calls).toContainEqual({ table: 'tasks', op: 'in', args: ['id', ['task-1']] });
    });

    it('skips the task query when no ringing alarm has a task', async () => {
        const { calls, client } = createFakeAdmin([
            { data: [{ ...ringingRow, task_id: null }], error: null },
        ]);

        const alarms = await fetchWatchRingingAlarms(
            client as unknown as Parameters<typeof fetchWatchRingingAlarms>[0],
            'user-1'
        );

        expect(alarms).toHaveLength(1);
        expect(alarms[0].taskTitle).toBe('');
        expect(calls.filter((call) => call.table === 'tasks')).toHaveLength(0);
    });

    it('returns an empty list when nothing is ringing', async () => {
        const { client } = createFakeAdmin([{ data: [], error: null }]);
        const alarms = await fetchWatchRingingAlarms(
            client as unknown as Parameters<typeof fetchWatchRingingAlarms>[0],
            'user-1'
        );
        expect(alarms).toEqual([]);
    });
});
