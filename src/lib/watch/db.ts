/**
 * Pixel Watch API のデータアクセス層。
 *
 * - service_role で読み書きするため、すべてのクエリを必ず端末から引いた user_id で
 *   絞る（既存の /api/device-alarms/report と同じ形）。
 * - 状態を変える計算は src/lib/tasks/transitions.ts（Web と共通の純粋関数）を使い、
 *   書き込みは「読んだ時点の状態」を条件にした条件付き UPDATE で行う（並行操作対策）。
 * - 仮想ルーチンタスクの実体化は upsert ではなく INSERT で行い、一意制約違反(23505)は
 *   「他端末が先に実体化した」として実タスク経路へ合流する。Web の upsert 経路と違い、
 *   実体化済みの完了行を初期値で上書きする事故が構造的に起きない。
 */

import type { Routine, Section, Task, TaskStatus } from '@/types';
import { mergeDayTasks } from '@/lib/tasks/mergeDayTasks';
import {
    buildCompleteTransition,
    buildPauseTransition,
    buildStartTransition,
} from '@/lib/tasks/transitions';
import { createAdminClient } from '@/lib/supabase/admin';
import {
    buildTaskInsertPayload,
    buildTaskUpdatePayload,
    checklistToJson,
} from '@/lib/supabase/data';
import { mapRoutine, mapSection, mapTask, parseChecklist } from '@/lib/supabase/mappers';
import type { ChecklistItem } from '@/types';

type Admin = ReturnType<typeof createAdminClient>;

function fail(error: { message: string } | null): never {
    throw new Error(error?.message ?? 'Unexpected Supabase error');
}

export interface WatchDayContext {
    tasks: Task[];
    routines: Routine[];
    sections: Section[];
}

/**
 * 一覧・仮想タスク解決に使う1日分のコンテキスト。
 * tasks は「指定日の行 + 日付を問わず実施中の行」。
 */
export async function fetchWatchDayContext(userId: string, date: string): Promise<WatchDayContext> {
    const admin = createAdminClient();
    const [tasksResult, routinesResult, sectionsResult] = await Promise.all([
        admin
            .from('tasks')
            .select('*')
            .eq('user_id', userId)
            .or(`date.eq.${date},status.eq.in_progress`),
        admin.from('routines').select('*').eq('user_id', userId).eq('active', true),
        admin.from('sections').select('*').eq('user_id', userId),
    ]);

    if (tasksResult.error) fail(tasksResult.error);
    if (routinesResult.error) fail(routinesResult.error);
    if (sectionsResult.error) fail(sectionsResult.error);

    return {
        tasks: (tasksResult.data ?? []).map((row) => mapTask(row)),
        routines: (routinesResult.data ?? []).map(mapRoutine),
        sections: (sectionsResult.data ?? []).map(mapSection),
    };
}

export async function fetchWatchSections(userId: string): Promise<Section[]> {
    const admin = createAdminClient();
    const { data, error } = await admin.from('sections').select('*').eq('user_id', userId);
    if (error) fail(error);
    return (data ?? []).map(mapSection);
}

export interface WatchTaskRow {
    task: Task;
    /** 楽観ロック用の生の updated_at（ISO 文字列。ms へ丸めると一致しなくなる）。 */
    rowUpdatedAt: string;
}

export async function fetchWatchTask(userId: string, taskId: string): Promise<WatchTaskRow | null> {
    const admin = createAdminClient();
    const { data, error } = await admin
        .from('tasks')
        .select('*')
        .eq('id', taskId)
        .eq('user_id', userId)
        .maybeSingle();
    if (error) fail(error);
    if (!data) return null;
    return { task: mapTask(data), rowUpdatedAt: data.updated_at };
}

/**
 * 指定日の合成一覧から1件を解決する。実体化済みならその実タスク、未実体化の
 * ルーチン出現なら isVirtual: true の仮想タスクが返る（Web と同じ規則）。
 */
