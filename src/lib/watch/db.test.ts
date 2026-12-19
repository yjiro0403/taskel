import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createVirtualRoutineTaskId } from '@/lib/tasks/virtualTask';

/**
 * db.ts が実際に発行するクエリ連鎖（select/eq/or/update/insert/maybeSingle）だけを
 * 実装したインメモリの Supabase もどき。行は DB 形（snake_case）。
 * update は set_updated_at トリガーを模して updated_at を進める。
 */
type Row = Record<string, unknown>;

class FakeDb {
    tables = new Map<string, Row[]>();
    /** 楽観ロックのテスト用: 次の update の直前に該当行の updated_at を進める。 */
    touchBeforeNextUpdate: { table: string; id: string } | null = null;
    private clock = 1_700_000_000_000;

    rows(table: string): Row[] {
        if (!this.tables.has(table)) this.tables.set(table, []);
        return this.tables.get(table)!;
    }

    nextTimestamp(): string {
        this.clock += 1000;
        return new Date(this.clock).toISOString();
    }
}

class FakeQuery {
    private filters: Array<(row: Row) => boolean> = [];
    private op: 'select' | 'update' | 'insert' = 'select';
    private updatePayload: Row | null = null;
    private insertPayload: Row | null = null;

    constructor(private db: FakeDb, private table: string) {}

    select() {
        return this;
    }

    eq(column: string, value: unknown) {
        this.filters.push((row) => row[column] === value);
        return this;
    }

    or(expression: string) {
        const clauses = expression.split(',').map((clause) => {
            const [column, op, ...rest] = clause.split('.');
            if (op !== 'eq') throw new Error(`unsupported or() clause: ${clause}`);
            return { column, value: rest.join('.') };
        });
        this.filters.push((row) => clauses.some(({ column, value }) => String(row[column]) === value));
        return this;
    }

    update(payload: Row) {
        this.op = 'update';
        this.updatePayload = payload;
        return this;
    }

    insert(payload: Row) {
        this.op = 'insert';
        this.insertPayload = payload;
        return this;
    }

    private execute(): { data: Row[] | null; error: { code?: string; message: string } | null } {
        const rows = this.db.rows(this.table);

        if (this.op === 'insert') {
            const payload = this.insertPayload!;
            if (rows.some((row) => row.id === payload.id)) {
                return { data: null, error: { code: '23505', message: 'duplicate key value' } };
            }
            rows.push({ comment_count: 0, ...payload, updated_at: this.db.nextTimestamp() });
            return { data: [], error: null };
        }

        if (this.op === 'update') {
            const touch = this.db.touchBeforeNextUpdate;
            if (touch && touch.table === this.table) {
                this.db.touchBeforeNextUpdate = null;
                const victim = rows.find((row) => row.id === touch.id);
                if (victim) victim.updated_at = this.db.nextTimestamp();
            }
            const matched = rows.filter((row) => this.filters.every((filter) => filter(row)));
            matched.forEach((row) => {
                Object.entries(this.updatePayload!).forEach(([key, value]) => {
                    if (value !== undefined) row[key] = value;
                });
                row.updated_at = this.db.nextTimestamp();
            });
            return { data: matched.map((row) => ({ ...row })), error: null };
        }

        const matched = rows.filter((row) => this.filters.every((filter) => filter(row)));
        return { data: matched.map((row) => ({ ...row })), error: null };
    }

    maybeSingle() {
        const { data, error } = this.execute();
        return Promise.resolve({ data: data && data.length > 0 ? data[0] : null, error });
    }

    then<T>(onFulfilled: (value: { data: Row[] | null; error: unknown }) => T) {
        return Promise.resolve(this.execute()).then(onFulfilled);
    }
}

const holder: { db: FakeDb } = { db: new FakeDb() };

vi.mock('@/lib/supabase/admin', () => ({
    createAdminClient: () => ({
        from: (table: string) => new FakeQuery(holder.db, table),
    }),
}));

