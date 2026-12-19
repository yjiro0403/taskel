import { NextResponse } from 'next/server';

import { handleApiError, jsonError } from '@/lib/api/errors';
import { todayInTimeZone } from '@/lib/mcp/dates';
import { requireWatchUser } from '@/lib/server/watchAuth';
import { watchTaskCompleteSchema, watchUuidSchema } from '@/lib/validations/watch';
import { completeWatchTask, startWatchTask } from '@/lib/watch/db';
import { parseWatchJsonBody } from '@/lib/watch/request';
import { DEFAULT_WATCH_TIME_ZONE } from '@/lib/watch/today';

/**
 * タスク完了（F-04）と「完了して次へ」（F-05）。
 * body.startNextId があれば、完了後に続けてそのタスクを開始する（1回の呼び出しで両方）。
 *
 * 原子性: 「先に完了 → 成功してから次を開始」の順に行う。途中で失敗しても
 * 「完了だけされた」状態にしかならず、タスクが消えたり二重計上されたりしない。
 * 次の開始に失敗した場合は nextId: null で返し、時計は一覧を取り直して状態を示す。
 *
 * 成功応答は { id, nextId } — id は完了した実タスク ID、nextId は開始できた
 * 次タスクの実 ID（開始しなかった/できなかったときは null）。時計は nextId で
 * 次タスクの詳細（S-02）へ遷移する。既に完了済みでも冪等に 200 を返す。
 */
export async function POST(
    req: Request,
    { params }: { params: Promise<{ taskId: string }> }
) {
    try {
        const userId = await requireWatchUser(req);
        if (!userId) {
            return jsonError('Unauthorized', 401);
        }

        const { taskId } = await params;
        if (!watchUuidSchema.safeParse(taskId).success) {
            return jsonError('Task not found', 404);
        }

        const body = await parseWatchJsonBody(req, watchTaskCompleteSchema);
        const completion = await completeWatchTask(userId, taskId, body.occurrenceDate, Date.now());
        if (completion.outcome === 'not_found') {
            return jsonError('Task not found', 404);
        }

        // 再送対策: この呼び出しが実際に完了させた（completed）ときだけ次を開始する。
        // already_done（完了済みリクエストの再送や他端末での完了後）で次を開始すると、
        // 初回の呼び出しで開始済み → ユーザーが一時停止した次タスクを勝手に再開して
        // しまうため、冪等応答では nextId: null を返して時計に取り直させる。
        let nextId: string | null = null;
        if (body.startNextId && completion.outcome === 'completed') {
            // 次が未実体化の仮想タスクでも startNextId だけで解決できるよう、
            // 出現日は「指定 > 完了対象の出現日 > 今日」の順で補う。
            const nextOccurrenceDate =
                body.startNextOccurrenceDate
                ?? body.occurrenceDate
                ?? todayInTimeZone(DEFAULT_WATCH_TIME_ZONE);
            const next = await startWatchTask(userId, body.startNextId, nextOccurrenceDate, Date.now());
            if (next.outcome === 'started' || next.outcome === 'already_running') {
                nextId = next.id;
            }
        }

        return NextResponse.json({ id: completion.id, nextId });
    } catch (error) {
        return handleApiError('API Error in POST /api/watch/tasks/[taskId]/complete', error);
    }
}