export async function findWatchOccurrence(
    userId: string,
    taskId: string,
    occurrenceDate: string
): Promise<{ task: Task; sections: Section[] } | null> {
    const context = await fetchWatchDayContext(userId, occurrenceDate);
    const merged = mergeDayTasks({ tasks: context.tasks, routines: context.routines, date: occurrenceDate });
    const task = merged.find((entry) => entry.id === taskId);
    return task ? { task, sections: context.sections } : null;
}

interface UpdateGuard {
    status?: TaskStatus;
    /** fetchWatchTask が返した rowUpdatedAt。読んだ状態のまま更新できたかを保証する。 */
    rowUpdatedAt?: string;
}

/** 条件付き UPDATE。条件に合う行が無ければ false（並行操作に負けた）。 */
async function updateTaskGuarded(
    admin: Admin,
    userId: string,
    taskId: string,
    updates: Partial<Task>,
    guard: UpdateGuard
): Promise<boolean> {
    let query = admin
        .from('tasks')
        .update(buildTaskUpdatePayload(updates))
        .eq('id', taskId)
        .eq('user_id', userId);
    if (guard.status) {
        query = query.eq('status', guard.status);
    }
    if (guard.rowUpdatedAt) {
        query = query.eq('updated_at', guard.rowUpdatedAt);
    }
    const { data, error } = await query.select('id').maybeSingle();
    if (error) fail(error);
    return Boolean(data);
}

/** INSERT による実体化。一意制約違反は「他所が先に実体化」として報せる。 */
async function insertMaterializedTask(admin: Admin, task: Task, userId: string): Promise<'inserted' | 'conflict'> {
    const { error } = await admin.from('tasks').insert(buildTaskInsertPayload(task, userId));
    if (!error) return 'inserted';
    if (error.code === '23505') return 'conflict';
    fail(error);
}

export type WatchStartOutcome =
    | { outcome: 'started'; id: string; startedAt: number }
    | { outcome: 'already_running'; id: string }
    | { outcome: 'not_startable'; id: string; status: TaskStatus }
    | { outcome: 'not_found' };

/**
 * 開始（F-03）。仮想タスクは occurrenceDate を使って実体化してから開始する。
 * 既に実施中なら冪等に already_running（二重タップ・2台持ち対策）。
 */
export async function startWatchTask(
    userId: string,
    taskId: string,
    occurrenceDate: string | undefined,
    nowMs: number
): Promise<WatchStartOutcome> {
    const admin = createAdminClient();
    const existing = await fetchWatchTask(userId, taskId);
    if (existing) {
        return startRealTask(admin, userId, existing.task, nowMs);
    }

    if (!occurrenceDate) {
        return { outcome: 'not_found' };
    }
    const occurrence = await findWatchOccurrence(userId, taskId, occurrenceDate);
    if (!occurrence) {
        return { outcome: 'not_found' };
    }
    if (occurrence.task.isVirtual !== true) {
        return startRealTask(admin, userId, occurrence.task, nowMs);
    }

    const transition = buildStartTransition(occurrence.task, nowMs);
    if (!transition) {
        return { outcome: 'already_running', id: occurrence.task.id };
    }
    const materialized: Task = {
        ...occurrence.task,
        ...transition,
        isVirtual: undefined,
        userId,
        createdAt: nowMs,
        updatedAt: nowMs,
    };
    const inserted = await insertMaterializedTask(admin, materialized, userId);
    if (inserted === 'inserted') {
        return { outcome: 'started', id: materialized.id, startedAt: nowMs };
    }

    // 他端末が先に実体化していた: 実タスクとして開始し直す。
    const raced = await fetchWatchTask(userId, taskId);
    if (!raced) {
        return { outcome: 'not_found' };
    }
    return startRealTask(admin, userId, raced.task, nowMs);
}