import {
    completeWatchTask,
    fetchWatchDayContext,
    pauseWatchTask,
    startWatchTask,
    updateWatchChecklistItem,
} from './db';

const USER = 'user-1';
const OTHER_USER = 'user-2';
const TODAY = '2026-12-19';
const MINUTE = 60_000;

function taskRow(overrides: Row = {}): Row {
    return {
        id: crypto.randomUUID(),
        user_id: USER,
        title: 'タスク',
        assignee_id: null,
        reporter_id: null,
        section_id: 'a3a4a5a6-0000-4000-8000-000000000001',
        date: TODAY,
        status: 'open',
        estimated_minutes: 30,
        actual_minutes: 0,
        ai_minutes: 0,
        segment_ai_minutes: 0,
        work_actor: 'human',
        actor_since: null,
        started_at: null,
        completed_at: null,
        scheduled_start: null,
        external_link: null,
        parent_goal_id: null,
        ai_tags: [],
        project_id: null,
        milestone_id: null,
        routine_id: null,
        assigned_week: null,
        assigned_month: null,
        assigned_year: null,
        assigned_date: null,
        score: null,
        order: 1,
        memo: null,
        checklist: [],
        created_at: '2026-12-19T00:00:00.000Z',
        updated_at: '2026-12-19T00:00:00.000Z',
        ai_status: null,
        ai_error: null,
        ai_completed_at: null,
        comment_count: 0,
        ...overrides,
    };
}

function routineRow(overrides: Row = {}): Row {
    return {
        id: crypto.randomUUID(),
        user_id: USER,
        title: '朝のストレッチ',
        frequency: 'daily',
        days_of_week: null,
        interval: null,
        start_date: '2026-01-01',
        next_run: '2026-01-01',
        start_time: '07:00',
        section_id: 'a3a4a5a6-0000-4000-8000-000000000001',
        estimated_minutes: 15,
        active: true,
        project_id: null,
        tags: [],
        memo: null,
        ...overrides,
    };
}

beforeEach(() => {
    holder.db = new FakeDb();
});

describe('fetchWatchDayContext', () => {
    it('今日の行と別日付の実施中行を user_id で絞って返す', async () => {
        holder.db.rows('tasks').push(
            taskRow({ title: '今日' }),
            taskRow({ title: '昨日から実施中', date: '2026-12-18', status: 'in_progress', started_at: '2026-12-18T10:00:00.000Z' }),
            taskRow({ title: '昨日の未着手', date: '2026-12-18' }),
            taskRow({ title: '他人の今日', user_id: OTHER_USER })
        );
        holder.db.rows('routines').push(routineRow(), routineRow({ user_id: OTHER_USER }));
        holder.db.rows('sections').push(
            { id: 'a3a4a5a6-0000-4000-8000-000000000001', user_id: USER, name: '午前', start_time: '06:00', end_time: null, order: 0 },
            { id: 'a3a4a5a6-0000-4000-8000-000000000002', user_id: OTHER_USER, name: '他人', start_time: null, end_time: null, order: 0 }
        );

        const context = await fetchWatchDayContext(USER, TODAY);
        expect(context.tasks.map((task) => task.title).sort()).toEqual(['今日', '昨日から実施中']);
        expect(context.routines).toHaveLength(1);
        expect(context.sections).toHaveLength(1);
    });
});

