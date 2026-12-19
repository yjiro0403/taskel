import { NextResponse } from 'next/server';

import { handleApiError, jsonError } from '@/lib/api/errors';
import { requireWatchUser } from '@/lib/server/watchAuth';
import { watchTaskStartSchema, watchUuidSchema } from '@/lib/validations/watch';
import { startWatchTask } from '@/lib/watch/db';
import { parseWatchJsonBody } from '@/lib/watch/request';

/**
 * タスク開始（F-03）。他の実施中タスクは止めない（複数同時実施）。
 * 仮想タスクは body の occurrenceDate で実体化してから開始する。
 * 成功応答は { id, startedAt } — id は実体化後の実タスク ID。時計はこの ID で
 * 詳細を引き直す。既に実施中でも冪等に 200 を返す。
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

        const body = await parseWatchJsonBody(req, watchTaskStartSchema);
        const result = await startWatchTask(userId, taskId, body.occurrenceDate, Date.now());

        switch (result.outcome) {
            case 'started':
                return NextResponse.json({ id: result.id, startedAt: result.startedAt });
            case 'already_running':
                return NextResponse.json({ id: result.id, startedAt: null });
            case 'not_startable':
                return jsonError(`Task is ${result.status} and cannot be started`, 409);
            case 'not_found':
                return jsonError('Task not found', 404);
        }
    } catch (error) {
        return handleApiError('API Error in POST /api/watch/tasks/[taskId]/start', error);
    }
}
