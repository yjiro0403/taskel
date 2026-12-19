/**
 * タスクの状態遷移（開始・完了・一時停止）の共通計算。
 *
 * 経過分の加算や closedRunFields の畳み込みは、従来 TaskList（Web）のハンドラ内に
 * しかなかった。Pixel Watch のサーバー API（/api/watch/tasks/...）が同じ計算を使う
 * ため、ここに純粋関数として切り出し、Web とサーバーで食い違わないようにする。
 *
 * ここにあるのは「分の計算と列の組」だけ。セクション移動（Web の再生ボタンは現在
 * 時刻のセクションへ動かす）やタイムラインモードの配置は呼び出し側の表示仕様として
 * 残す。
 */

import type { Task } from '@/types';
// Relative runtime import: the vitest "unit" project does not resolve the `@/` alias.
import { closedRunFields, startedRunFields } from './workActor';

/**
 * タイマー1回分の経過分。Web の停止処理と同じ丸め（四捨五入）。
 * 時計ずれ等で負になった場合は 0 に切り上げる（actualMinutes を減らさない）。
 */
export function elapsedWholeMinutes(startedAt: number, nowMs: number): number {
    const elapsed = Math.round((nowMs - startedAt) / 60000);
    return Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
}

/**
 * 開始: in_progress にして今回のランを開始する。
 * 既に実施中なら null（呼び出し側は何もしない）。他の実施中タスクは止めない
 * （複数同時実施の仕様）。
 */
export function buildStartTransition(
    task: Pick<Task, 'status'>,
    nowMs: number
): Partial<Task> | null {
    if (task.status === 'in_progress') {
        return null;
    }
    return {
        status: 'in_progress',
        startedAt: nowMs,
        ...startedRunFields(nowMs),
    };
}

type RunningClock = Pick<
    Task,
    'status' | 'startedAt' | 'actualMinutes' | 'aiMinutes' | 'segmentAiMinutes' | 'workActor' | 'actorSince'
>;

/**
 * 完了: 実施中なら経過分を actualMinutes に畳み込んで done にする。
 * 実施中でない（未着手のまま完了チェック等）なら completedAt だけ付けて done にする。
 */
export function buildCompleteTransition(task: RunningClock, nowMs: number): Partial<Task> {
    if (task.status === 'in_progress' && typeof task.startedAt === 'number') {
        const elapsedMinutes = elapsedWholeMinutes(task.startedAt, nowMs);
        return {
            status: 'done',
            startedAt: undefined,
            actualMinutes: (task.actualMinutes || 0) + elapsedMinutes,
            completedAt: nowMs,
            ...closedRunFields(task, nowMs, elapsedMinutes),
        };
    }

    return {
        status: 'done',
        completedAt: nowMs,
    };
}

/**
 * 一時停止: 実施中タスクを open に戻し、経過分を actualMinutes に足す。
 * 実施中でなければ null（止めるものがない）。
 */
export function buildPauseTransition(task: RunningClock, nowMs: number): Partial<Task> | null {
    if (!(task.status === 'in_progress' && typeof task.startedAt === 'number')) {
        return null;
    }
    const elapsedMinutes = elapsedWholeMinutes(task.startedAt, nowMs);
    return {
        status: 'open',
        startedAt: undefined,
        actualMinutes: (task.actualMinutes || 0) + elapsedMinutes,
        ...closedRunFields(task, nowMs, elapsedMinutes),
    };
}