describe('startWatchTask', () => {
    it('open の実タスクを開始する', async () => {
        const row = taskRow();
        holder.db.rows('tasks').push(row);
        const now = Date.now();

        const result = await startWatchTask(USER, row.id as string, undefined, now);
        expect(result).toEqual({ outcome: 'started', id: row.id, startedAt: now });
        expect(row.status).toBe('in_progress');
        expect(row.started_at).toBe(new Date(now).toISOString());
    });

    it('既に実施中なら冪等に already_running を返し、startedAt を上書きしない', async () => {
        const startedAt = '2026-12-19T09:50:00.000Z';
        const row = taskRow({ status: 'in_progress', started_at: startedAt });
        holder.db.rows('tasks').push(row);

        const result = await startWatchTask(USER, row.id as string, undefined, Date.now());
        expect(result).toEqual({ outcome: 'already_running', id: row.id });
        expect(row.started_at).toBe(startedAt);
    });

    it('done のタスクは not_startable', async () => {
        const row = taskRow({ status: 'done' });
        holder.db.rows('tasks').push(row);
        const result = await startWatchTask(USER, row.id as string, undefined, Date.now());
        expect(result).toEqual({ outcome: 'not_startable', id: row.id, status: 'done' });
    });

    it('他ユーザーのタスクは見えない（not_found）', async () => {
        const row = taskRow({ user_id: OTHER_USER });
        holder.db.rows('tasks').push(row);
        const result = await startWatchTask(USER, row.id as string, undefined, Date.now());
        expect(result).toEqual({ outcome: 'not_found' });
    });

    it('仮想タスクは occurrenceDate で実体化してから開始する', async () => {
        const routine = routineRow();
        holder.db.rows('routines').push(routine);
        const virtualId = createVirtualRoutineTaskId(routine.id as string, TODAY);
        const now = Date.now();

        const result = await startWatchTask(USER, virtualId, TODAY, now);
        expect(result).toEqual({ outcome: 'started', id: virtualId, startedAt: now });

        const materialized = holder.db.rows('tasks').find((row) => row.id === virtualId);
        expect(materialized).toMatchObject({
            user_id: USER,
            title: '朝のストレッチ',
            status: 'in_progress',
            routine_id: routine.id,
            date: TODAY,
        });
    });

    it('仮想タスクは occurrenceDate 無しでは開始できない', async () => {
        const routine = routineRow();
        holder.db.rows('routines').push(routine);
        const virtualId = createVirtualRoutineTaskId(routine.id as string, TODAY);
        expect(await startWatchTask(USER, virtualId, undefined, Date.now())).toEqual({ outcome: 'not_found' });
        expect(holder.db.rows('tasks')).toHaveLength(0);
    });
});

describe('completeWatchTask', () => {
    it('実施中タスクは経過分を畳み込んで done にする', async () => {
        const startedAtMs = Date.UTC(2026, 11, 19, 1, 0, 0);
        const now = startedAtMs + 12 * MINUTE;
        const row = taskRow({
            status: 'in_progress',
            started_at: new Date(startedAtMs).toISOString(),
            actual_minutes: 10,
        });
        holder.db.rows('tasks').push(row);

        const result = await completeWatchTask(USER, row.id as string, undefined, now);
        expect(result).toEqual({ outcome: 'completed', id: row.id });
        expect(row.status).toBe('done');
        expect(row.actual_minutes).toBe(22);
        expect(row.started_at).toBeNull();
        expect(row.completed_at).toBe(new Date(now).toISOString());
    });

    it('完了済みなら already_done（再送に冪等）', async () => {
        const row = taskRow({ status: 'done', actual_minutes: 22 });
        holder.db.rows('tasks').push(row);
        const result = await completeWatchTask(USER, row.id as string, undefined, Date.now());
        expect(result).toEqual({ outcome: 'already_done', id: row.id });
        expect(row.actual_minutes).toBe(22);
    });

    it('skipped（削除扱い）は復活させない', async () => {
        const row = taskRow({ status: 'skipped' });
        holder.db.rows('tasks').push(row);
        expect(await completeWatchTask(USER, row.id as string, undefined, Date.now())).toEqual({ outcome: 'not_found' });
        expect(row.status).toBe('skipped');
    });

    it('仮想タスクは done で実体化する', async () => {
        const routine = routineRow();
        holder.db.rows('routines').push(routine);
        const virtualId = createVirtualRoutineTaskId(routine.id as string, TODAY);

        const result = await completeWatchTask(USER, virtualId, TODAY, Date.now());
        expect(result).toEqual({ outcome: 'completed', id: virtualId });
        const materialized = holder.db.rows('tasks').find((row) => row.id === virtualId);
        expect(materialized).toMatchObject({ status: 'done', routine_id: routine.id });
    });

    it('読んだ後に他所が更新していたら読み直して再計算する（楽観ロック）', async () => {
        const startedAtMs = Date.UTC(2026, 11, 19, 1, 0, 0);
        const row = taskRow({
            status: 'in_progress',
            started_at: new Date(startedAtMs).toISOString(),
            actual_minutes: 0,
        });
        holder.db.rows('tasks').push(row);
        holder.db.touchBeforeNextUpdate = { table: 'tasks', id: row.id as string };

        const result = await completeWatchTask(USER, row.id as string, undefined, startedAtMs + 5 * MINUTE);
        expect(result).toEqual({ outcome: 'completed', id: row.id });
        expect(row.status).toBe('done');
        expect(row.actual_minutes).toBe(5);
    });
});

