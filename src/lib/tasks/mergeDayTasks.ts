/**
 * 指定日の「実タスク + ルーチン由来の仮想タスク」合成。
 *
 * 従来は store/slices/taskSlice.ts の getMergedTasks にしかなかったロジックを、
 * Pixel Watch のサーバー API（/api/watch/today）が同じ結果を返せるよう純粋関数に
 * 切り出したもの。仮想タスクの決定的ID・重複抑止（実体行／skipped 行）・order の
 * 採番は Web と完全に同じ規則で行う。
 *
 * 注意: ストア側の tasksLoaded ガード（未ロード中は合成しない）は呼び出し側の
 * 責務のまま。サーバーは常に DB の全量を渡すのでガード不要。
 */

import type { Routine, Task } from '@/types';
// Relative runtime imports: the vitest "unit" project does not resolve the `@/` alias.
import { routineOccursOn } from '../routineUtils';
import { tasksOnDate } from './taskDateIndex';
import { createVirtualRoutineTaskId } from './virtualTask';

export interface MergeDayTasksInput {
    /** ユーザーの実タスク（他日付が混ざっていてよい。date で絞り込む）。 */
    tasks: readonly Task[];
    routines: readonly Routine[];
    /** YYYY-MM-DD */
    date: string;
    /**
     * 仮想タスクの参照同一性を保つためのフック（Web ストアは reuseVirtualTask を渡す）。
     * サーバー側は省略してよい。
     */
    reuse?: (task: Task) => Task;
}

/** その日の表示タスク（skipped を除く）。実タスクが先、仮想タスクが後ろ。 */
export function mergeDayTasks({ tasks, routines, date, reuse = (task) => task }: MergeDayTasksInput): Task[] {
    const dbTasks = tasksOnDate(tasks, date);
    const virtualTasks: Task[] = [];

    routines.forEach((routine) => {
        if (!routine.active) return;

        // 頻度判定は純粋関数 routineOccursOn に集約（月末繰り上げ含む・単体テスト対象）
        if (!routineOccursOn(routine, date)) {
            return;
        }

        const deterministicId = createVirtualRoutineTaskId(routine.id, date);
        const exists = dbTasks.some(
            (task) => task.id === deterministicId || (task.routineId === routine.id && task.date === date)
        );
        if (exists) {
            return;
        }

        const sectionPeers = [
            ...dbTasks.filter((task) => task.sectionId === routine.sectionId),
            ...virtualTasks.filter((task) => task.sectionId === routine.sectionId),
        ];
        const maxPeerOrder = sectionPeers.length > 0
            ? Math.max(...sectionPeers.map((task) => task.order ?? 0))
            : 0;

        virtualTasks.push(reuse({
            id: deterministicId,
            userId: routine.userId,
            title: routine.title,
            sectionId: routine.sectionId,
            date,
            status: 'open',
            estimatedMinutes: routine.estimatedMinutes,
            actualMinutes: 0,
            scheduledStart: routine.startTime,
            order: maxPeerOrder + 1,
            projectId: routine.projectId,
            routineId: routine.id,
            tags: routine.tags,
            memo: routine.memo,
            isVirtual: true,
        }));
    });

    return [...dbTasks, ...virtualTasks].filter((task) => task.status !== 'skipped');
}