async function startRealTask(
    admin: Admin,
    userId: string,
    task: Task,
    nowMs: number
): Promise<WatchStartOutcome> {
    if (task.status === 'in_progress') {
        return { outcome: 'already_running', id: task.id };
    }
    if (task.status !== 'open') {
        return { outcome: 'not_startable', id: task.id, status: task.status };
    }
    const transition = buildStartTransition(task, nowMs);
    if (!transition) {
        return { outcome: 'already_running', id: task.id };
    }
    const updated = await updateTaskGuarded(admin, userId, task.id, transition, { status: 'open' });
    if (updated) {
        return { outcome: 'started', id: task.id, startedAt: nowMs };
    }
    const raced = await fetchWatchTask(userId, task.id);
    if (!raced) {
        return { outcome: 'not_found' };
    }
    if (raced.task.status === 'in_progress') {
        return { outcome: 'already_running', id: task.id };
    }
    return { outcome: 'not_startable', id: task.id, status: raced.task.status };
}

export type WatchCompleteOutcome =
    | { outcome: 'completed'; id: string }
    | { outcome: 'already_done'; id: string }
    | { outcome: 'not_found' };

/**
 * 完了（F-04）。実施中なら経過分を actualMinutes に畳み込む。
 * 未実体化の仮想タスクは done で実体化する。既に done なら冪等に already_done。
 * 読んだ行の updated_at を条件に更新し、負けたら読み直して最大2回まで再計算する
 * （startedAt が別端末で動いた直後でも経過分を二重計上しない）。
 */
export async function completeWatchTask(
    userId: string,
    taskId: string,
    occurrenceDate: string | undefined,
    nowMs: number
): Promise<WatchCompleteOutcome> {
    const admin = createAdminClient();

    for (let attempt = 0; attempt < 3; attempt += 1) {
        const existing = await fetchWatchTask(userId, taskId);
        if (existing) {
            if (existing.task.status === 'done') {
                return { outcome: 'already_done', id: existing.task.id };
            }
            if (existing.task.status === 'skipped') {
                // skipped は「その日から消した」行。完了で復活させない。
                return { outcome: 'not_found' };
            }
            const transition = buildCompleteTransition(existing.task, nowMs);
            const updated = await updateTaskGuarded(admin, userId, taskId, transition, {
                rowUpdatedAt: existing.rowUpdatedAt,
            });
            if (updated) {
                return { outcome: 'completed', id: taskId };
            }
            continue; // 並行更新に負けた: 読み直して再計算
        }

        if (!occurrenceDate) {
            return { outcome: 'not_found' };
        }
        const occurrence = await findWatchOccurrence(userId, taskId, occurrenceDate);
        if (!occurrence) {
            return { outcome: 'not_found' };
        }
        if (occurrence.task.isVirtual !== true) {
            continue; // 直前に実体化された: 実タスク経路で読み直す
        }
        const materialized: Task = {
            ...occurrence.task,
            ...buildCompleteTransition(occurrence.task, nowMs),
            isVirtual: undefined,
            userId,
            createdAt: nowMs,
            updatedAt: nowMs,
        };
        const inserted = await insertMaterializedTask(admin, materialized, userId);
        if (inserted === 'inserted') {
            return { outcome: 'completed', id: materialized.id };
        }
        // 他端末が先に実体化していた: 実タスク経路で読み直す
    }

    return { outcome: 'not_found' };
}

export type WatchPauseOutcome =
    | { outcome: 'paused'; id: string }
    | { outcome: 'already_open'; id: string }
    | { outcome: 'not_running'; id: string; status: TaskStatus }
    | { outcome: 'not_found' };