describe('pauseWatchTask', () => {
    it('実施中を open に戻して経過分を足す', async () => {
        const startedAtMs = Date.UTC(2026, 11, 19, 1, 0, 0);
        const row = taskRow({
            status: 'in_progress',
            started_at: new Date(startedAtMs).toISOString(),
            actual_minutes: 3,
        });
        holder.db.rows('tasks').push(row);

        const result = await pauseWatchTask(USER, row.id as string, startedAtMs + 8 * MINUTE);
        expect(result).toEqual({ outcome: 'paused', id: row.id });
        expect(row.status).toBe('open');
        expect(row.actual_minutes).toBe(11);
        expect(row.started_at).toBeNull();
        expect(row.completed_at).toBeNull();
    });

    it('open なら already_open（再送に冪等）', async () => {
        const row = taskRow();
        holder.db.rows('tasks').push(row);
        expect(await pauseWatchTask(USER, row.id as string, Date.now())).toEqual({
            outcome: 'already_open',
            id: row.id,
        });
    });

    it('done は not_running', async () => {
        const row = taskRow({ status: 'done' });
        holder.db.rows('tasks').push(row);
        expect(await pauseWatchTask(USER, row.id as string, Date.now())).toEqual({
            outcome: 'not_running',
            id: row.id,
            status: 'done',
        });
    });
});

describe('updateWatchChecklistItem', () => {
    it('対象項目だけを切り替えて全項目を返す', async () => {
        const row = taskRow({
            checklist: [
                { id: 'item-1', name: '議事録', checked: false },
                { id: 'item-2', name: '価格表', checked: false },
            ],
        });
        holder.db.rows('tasks').push(row);

        const result = await updateWatchChecklistItem(USER, row.id as string, 'item-2', true);
        expect(result).toEqual({
            outcome: 'ok',
            checklist: [
                { id: 'item-1', name: '議事録', checked: false },
                { id: 'item-2', name: '価格表', checked: true },
            ],
        });
        expect(row.checklist).toEqual([
            { id: 'item-1', name: '議事録', checked: false },
            { id: 'item-2', name: '価格表', checked: true },
        ]);
    });

    it('項目が無ければ item_missing、タスクが無ければ task_missing', async () => {
        const row = taskRow({ checklist: [] });
        holder.db.rows('tasks').push(row);
        expect(await updateWatchChecklistItem(USER, row.id as string, 'nope', true)).toEqual({ outcome: 'item_missing' });
        expect(await updateWatchChecklistItem(USER, crypto.randomUUID(), 'item-1', true)).toEqual({ outcome: 'task_missing' });
    });

    it('並行更新に負けたら最新の checklist で再試行する', async () => {
        const row = taskRow({ checklist: [{ id: 'item-1', name: '議事録', checked: false }] });
        holder.db.rows('tasks').push(row);
        holder.db.touchBeforeNextUpdate = { table: 'tasks', id: row.id as string };

        const result = await updateWatchChecklistItem(USER, row.id as string, 'item-1', true);
        expect(result.outcome).toBe('ok');
        expect(row.checklist).toEqual([{ id: 'item-1', name: '議事録', checked: true }]);
    });
});
