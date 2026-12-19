import { NextResponse } from 'next/server';

import { handleApiError, jsonError } from '@/lib/api/errors';
import { requireWatchUser } from '@/lib/server/watchAuth';
import { watchChecklistPatchSchema, watchUuidSchema } from '@/lib/validations/watch';
import { updateWatchChecklistItem } from '@/lib/watch/db';
import { toWatchChecklist } from '@/lib/watch/payload';
import { parseWatchJsonBody } from '@/lib/watch/request';

/**
 * 持ち物チェック（F-06）。body: { itemId, checked, occurrenceDate? }。
 * 成功応答は { checklist: [{id, text, checked}] }（更新後の全項目）。
 * 未実体化の仮想タスクは occurrenceDate で出現を解決し、持ち物があれば
 * チェックを適用した状態で実体化する。
 */
export async function PATCH(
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

        const body = await parseWatchJsonBody(req, watchChecklistPatchSchema);
        const result = await updateWatchChecklistItem(
            userId,
            taskId,
            body.itemId,
            body.checked,
            body.occurrenceDate
        );

        switch (result.outcome) {
            case 'ok':
                return NextResponse.json({ checklist: toWatchChecklist(result.checklist) });
            case 'task_missing':
                return jsonError('Task not found', 404);
            case 'item_missing':
                return jsonError('Checklist item not found', 404);
            case 'conflict':
                return jsonError('Checklist is being edited elsewhere. Try again.', 409);
        }
    } catch (error) {
        return handleApiError('API Error in PATCH /api/watch/tasks/[taskId]/checklist', error);
    }
}