/** 一時停止（F-07）。open に戻し、経過分を actualMinutes に足す。 */
export async function pauseWatchTask(
    userId: string,
    taskId: string,
    nowMs: number
): Promise<WatchPauseOutcome> {
    const admin = createAdminClient();

    for (let attempt = 0; attempt < 3; attempt += 1) {
        const existing = await fetchWatchTask(userId, taskId);
        if (!existing) {
            return { outcome: 'not_found' };
        }
        if (existing.task.status === 'open') {
            return { outcome: 'already_open', id: existing.task.id };
        }
        const transition = buildPauseTransition(existing.task, nowMs);
        if (!transition) {
            return { outcome: 'not_running', id: existing.task.id, status: existing.task.status };
        }
        const updated = await updateTaskGuarded(admin, userId, taskId, transition, {
            rowUpdatedAt: existing.rowUpdatedAt,
        });
        if (updated) {
            return { outcome: 'paused', id: taskId };
        }
        // 並行更新に負けた: 読み直して再計算
    }

    return { outcome: 'not_found' };
}

export type WatchChecklistOutcome =
    | { outcome: 'ok'; checklist: ChecklistItem[] }
    | { outcome: 'task_missing' }
    | { outcome: 'item_missing' }
    | { outcome: 'conflict' };

/**
 * 持ち物チェック（F-06）。checklist は jsonb の read-modify-write になるため、
 * updated_at を条件にした楽観ロックで他項目の同時チェックを握りつぶさない。
 *
 * 未実体化の仮想タスクでも、出現（occurrenceDate）が持ち物を持っていれば
 * チェックを適用した状態で実体化する（現状ルーチンは持ち物を持たないため
 * 実際には空 = item_missing になるが、持ち物付きの仮想出現が増えても動く）。
 */
export async function updateWatchChecklistItem(
    userId: string,
    taskId: string,
    itemId: string,
    checked: boolean,
    occurrenceDate?: string
): Promise<WatchChecklistOutcome> {
    const admin = createAdminClient();

    for (let attempt = 0; attempt < 3; attempt += 1) {
        const { data: row, error } = await admin
            .from('tasks')
            .select('id, checklist, updated_at')
            .eq('id', taskId)
            .eq('user_id', userId)
            .maybeSingle();
        if (error) fail(error);
        if (!row) {
            if (!occurrenceDate) {
                return { outcome: 'task_missing' };
            }
            const occurrence = await findWatchOccurrence(userId, taskId, occurrenceDate);
            if (!occurrence) {
                return { outcome: 'task_missing' };
            }
            if (occurrence.task.isVirtual !== true) {
                continue; // 直前に実体化された: 実タスク経路で読み直す
            }
            const checklist = occurrence.task.checklist ?? [];
            if (!checklist.some((item) => item.id === itemId)) {
                return { outcome: 'item_missing' };
            }
            const next = checklist.map((item) => (item.id === itemId ? { ...item, checked } : item));
            const nowMs = Date.now();
            const materialized: Task = {
                ...occurrence.task,
                checklist: next,
                isVirtual: undefined,
                userId,
                createdAt: nowMs,
                updatedAt: nowMs,
            };
            const inserted = await insertMaterializedTask(admin, materialized, userId);
            if (inserted === 'inserted') {
                return { outcome: 'ok', checklist: next };
            }
            continue; // 他端末が先に実体化していた: 実タスク経路で読み直す
        }

        const checklist = parseChecklist(row.checklist);
        if (!checklist.some((item) => item.id === itemId)) {
            return { outcome: 'item_missing' };
        }
        const next = checklist.map((item) => (item.id === itemId ? { ...item, checked } : item));

        const { data: updated, error: updateError } = await admin
            .from('tasks')
            .update({ checklist: checklistToJson(next) })
            .eq('id', taskId)
            .eq('user_id', userId)
            .eq('updated_at', row.updated_at)
            .select('id')
            .maybeSingle();
        if (updateError) fail(updateError);
        if (updated) {
            return { outcome: 'ok', checklist: next };
        }
        // 並行更新に負けた: 最新の checklist で再試行
    }

    return { outcome: 'conflict' };
}
