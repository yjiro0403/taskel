import { NextResponse } from 'next/server';

import { handleApiError, jsonError } from '@/lib/api/errors';
import { requireWatchUser } from '@/lib/server/watchAuth';
import { watchUuidSchema } from '@/lib/validations/watch';
import { pauseWatchTask } from '@/lib/watch/db';

/**
 * 一時停止（F-07）。実施中を open に戻し、経過分を actualMinutes に足す。
 * 成功応答は { id }。既に open なら冪等に 200。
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

        const result = await pauseWatchTask(userId, taskId, Date.now());
        switch (result.outcome) {
            case 'paused':
            case 'already_open':
                return NextResponse.json({ id: result.id });
            case 'not_running':
                return jsonError(`Task is ${result.status} and cannot be paused`, 409);
            case 'not_found':
                return jsonError('Task not found', 404);
        }
    } catch (error) {
        return handleApiError('API Error in POST /api/watch/tasks/[taskId]/pause', error);
    }
}
