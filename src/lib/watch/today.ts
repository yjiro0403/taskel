/**
 * GET /api/watch/today の一覧計算（純粋関数）。
 *
 * - running: すべての実施中タスク。別日付で実施中のものも含める（Web の「今/次」と
 *   同じ母集団）。開始が古い順。
 * - open / done: 今日の合成タスク（実 + 仮想ルーチン）を Web の一覧と同じ並び
 *   （sortTasksForDisplay）で並べ、状態で分けたもの。
 *
 * sortTasksForDisplay はセクション未解決（sectionId が空等）のタスクを一覧同様に
 * 省くが、時計で黙って見えなくなるのは危険なので、そうしたタスクは末尾へ補完する。
 */

import type { Routine, Section, Task } from '@/types';

/**
 * 時計が日付を送らないときの既定タイムゾーン。
 * ユーザー単位のタイムゾーン設定はまだ無いため、製品の主対象に合わせる。
 */
export const DEFAULT_WATCH_TIME_ZONE = 'Asia/Tokyo';
// Relative runtime imports: the vitest "unit" project does not resolve the `@/` alias.
import { mergeDayTasks } from '../tasks/mergeDayTasks';
import { compareTasksForDisplay, sortTasksForDisplay } from '../tasks/taskOrder';

export interface WatchTodayInput {
    /** ユーザーの実タスク。今日の分に加え、他日付の実施中タスクを含めて渡す。 */
    tasks: Task[];
    routines: Routine[];
    sections: Section[];
    /** YYYY-MM-DD */
    today: string;
}

export interface WatchTodayBuckets {
    running: Task[];
    open: Task[];
    done: Task[];
}

export function buildWatchTodayBuckets({ tasks, routines, sections, today }: WatchTodayInput): WatchTodayBuckets {
    const merged = mergeDayTasks({ tasks, routines, date: today });

    // F-02: 実施中は日付を問わず全部（仮想タスクは実施中になり得ないので実タスクのみ）。
    const running = tasks
        .filter((task) => task.status === 'in_progress')
        .sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0) || (a.order ?? 0) - (b.order ?? 0));

    const ordered = sortTasksForDisplay(merged, sections);
    const orderedIds = new Set(ordered.map((task) => task.id));
    const leftovers = merged
        .filter((task) => !orderedIds.has(task.id))
        .sort(compareTasksForDisplay);
    const displayOrder = [...ordered, ...leftovers];

    return {
        running,
        open: displayOrder.filter((task) => task.status === 'open'),
        done: displayOrder.filter((task) => task.status === 'done'),
    };
}
